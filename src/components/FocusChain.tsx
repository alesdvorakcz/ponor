import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard } from 'react-native';

/**
 * **The keyboard's return key walks the form** (2026-11-14, found on a phone). It used to close
 * the keyboard, so a diver moving down the form re-opened it on every row. Now a text field's
 * return key reads "next" and lands in the next text field on screen; from the last one it puts
 * the keyboard away.
 *
 * "Next" is decided by the form's own declared field order rather than by measuring the screen
 * or by the order fields happened to mount in — the dive form already names its order once
 * (`CORE_STRIP_FIELDS` and `FORM_GROUPS`), and a group opened later mounts its fields later
 * without being any further down. The order names places and chip rows too; only text fields and,
 * on an iPhone or an iPad, dates and times register (#155: their picker stands where the keyboard
 * does), and only while mounted, so the walk steps over everything else and everything collapsed
 * behind a chevron.
 *
 * Moving focus is the field's own way in where it brings one (`WalkField`, `DateTimeField`), and
 * otherwise the page's (`focus`) — on the dive form it is react-hook-form's own `setFocus`, which
 * reaches the input through the `field.ref` every `FormField` already hands over.
 *
 * **The bar over the keys takes the same walk, both ways** (#154, `KeyboardBar`): `useWalk` says
 * where it leads from the field the diver is in.
 */
export function nextInOrder(order: readonly string[], mounted: { has(name: string): boolean }, current: string): string | null {
  const from = order.indexOf(current);
  if (from === -1) return null;
  for (let i = from + 1; i < order.length; i += 1) {
    const name = order[i];
    if (name !== undefined && mounted.has(name)) return name;
  }
  return null;
}

/** What a field brings to the walk, read at the press. */
interface Place {
  /** Its own way in, where it has one. */
  way: () => (() => void) | undefined;
  /** An arrow or the return key leads on from it. */
  passed: () => void;
}

interface FocusChain {
  /** A field on screen; the returned function takes it off again. */
  register(name: string, place: Place): () => void;
  /** The diver is in `name` now. */
  enter(name: string): void;
  /** The return key was pressed in `name`. */
  step(name: string): void;
}

const FocusChainContext = createContext<FocusChain | null>(null);

/** Where the walk leads from the field the diver is in. */
export interface Walk {
  canGoBack: boolean;
  canGoOn: boolean;
  /** One field on the page: there is no walk to offer. */
  alone: boolean;
  goBack(): void;
  goOn(): void;
}

const NO_WALK: Walk = { canGoBack: false, canGoOn: false, alone: true, goBack: () => {}, goOn: () => {} };
const WalkContext = createContext<Walk>(NO_WALK);

/** The walk of the page around this component; nowhere to go outside one. */
export function useWalk(): Walk {
  return useContext(WalkContext);
}

export function FocusChainProvider({
  order,
  focus,
  onEnd = Keyboard.dismiss,
  onEnter,
  children,
}: {
  order: readonly string[];
  /** The page's way into a field that brings none of its own. */
  focus?: (name: string) => void;
  /** No field after this one on screen — the keyboard's work is done. */
  onEnd?: () => void;
  /** The diver is in this field now, however they came to it. */
  onEnter?: (name: string) => void;
  children?: ReactNode;
}) {
  const mounted = useRef(new Map<string, Place>());
  const at = useRef<string | null>(null);
  const [around, setAround] = useState<{ back: string | null; on: string | null; alone: boolean }>({ back: null, on: null, alone: true });
  // The latest callbacks, read at the press rather than captured at registration, so the chain
  // itself never has to be rebuilt — a rebuilt chain would re-register every field on the form.
  const latest = useRef({ order, focus, onEnd, onEnter });
  const look = useCallback(() => {
    const { order: names } = latest.current;
    const here = at.current;
    const back = here === null ? null : nextInOrder([...names].reverse(), mounted.current, here);
    const on = here === null ? null : nextInOrder(names, mounted.current, here);
    const alone = mounted.current.size < 2;
    setAround((was) => (was.back === back && was.on === on && was.alone === alone ? was : { back, on, alone }));
  }, []);
  useEffect(() => {
    latest.current = { order, focus, onEnd, onEnter };
    look();
  });
  const go = useCallback((from: string | null, name: string) => {
    if (from !== null) mounted.current.get(from)?.passed();
    const own = mounted.current.get(name)?.way();
    if (own !== undefined) own();
    else latest.current.focus?.(name);
  }, []);
  const chain = useMemo<FocusChain>(
    () => ({
      register(name, place) {
        mounted.current.set(name, place);
        look();
        return () => {
          mounted.current.delete(name);
          if (at.current === name) at.current = null;
          look();
        };
      },
      enter(name) {
        at.current = name;
        look();
        latest.current.onEnter?.(name);
      },
      step(name) {
        const next = nextInOrder(latest.current.order, mounted.current, name);
        if (next === null) latest.current.onEnd();
        else go(name, next);
      },
    }),
    [go, look],
  );
  const walk = useMemo<Walk>(
    () => ({
      canGoBack: around.back !== null,
      canGoOn: around.on !== null,
      alone: around.alone,
      goBack: () => {
        if (around.back !== null) go(at.current, around.back);
      },
      goOn: () => {
        if (around.on !== null) go(at.current, around.on);
      },
    }),
    [around, go],
  );
  return (
    <FocusChainContext.Provider value={chain}>
      <WalkContext.Provider value={walk}>{children}</WalkContext.Provider>
    </FocusChainContext.Provider>
  );
}

/** What a field hands its input: that the diver is in it, and, where its return key steps, the
 * key's label and its press. */
export interface FocusChainStep {
  onFocus: () => void;
  returnKeyType?: 'next';
  onSubmitEditing?: () => void;
}

/**
 * One field's place in the chain. It registers while mounted, so the step from the row
 * above can land in it; `steps` says whether its OWN return key steps on — false for notes,
 * whose return key writes a new line, and for a picker, which has none. `focusSelf` is the field's
 * own way in, and `onPassed` hears that the walk led on from it, which a press elsewhere never says.
 * `undefined` back outside a chain, so the field's keyboard is exactly what it was, and
 * for a field that gives no name, which has no place in the walk.
 */
export function useFocusChainStep(
  name: string | null,
  steps: boolean,
  focusSelf?: () => void,
  onPassed?: () => void,
): FocusChainStep | undefined {
  const chain = useContext(FocusChainContext);
  const self = useRef({ focusSelf, onPassed });
  useEffect(() => {
    self.current = { focusSelf, onPassed };
  });
  useEffect(
    () => (chain === null || name === null ? undefined : chain.register(name, { way: () => self.current.focusSelf, passed: () => self.current.onPassed?.() })),
    [chain, name],
  );
  return useMemo<FocusChainStep | undefined>(() => {
    if (chain === null || name === null) return undefined;
    const onFocus = () => chain.enter(name);
    return steps ? { onFocus, returnKeyType: 'next', onSubmitEditing: () => chain.step(name) } : { onFocus };
  }, [chain, name, steps]);
}
