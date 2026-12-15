import { useSyncExternalStore } from 'react';

import type { LogbookOwner } from '../db/syncState';
import { t } from '../i18n';

/**
 * **What a sign-in did, said on the Dives list** (#152, the owner's pick A on the board b152).
 *
 * A sign-in that works closes the account page and lands back where *Sign in or create an account*
 * was pressed: Settings, the empty logbook, a place, the admin area. Two things it did are owed to the
 * diver once (§7.4, #115): how many dives from this phone went into the account, and whose logbook was
 * removed to make room. They used to stand on the account page, which a sign-in now leaves at once, so
 * they wait here and the Dives list pins them above itself, as a pull's sync notice is pinned — at once
 * when the sign-in started from Dives, otherwise the first time it is opened. Pressing the notice puts
 * it away.
 *
 * A sign-in made by a mail's link is not here: it lands on the account page, which says it there
 * (`authLinkState.ts`).
 *
 * Module state, as `authLinkState` is, because the writer is a screen that is gone by the time the
 * reader draws. It lives for the app's run and no longer, and it ends with the session it is about
 * (`AuthLinks.tsx`): a notice about one account must not greet the next.
 */
export type SignInNotice = {
  /** §7.4's count: the dives from this phone that went into the account. */
  readonly adopted: number;
  /** Whose logbook was erased to make room (#115), if anybody's. */
  readonly replaced: LogbookOwner | null;
};

let current: SignInNotice | null = null;
const listeners = new Set<() => void>();

function set(next: SignInNotice | null): void {
  current = next;
  for (const listener of listeners) listener();
}

/** Left by a sign-in that worked. One with nothing to say leaves nothing, and takes away what an
 * earlier one left: that was about a sign-in this one has followed. */
export function leaveSignInNotice(notice: SignInNotice): void {
  set(signInNoticeLines(notice).length > 0 ? notice : null);
}

/** Pressed away on the Dives list, or ended with its session. */
export function dismissSignInNotice(): void {
  if (current !== null) set(null);
}

export function signInNotice(): SignInNotice | null {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSignInNotice(): SignInNotice | null {
  return useSyncExternalStore(subscribe, signInNotice, signInNotice);
}

/** The notice's sentences, in the order the account page says them: whose logbook went, then what
 * came in. Made at the draw, so a change of language says them in the new one. */
export function signInNoticeLines(notice: SignInNotice): string[] {
  return [replacedSentence(notice.replaced), adoptionSentence(notice.adopted)].filter(
    (line): line is string => line !== null,
  );
}

/**
 * §7.4's adoption sentence, or `null` when there is nothing to say.
 *
 * "The app **states what it did** afterwards rather than asking first: a prompt at sign-in is
 * a wall in front of the one flow §1 promises is optional, and the answer it collects is one
 * the diver can give better by looking at the list." So this is a statement, in the past
 * tense — §7.4's own example wording, which is where the shape of the sentence comes from.
 *
 * **Zero returns `null` rather than a sentence.** "0 dives from this phone were added to your
 * logbook" is a true sentence about nothing, and a diver signing in on a fresh phone has no
 * use for it. It is also what an adoption that could not run reports (`AuthOutcome.adopted`),
 * so silence is the honest answer in both cases.
 *
 * Exported so its own test reads the string the diver reads. The plural is spelled out rather
 * than bolted on with an `s`, because the verb moves too and "1 dives ... were added" is the
 * kind of sentence that makes an app look unfinished.
 */
export function adoptionSentence(count: number): string | null {
  if (count <= 0) return null;
  // i18next picks the form, so nothing here compares a count with 1: English moves its verb
  // (*was* / *were*) and Czech moves the participle with the noun as well (*byl přidán* ·
  // *byly přidány* · *bylo přidáno*), which is four branches rather than two.
  return t('account.adopted', { count });
}

/** Said beside the adoption count when another account's logbook was erased to make room (#115) —
 * what was done, in the past tense. */
export function replacedSentence(previous: LogbookOwner | null): string | null {
  if (previous === null) return null;
  return previous.email === null
    ? t('account.replacedLogbookUnnamed')
    : t('account.replacedLogbook', { account: previous.email });
}
