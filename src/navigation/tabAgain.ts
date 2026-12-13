import { type TabName } from './rail';

/**
 * **A press in the rail on the tab that is open** (#143: it goes back to that tab's first page). A page
 * lying over the tabs is the router's to drop (`openTab`); with nothing over them the router has
 * nothing to do, and only the tab itself knows whether something of its own stands in the way: the
 * Dives list does, under a dive that stayed on screen when its window stopped being wide.
 */
const listeners = new Set<(tab: TabName) => void>();

/** Hears every such press until the function it hands back is called. */
export function onTabAgain(listener: (tab: TabName) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function pressedAgain(tab: TabName): void {
  for (const listener of [...listeners]) listener(tab);
}
