import { createContext, useEffect, useState, type ReactNode } from 'react';

/**
 * **Where a pane's dialog is drawn**: over the whole area (rail, list and item), as the board
 * draws it, not over the pane that asked. A dialog (`AdminDialog`) hands its element to the store
 * `AdminScreen` provides, and `AdminOverlayHost` — a component of its own, so a new element
 * re-renders it and nothing else — draws it last in the area. Unmounting the dialog (or its pane,
 * or changing the item, which re-keys the pane) takes it away.
 */
export interface OverlayStore {
  node: ReactNode;
  listeners: Set<() => void>;
  set(node: ReactNode): void;
}

export function createOverlayStore(): OverlayStore {
  const store: OverlayStore = {
    node: null,
    listeners: new Set(),
    set(node) {
      store.node = node;
      store.listeners.forEach((listener) => listener());
    },
  };
  return store;
}

export const AdminOverlayContext = createContext<OverlayStore | null>(null);

export function AdminOverlayHost({ store }: { store: OverlayStore }) {
  const [node, setNode] = useState<ReactNode>(store.node);
  useEffect(() => {
    const listener = () => setNode(store.node);
    store.listeners.add(listener);
    listener();
    return () => {
      store.listeners.delete(listener);
    };
  }, [store]);
  return <>{node}</>;
}
