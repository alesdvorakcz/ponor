import { useSyncExternalStore } from 'react';

import type {
  forgetNewPassword as nativeForget,
  holdNewPassword as nativeHold,
  NewPasswordOwed,
  newPasswordSaved as nativeSaved,
  oweNewPassword as nativeOwe,
  useNewPasswordOwed as nativeUse,
} from './newPasswordOwed';

/**
 * **The browser's record of a new password still owed** (#173; `newPasswordOwed.ts` says why only a
 * browser has one). In `localStorage`, beside the session it belongs to: every tab of the app reads
 * it, and it survives a reload. Without it the form lived in one tab's memory, and a diver who
 * reloaded the page, or closed the tab, was signed in with no way to set a password but to sign out
 * and ask for another mail.
 *
 * **For an hour**, and for the account that asked alone. A diver who decides against a new password
 * must not be met by the form for ever, since it stands where the account screen's *Sign out* does.
 * The hour is for a form nobody came back to: one being typed in stays, and an emptied one has another
 * hour from there (`holdNewPassword`).
 */
const KEY = 'ponor-new-password';
const HOUR_MS = 60 * 60 * 1000;

const listeners = new Set<() => void>();

interface Kept {
  readonly user: string;
  readonly state: 'owed' | 'saved';
}

let holding = false;

/** The record, or null when there is none, it is over an hour old, or this file did not write it. */
function kept(): Kept | null {
  try {
    const { user, state, at } = (JSON.parse(window.localStorage.getItem(KEY) ?? 'null') ?? {}) as Record<string, unknown>;
    if (typeof user !== 'string' || typeof at !== 'number' || (!holding && Date.now() - at > HOUR_MS)) return null;
    return state === 'owed' || state === 'saved' ? { user, state } : null;
  } catch {
    return null;
  }
}

function keep(user: string, state: 'owed' | 'saved'): void {
  window.localStorage.setItem(KEY, JSON.stringify({ user, state, at: Date.now() }));
  for (const listener of listeners) listener();
}

export function oweNewPassword(userId: string): void {
  keep(userId, 'owed');
}

export function newPasswordSaved(userId: string): void {
  keep(userId, 'saved');
}

export function forgetNewPassword(userId?: string): boolean {
  const record = kept();
  if (userId !== undefined && record !== null && record.user !== userId) return false;
  const wasOwed = record?.state === 'owed';
  window.localStorage.removeItem(KEY);
  for (const listener of listeners) listener();
  return wasOwed;
}

export function holdNewPassword(typing: boolean): void {
  const record = kept();
  if (holding && !typing && record?.state === 'owed') keep(record.user, 'owed');
  holding = typing;
}

function read(userId: string | null): NewPasswordOwed {
  const record = kept();
  return record !== null && record.user === userId ? record.state : 'none';
}

/** Another tab's write arrives as `storage`. A tab that an iPhone had put to sleep is told nothing,
 * so it reads again when it is looked at. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  document.addEventListener('visibilitychange', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
    document.removeEventListener('visibilitychange', listener);
  };
}

export function useNewPasswordOwed(userId: string | null): NewPasswordOwed {
  return useSyncExternalStore(subscribe, () => read(userId));
}

type Assert<T extends true> = T;

/** Type-level proof that the browser's record is substitutable for the phone's (`import type`, so erased). */
export type WebNewPasswordOwedMatchesNative = Assert<
  (typeof oweNewPassword extends typeof nativeOwe ? true : false) &
    (typeof newPasswordSaved extends typeof nativeSaved ? true : false) &
    (typeof forgetNewPassword extends typeof nativeForget ? true : false) &
    (typeof holdNewPassword extends typeof nativeHold ? true : false) &
    (typeof useNewPasswordOwed extends typeof nativeUse ? true : false)
>;
