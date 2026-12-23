import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { keepThisVersion, letGoOfAnotherVersion } from '../platform/offlineCopy.web';
import { reloadHelped, reloadOnce } from '../platform/reloadOnce.web';
import migrations from './migrations/migrations';
import { OlderThanLogbook } from './olderThanLogbook';
import * as schema from './schema';

/**
 * The browser's copy of `client.ts` — same exports, same types, opened a different way.
 * Web only; Metro picks this file over `client.ts` for `--platform web` and Jest (iOS-only
 * haste platforms) never sees it, so nothing here can affect a device build.
 *
 * **Why this file exists at all.** On web `expo-sqlite` is not SQLite in the app's process:
 * it is wa-sqlite compiled to wasm, running in a dedicated Worker, with the *synchronous*
 * API bridged across by a `SharedArrayBuffer` and a spin loop on the main thread
 * (`expo-sqlite/web/WorkerChannel.ts`). `openDatabaseSync` therefore does two things in one
 * breath: it creates the Worker, and it immediately blocks the main thread waiting for that
 * Worker's first answer.
 *
 * That deadlocks, and not for the reason the spin loop's own error message suggests. A
 * dedicated worker's script is fetched and started **by its parent's event loop**, so a main
 * thread sitting in a busy loop is a main thread that never gets around to booting the worker
 * it is waiting for. Measured in Chrome 141 against this bundle: with the main thread
 * spinning from the first instruction, the worker had still not answered after 20 seconds and
 * 134 million iterations. Raising the loop's budget cannot fix it — there is nothing to wait
 * for. Yielding once is all it takes: after a single async round-trip the same worker answers
 * `open` in ~12 ms and every synchronous call after that works normally.
 *
 * So the browser opens the database with `openDatabaseAsync` and the app waits. That is the
 * whole difference from native. Once `ready` resolves, the shared data layer above this file
 * is untouched: Drizzle's expo-sqlite session is entirely synchronous (`prepareSync`,
 * `executeSync`, `getAllSync`) and stays that way here.
 */

/**
 * **One tab at a time** (#26). wa-sqlite keeps the database in OPFS through access handles, and a
 * browser lets only one holder have a file's handle: a second tab of the app could not open the
 * logbook, and found out with an error from deep inside the worker. So a tab takes this Web Lock
 * before it opens the database and holds it for as long as it lives. A tab that finds it taken says
 * so (`useOpenElsewhere`) and waits in line: the browser hands it the lock when the other tab closes
 * or reloads, and the logbook opens here.
 *
 * A browser without Web Locks (none that can run wa-sqlite) opens straight away, as before.
 */
const DATABASE_LOCK = 'ponor-database';

/** A promise that never settles: what a lock's callback returns to hold the lock for the tab's life. */
const FOREVER = new Promise<never>(() => {});

let waitingForAnotherTab = false;
const elsewhereListeners = new Set<() => void>();
function setWaitingForAnotherTab(waiting: boolean): void {
  waitingForAnotherTab = waiting;
  for (const listener of elsewhereListeners) listener();
}

const held: Promise<void> = new Promise((resolve) => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (locks === undefined) {
    resolve();
    return;
  }
  void locks.request(DATABASE_LOCK, { ifAvailable: true }, (lock) => {
    if (lock !== null) {
      resolve();
      return FOREVER;
    }
    setWaitingForAnotherTab(true);
    void locks.request(DATABASE_LOCK, () => {
      setWaitingForAnotherTab(false);
      resolve();
      return FOREVER;
    });
    return undefined;
  });
});

/**
 * Whether another tab holds the logbook and this one is waiting for it — what the root layout reads
 * to say so instead of showing nothing.
 */
export function useOpenElsewhere(): boolean {
  return useSyncExternalStore(
    (listener) => {
      elsewhereListeners.add(listener);
      return () => elsewhereListeners.delete(listener);
    },
    () => waitingForAnotherTab,
  );
}

/** Resolves with the browser's database once this tab holds it and its worker has booted. */
const opening: Promise<SQLiteDatabase> = held.then(() => openDatabaseAsync('ponor.db', { enableChangeListener: true }));

let opened: SQLiteDatabase | null = null;
const ready: Promise<SQLiteDatabase> = opening.then((database) => {
  opened = database;
  return database;
});

/**
 * The browser's database itself, once it is open, for the one caller that needs an asynchronous
 * call to it: `makeRoom.web.ts` (#151). Browser-only, so it has no twin in `client.ts`; nothing a
 * phone loads imports it.
 */
export function databaseWhenOpen(): Promise<SQLiteDatabase> {
  return ready;
}

/**
 * Stands in for the `SQLiteDatabase` until the worker has booted.
 *
 * Deliberately a **loud** stand-in and not a quiet one. Every property access is forwarded to
 * the real database the moment there is one, and throws before then — it holds no rows, fakes
 * no reads and returns no empty list that a screen could render as "you have no dives". A
 * browser showing an empty logbook backed by nothing is a worse outcome than a browser
 * showing an error, because only one of the two is distinguishable from the truth.
 *
 * Nothing should ever see the throw: `useMigrations` below reports `success: false` until
 * `ready` resolves, and `app/_layout.tsx` renders nothing at all while that is false, so no
 * screen — and therefore no query — exists before the database does. The throw is the guard
 * for that claim being wrong, not a path anything is expected to take.
 *
 * Drizzle only ever calls `prepareSync` on this object (`drizzle-orm/expo-sqlite/session.js`),
 * but the proxy forwards everything rather than shimming that one method, so a future caller
 * reaching for `execSync` or `withTransactionAsync` gets the real thing rather than a gap.
 */
const client = new Proxy({} as SQLiteDatabase, {
  get(_target, property, receiver) {
    if (opened === null) {
      throw new Error(
        `The browser database is still opening — read '${String(property)}' after useMigrations() reports success.`,
      );
    }
    const value = Reflect.get(opened, property, receiver);
    return typeof value === 'function' ? value.bind(opened) : value;
  },
});

/** The app's database. Tests never touch this — they build their own (see testDb.ts). */
export const db = drizzle(client, { schema });

/** The newest migration this version of the app has, by the time it was generated, as Drizzle orders them. */
const NEWEST_MIGRATION = Math.max(...migrations.journal.entries.map((entry) => entry.when));

/**
 * The newest migration the logbook has had, 0 for a new one.
 *
 * **Drizzle does not mind a logbook newer than the app**: `migrate` finds nothing left to apply and
 * succeeds. An older app would then fail on a column that is gone, or, where one was added, write and
 * sync rows without it and never know. A phone installs one version over another; a browser can meet
 * an old page at any time, so here it is asked first (`useMigrations`).
 */
function newestApplied(database: SQLiteDatabase): number {
  const table = database.getFirstSync("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'");
  if (table === null) return 0;
  const row = database.getFirstSync<{ newest: number | string | null }>('SELECT max(created_at) AS newest FROM __drizzle_migrations');
  return Number(row?.newest ?? 0);
}

/**
 * Applies any pending migrations. Returns `{ success, error }`, same shape as native's.
 *
 * Not `drizzle-orm/expo-sqlite/migrator`'s own `useMigrations`: that one migrates in a
 * `useEffect` on mount, and on web there is nothing to migrate yet at that point. This waits
 * for the open first and then hands off to the same `migrate` the native hook uses, so the
 * migration itself is not a second implementation — only the waiting is.
 *
 * It is also where a browser changes from one version of the app to another (#142): a kept page of
 * another version goes before this one changes the tables, and this version is kept to open without a
 * network once it has the logbook open (`platform/offlineCopy.web.ts`).
 */
export function useMigrations(): { success: boolean; error: Error | undefined } {
  const [state, setState] = useState<{ success: boolean; error: Error | undefined }>({
    success: false,
    error: undefined,
  });

  useEffect(() => {
    let live = true;
    ready
      .then(async (database) => {
        const applied = newestApplied(database);
        // A tab that waited while a newer version had the logbook, or an old page from the browser's
        // history. Asked for again, the page is the newer one, so it is asked for before anything is said.
        // Still the older one, it keeps the lock although it opens nothing: closing the database does not
        // give its files back (expo-sqlite's worker holds them until it ends), and a tab handed the lock
        // could not open them. That tab says the logbook is open here until this one is closed.
        if (applied > NEWEST_MIGRATION) {
          if (reloadOnce()) return FOREVER;
          throw new OlderThanLogbook();
        }
        reloadHelped();
        if (applied < NEWEST_MIGRATION) await letGoOfAnotherVersion();
        await migrate(db, migrations);
      })
      .then(() => {
        if (live) setState({ success: true, error: undefined });
        void keepThisVersion();
      })
      .catch((cause: unknown) => {
        if (live) setState({ success: false, error: cause instanceof Error ? cause : new Error(String(cause)) });
      });
    return () => {
      live = false;
    };
  }, []);

  return state;
}
