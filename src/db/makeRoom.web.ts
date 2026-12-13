import { databaseWhenOpen } from './client.web';
import type { makeRoom as nativeMakeRoom, roomBeingMade as nativeRoomBeingMade } from './makeRoom';

/**
 * **The browser's room for the writes that follow** (#151).
 *
 * In the browser the database is wa-sqlite in a worker, kept in the browser's private file system
 * (OPFS), and every synchronous call holds the main thread in a busy wait until the worker answers
 * (`client.web.ts`). In Safari a file may only grow within the capacity WebKit has granted it, and
 * asking for more goes through the main thread while the worker waits. A synchronous write that has
 * to grow the file therefore waits on a main thread that is waiting on it, until expo-sqlite gives
 * up after 15 s: the tab takes no input for that long, the write is reported as failed, and the
 * worker makes it anyway a moment later. On a first launch that was a minute in all.
 *
 * WebKit keeps the capacity it grants for as long as the file is open. So expo-sqlite's worker is
 * patched (`patches/expo-sqlite+*.patch`) to ask for room — 4 MiB past each file's end — whenever it
 * answers an **asynchronous** call, which is when the main thread is free to pass the request on.
 * The database opens asynchronously, so it starts with room. This is the other half: one
 * asynchronous call, which does nothing else, before every batch of writes that may use the room up.
 * The patched worker asks again only when less than half of it is left, so most of these cost one
 * round trip to the worker and nothing more.
 *
 * Other browsers grant room from the worker itself, and there this is a round trip that changes
 * nothing.
 *
 * **It never fails.** It only asks ahead; a call that fails is room not asked for, and the write that
 * follows still runs and reports its own failure if it has one. Failing here would turn the one into
 * the other, and stop an import or a pull over a call that wrote nothing.
 */
export function makeRoom(): Promise<void> {
  const asked = askForRoom();
  // Registered first, so it runs before anything waiting on `roomBeingMade` hears the answer.
  inFlight.add(asked);
  void asked.then(() => inFlight.delete(asked));
  return asked;
}

async function askForRoom(): Promise<void> {
  try {
    const database = await databaseWhenOpen();
    await database.execAsync('SELECT 1');
  } catch {
    // Room not asked for; see above.
  }
}

/** The calls that are out, each settled only once the worker has answered it (never rejected). */
const inFlight = new Set<Promise<void>>();

/**
 * **Whether room is being made right now, and when it will be done** (the review of PR #164). While
 * the worker takes room it needs the main thread, so the main thread must not start a synchronous
 * call meanwhile: that call would wait on the worker, the worker on the main thread, and Safari would
 * sit for 15 s again. Every whole-table read waits on this (`readAll.web.ts`), and so every live read
 * does, which is what runs on its own during a pull, on a change or a timer. A synchronous call made
 * some other way in that moment, a save pressed while room is being made, is not held (DESIGN.md §9).
 *
 * `null` when nothing is out. Otherwise a promise that settles, never rejects, once every call out
 * now has been answered; ask again then, since another may have started.
 */
export function roomBeingMade(): Promise<void> | null {
  if (inFlight.size === 0) return null;
  return Promise.all(inFlight).then(() => undefined);
}

type Assert<T extends true> = T;

/** The browser's calls are the phone's, as `WebReadAllMatchesNative` proves for `readAll`. */
export type WebMakeRoomMatchesNative = Assert<
  [typeof makeRoom, typeof roomBeingMade] extends [typeof nativeMakeRoom, typeof nativeRoomBeingMade] ? true : false
>;
