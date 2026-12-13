// `usePreventRemove` and `useNavigation` are expo-router's own public exports; `leaveScreen.ts` still
// owns where a departure GOES, and this owns whether it happens at all.
import { useNavigation, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { t } from '../i18n';
import { confirmDestructive } from '../platform/confirmDestructive';

/** What is half-written, for the question's own words (`discard.*`, src/i18n). */
export type DiscardSubject = 'dive' | 'site' | 'center' | 'gear' | 'certification' | 'report';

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

/**
 * The guarded pages there are, the lowest first, and whether each has something to lose now. The router
 * tells **every** page that an action would take (a press on a tab takes the whole stack), and two
 * dialogs over each other is no question at all: only the highest one that stands asks.
 */
const standing = new Map<string, boolean>();
const asks = (id: string) => [...standing].filter(([, armed]) => armed).at(-1)?.[0] === id;

/** How long a page that was let go may stand before it counts as still being here (`leaving`). */
const GONE_WITHIN_MS = 500;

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
 * itself, the top one first and the next once that one has let go. The way out is one act, so a no to the second keeps both pages; the
 * first was let go by then, and `leaving` is taken back once it has plainly not gone anywhere.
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
  // In the order the pages opened: a key that is there already keeps its place when it is set again.
  useLayoutEffect(() => {
    standing.set(id, false);
    return () => {
      standing.delete(id);
    };
  }, [id]);
  useLayoutEffect(() => {
    standing.set(id, dirty && !leaving);
  }, [id, dirty, leaving]);

  const lift = usePreventRemove(dirty && !leaving, ({ repeat }) => {
    // The SAME action that was stopped, repeated — so confirming a swipe-back swipes back, confirming
    // a Cancel cancels and confirming a press on a tab lands on that tab.
    const go = () => {
      standing.set(id, false);
      setLeaving(true);
      repeat();
    };
    if (!asks(id)) return;
    if (decided?.() === true) return go();
    // Not from inside the router's own round of the pages: a browser's dialog answers before it returns,
    // and a yes there would send the action round again while the pages below are still to be told of
    // the first time. The one below would be asked twice.
    void Promise.resolve().then(() => {
      if (!here.current) return;
      onAsk?.();
      confirmDestructive({
        title: editing ? t('discard.editTitle') : t(`discard.title.${subject}`),
        body: editing ? t(`discard.editBody.${subject}`) : t('discard.body'),
        confirmLabel: t('discard.confirm'),
        cancelLabel: t('discard.keep'),
        onConfirm: () => {
          // iOS keeps its dialog up over whatever comes next. A save that landed behind it has closed
          // this page, and the same action again would take the page underneath.
          if (here.current) go();
        },
      });
    });
  });

  useEffect(() => {
    if (!leaving) return;
    const stillHere = setTimeout(() => setLeaving(false), GONE_WITHIN_MS);
    return () => clearTimeout(stillHere);
  }, [leaving]);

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
  }, [navigation, dirty]);

  return useCallback(() => {
    standing.set(id, false);
    setLeaving(true);
    lift();
  }, [id, lift]);
}
