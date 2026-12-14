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
 * without being any further down. The order names pickers and chip rows too; only text fields
 * register, and only while mounted, so the walk steps over everything a keyboard cannot land
 * in and everything collapsed behind a chevron.
 *
 * Moving focus is the caller's (`focus`) — on the dive form it is react-hook-form's own
 * `setFocus`, which reaches the input through the `field.ref` every `FormField` already hands
 * over. A page that holds its fields itself leaves it out, and each field brings its own
 * (`WalkField`).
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

interface FocusChain {
  /** A text field on screen, with its own way in; the returned function takes it off again. */
  register(name: string, focusSelf: () => void): () => void;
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
  /** One text field on the page: there is no walk to offer. */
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
  children,
}: {
  order: readonly string[];
  /** The page's own way into a field; left out, the field's. */
  focus?: (name: string) => void;
  /** No text field after this one on screen — the keyboard's work is done. */
  onEnd?: () => void;
  children?: ReactNode;
}) {
  const mounted = useRef(new Map<string, () => void>());
  const at = useRef<string | null>(null);
  const [around, setAround] = useState<{ back: string | null; on: string | null; alone: boolean }>({ back: null, on: null, alone: true });
  // The latest callbacks, read at the press rather than captured at registration, so the chain
  // itself never has to be rebuilt — a rebuilt chain would re-register every field on the form.
  const latest = useRef({ order, focus, onEnd });
  const look = useCallback(() => {
    const { order: names } = latest.current;
    const here = at.current;
    const back = here === null ? null : nextInOrder([...names].reverse(), mounted.current, here);
    const on = here === null ? null : nextInOrder(names, mounted.current, here);
    const alone = mounted.current.size < 2;
    setAround((was) => (was.back === back && was.on === on && was.alone === alone ? was : { back, on, alone }));
  }, []);
  useEffect(() => {
    latest.current = { order, focus, onEnd };
    look();
  });
  const go = useCallback((name: string) => {
    const { focus: moveTo } = latest.current;
    if (moveTo !== undefined) moveTo(name);
    else mounted.current.get(name)?.();
  }, []);
  const chain = useMemo<FocusChain>(
    () => ({
      register(name, focusSelf) {
        mounted.current.set(name, focusSelf);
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
      },
      step(name) {
        const next = nextInOrder(latest.current.order, mounted.current, name);
        if (next === null) latest.current.onEnd();
        else go(next);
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
        if (around.back !== null) go(around.back);
      },
      goOn: () => {
        if (around.on !== null) go(around.on);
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
 * One text field's place in the chain. It registers while mounted, so the step from the row
 * above can land in it; `steps` says whether its OWN return key steps on — false for notes,
 * whose return key writes a new line. `focusSelf` is the field's own way in, for a page that has
 * none of its own. `undefined` back outside a chain, so the field's keyboard is exactly what it was.
 */
export function useFocusChainStep(name: string, steps: boolean, focusSelf?: () => void): FocusChainStep | undefined {
  const chain = useContext(FocusChainContext);
  const self = useRef(focusSelf);
  useEffect(() => {
    self.current = focusSelf;
  });
  useEffect(() => (chain === null ? undefined : chain.register(name, () => self.current?.())), [chain, name]);
  return useMemo<FocusChainStep | undefined>(() => {
    if (chain === null) return undefined;
    const onFocus = () => chain.enter(name);
    return steps ? { onFocus, returnKeyType: 'next', onSubmitEditing: () => chain.step(name) } : { onFocus };
  }, [chain, name, steps]);
}
