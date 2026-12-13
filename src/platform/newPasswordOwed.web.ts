import { useSyncExternalStore } from 'react';

import type {
  forgetNewPassword as nativeForget,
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
 */
const KEY = 'ponor-new-password';
const HOUR_MS = 60 * 60 * 1000;

const listeners = new Set<() => void>();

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

export function forgetNewPassword(): void {
  window.localStorage.removeItem(KEY);
  for (const listener of listeners) listener();
}

function read(userId: string | null): NewPasswordOwed {
  if (userId === null) return 'none';
  try {
    const { user, state, at } = (JSON.parse(window.localStorage.getItem(KEY) ?? 'null') ?? {}) as Record<string, unknown>;
    if (user !== userId || typeof at !== 'number' || Date.now() - at > HOUR_MS) return 'none';
    return state === 'owed' || state === 'saved' ? state : 'none';
  } catch {
    return 'none';
  }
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
    (typeof useNewPasswordOwed extends typeof nativeUse ? true : false)
>;
