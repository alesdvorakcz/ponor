// `usePreventRemove` and `useNavigation` are expo-router's own public exports; `leaveScreen.ts` still
// owns where a departure GOES, and this owns whether it happens at all.
import { useNavigation, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { t } from '../i18n';
import { confirmDestructive } from '../platform/confirmDestructive';

/** What is half-written, for the question's own words (`discard.*`, src/i18n). */
export type DiscardSubject = 'dive' | 'site' | 'center' | 'gear' | 'certification' | 'report' | 'name' | 'username';

export interface DiscardGuard {
  /**
   * Whether the page holds anything the diver put there. **Measured against what the page opened
   * with**: a name handed over by the picker or a value carried from the last dive is not their work,
   * and a question asked on every way out is one that stops being read.
   */
  dirty: boolean;
  subject: DiscardSubject;
  /** The thing exists already, so it is the changes that would go and it stays as it was. */
  editing?: boolean;
  /**
   * The question is going up: for a page whose save may still be waiting for something. It has to take
   * that save back, or it would write behind a question that says nothing will be saved.
   */
  onAsk?: () => void;
  /** Asked at the moment of leaving: the diver has decided elsewhere already, so there is no question. */
  decided?: () => boolean;
}

/** One page's part in a way out that would take it. */
interface Told {
  id: string;
  here: () => boolean;
  decided: () => boolean;
  ask: (yes: () => void) => void;
  letGo: () => void;
  /** The SAME action that was stopped, repeated: a swipe-back swipes back, a Cancel cancels, a press on a tab lands on it. */
  repeat: () => void;
}

/** The guarded pages there are, the lowest first. */
const opened = new Set<string>();
let told: Told[] = [];

/**
 * The router tells **every** page a way out would take, one after another in one go (a press on a tab
 * takes the whole stack), and two dialogs over each other is no question at all. So they are gathered,
 * and asked in turn once it has finished.
 */
function tell(page: Told): void {
  told.push(page);
  if (told.length > 1) return;
  void Promise.resolve().then(() => {
    const order = [...opened];
    const pages = told.sort((one, other) => order.indexOf(other.id) - order.indexOf(one.id));
    told = [];
    askInTurn(pages, 0);
  });
}

/**
 * The highest page first, and **nobody is let go before everybody has agreed**. The way out is one act:
 * a page let go at its own yes would stand there without a guard after a no to the next question, and
 * one that took its guard back by the clock asked again while the diver was still thinking about the
 * other, with no way out of the two (review of PR #172).
 */
function askInTurn(pages: readonly Told[], at: number): void {
  const page = pages[at];
  if (page === undefined) {
    for (const each of pages) each.letGo();
    pages[0]?.repeat();
    return;
  }
  const next = () => askInTurn(pages, at + 1);
  if (page.decided()) return next();
  page.ask(() => {
    // iOS keeps its dialog up over whatever comes next. A save that landed behind it has closed the
    // page, and the same action again would take the page underneath.
    if (pages.every((each) => each.here())) next();
  });
}

/**
 * **Asking before something half-written is thrown away** (M3m on the dive form, the owner: `‹ Cancel`
 * and the edge-swipe beside it both discarded a filled-in form without a word; every form since #143,
 * whose rail is on each of them and one press from anywhere).
 *
 * **One guard, not one handler per control, because there is not one door.** `‹ Cancel`, iOS'
 * edge-swipe, Android's hardware back and the rail's tabs all end in a navigation action removing
 * this route, and `usePreventRemove` holds back every one of them while there is something to lose
 * (it replaced the `beforeRemove` listener this was first written as, which expo-router 58 removed).
 * On web the same hook adds another door: it asks the browser to confirm a reload or a closed tab
 * (the browser's own *Leave site?*).
 *
 * **The function it hands back is what stops the guard firing on its own success**: a page that has
 * saved calls it and leaves, at the exact moment it is dirtiest. It lifts the guard twice over, at
 * once for the navigation about to happen, and through `leaving`, which brings the hook's own
 * argument into line (it warns in development when the two disagree).
 *
 * **Two such pages can lie on each other** — a new site over the dive it is for — and each asks for
 * itself, the top one first (`askInTurn`). A no to either keeps both, guards and all.
 *
 * The question itself goes to `confirmDestructive`: §10's rule that the destructive weight belongs to
 * chrome the app does not draw.
 */
export function useDiscardGuard({ dirty, subject, editing = false, onAsk, decided }: DiscardGuard): () => void {
  const [leaving, setLeaving] = useState(false);
  const navigation = useNavigation();
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const id = useId();
  useEffect(() => {
    opened.add(id);
    return () => {
      opened.delete(id);
    };
  }, [id]);

  // `lift` as the question's own answer reaches it, from inside the call that makes it.
  const lifting = useRef<() => void>(() => {});
  const lift = usePreventRemove(dirty && !leaving, ({ repeat }) =>
    tell({
      id,
      here: () => here.current,
      decided: () => decided?.() === true,
      ask: (yes) => {
        onAsk?.();
        confirmDestructive({
          title: editing ? t('discard.editTitle') : t(`discard.title.${subject}`),
          body: editing ? t(`discard.editBody.${subject}`) : t('discard.body'),
          confirmLabel: t('discard.confirm'),
          cancelLabel: t('discard.keep'),
          onConfirm: yes,
        });
      },
      letGo: () => {
        setLeaving(true);
        lifting.current();
      },
      repeat,
    }),
  );
  useEffect(() => {
    lifting.current = lift;
  }, [lift]);

  /**
   * **iOS' edge-swipe is switched off while there is something to lose.** The native stack pops the
   * screen on the gesture before JS is consulted, and the question was left hanging over the list it
   * had already returned to (M3m, found on the device). It is not a lesser fix: a gesture that does not
   * fire discards nothing, and `‹ Cancel` remains where it has always been, and asks. Since expo-router
   * 58 the stack also hands `usePreventRemove`'s state to the screen as `preventNativeDismiss`; the
   * gesture stays off as before (#86), the two are not applied in the same step, and a swipe that
   * starts in between reaches the guard, which asks.
   *
   * Only while dirty, never for the screen's whole life: a diver who opened a form and changed their
   * mind keeps every way out they normally have.
   */
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !dirty });
    if (!dirty) return;
    // The switch is the page's, which can outlive the form on it: a place that is gone while it is being
    // edited leaves *not found* standing there.
    return () => navigation.setOptions({ gestureEnabled: true });
  }, [navigation, dirty]);

  return useCallback(() => {
    setLeaving(true);
    lift();
  }, [lift]);
}
