/** Which side of its mark a name stands on; null where there is no room for it. */
export type Side = 'right' | 'left' | null;

/** A mark's middle on the map and its radius, and how big its name is drawn, in pixels. */
export interface Name {
  x: number;
  y: number;
  radius: number;
  width: number;
  height: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Between a mark's edge and its name. */
export const NAME_GAP = 6;

const meet = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * **A name stands only where it covers nothing** (#181), the app's rule (`@app/domain/mapLabels`): to
 * the right of its mark, else to the left, else nowhere, and the first of `names` chooses first. `free`
 * is the part of the map that nothing lies over.
 */
export function placeNames(names: readonly Name[], free: Box): Side[] {
  const marks = names.map(({ x, y, radius }) => ({ left: x - radius, top: y - radius, right: x + radius, bottom: y + radius }));
  const taken: Box[] = [];
  return names.map(({ x, y, radius, width, height }, own) => {
    const away = radius + NAME_GAP;
    for (const side of ['right', 'left'] as const) {
      const left = side === 'right' ? x + away : x - away - width;
      const box = { left, top: y - height / 2, right: left + width, bottom: y + height / 2 };
      const inside = box.left >= free.left && box.right <= free.right && box.top >= free.top && box.bottom <= free.bottom && x >= free.left && x <= free.right;
      if (!inside || taken.some((one) => meet(one, box)) || marks.some((mark, at) => at !== own && meet(mark, box))) continue;
      taken.push(box);
      return side;
    }
    return null;
  });
}
