interface Size {
  width: number;
  height: number;
}

/** Between a mark's middle and its card, and between a card and the map's edge, in pixels. */
const BESIDE = 26;
const EDGE = 10;
/** How far down the card the mark stands. */
const DOWN = 72;

const within = (value: number, most: number): number => Math.max(EDGE, Math.min(value, most - EDGE));

/** Where a card stands beside its mark: to the right of it, else to the left, and always on the map. */
export function cardPlace(mark: { x: number; y: number }, card: Size, map: Size): { left: number; top: number } {
  const right = mark.x + BESIDE;
  const left = mark.x - BESIDE - card.width;
  return {
    left: right + card.width + EDGE <= map.width || left < EDGE ? within(right, map.width - card.width) : left,
    top: within(mark.y - DOWN, map.height - card.height),
  };
}
