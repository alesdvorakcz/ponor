import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';

import type { AuthMode } from '../cloud/auth';
import { mailLimitReached } from '../cloud/mailLimit';
import { useForegroundReturn } from './useForegroundReturn';

/**
 * **Whether *New account* shows a card in place of its form** (#14, the owner's pick B on the
 * canvas: nobody should fill a form in and only then hear that it cannot work today). A new account
 * needs a mail, and the day's mails run out; the server says yes or no (`cloud/mailLimit.ts`).
 *
 * **Asked as the screen opens**, which is on *Sign in*, so the answer is usually there by the time
 * *Create an account* is pressed; again at that press; and again whenever a guest comes back to the
 * app, since the card says *try again tomorrow* and the screen may still be open then.
 *
 * - **A form is never taken away once something is typed in it.** An answer that arrives late
 *   replaces the form only while nobody has typed in it; otherwise the form stays, until it is left
 *   and opened again, and the press says what there is to say (`authenticate`). What was typed on
 *   *Sign in* before the switch does not count: it waits in its rows for the way back.
 * - **Only a real *no* brings the form back.** Not known changes nothing on screen, in either
 *   direction, so a diver who comes back without a signal does not meet a form that cannot work.
 * - **The last question asked is the one believed.** Answers may cross; an older one is dropped.
 */
export function useNewAccountsClosed({
  client,
  guest,
  mode,
  typedHere,
}: {
  /** The account's backend, or null in a build that has none. */
  readonly client: SupabaseClient | null;
  /** Nobody is signed in, and the app has looked. */
  readonly guest: boolean;
  readonly mode: AuthMode;
  /** Something has been typed in the form since it was opened in this mode. */
  readonly typedHere: boolean;
}): boolean {
  const signingUp = mode === 'signUp';
  /** The last real answer. */
  const [usedUp, setUsedUp] = useState(false);
  /** The form was in use when a yes arrived, so it stays until it is left. */
  const [formHeld, setFormHeld] = useState(false);
  const [lastMode, setLastMode] = useState(mode);
  if (mode !== lastMode) {
    setLastMode(mode);
    setFormHeld(false);
  }
  const closed = signingUp && usedUp && !formHeld;

  // What is on screen when an answer arrives, which may be several renders after it was asked for.
  const onScreen = useRef({ openForm: false, typedHere });
  const asked = useRef(0);
  const ask = useRef(() => {});
  useEffect(() => {
    onScreen.current = { openForm: signingUp && !closed, typedHere };
    ask.current = () => {
      if (client === null || !guest) return;
      const question = ++asked.current;
      void mailLimitReached(client, 'confirm').then((answer) => {
        if (question !== asked.current || answer === null) return;
        if (answer && onScreen.current.openForm) setFormHeld(onScreen.current.typedHere);
        setUsedUp(answer);
      });
    };
  });

  useEffect(() => ask.current(), [client, guest]);
  useEffect(() => {
    if (signingUp) ask.current();
  }, [signingUp]);
  useForegroundReturn(() => ask.current());
  // Whatever is still on its way when the screen goes is an answer to nobody.
  useEffect(
    () => () => {
      asked.current += 1;
    },
    [],
  );

  return closed;
}
