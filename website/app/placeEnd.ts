/** How an address says which place it is. In a file of its own, without a word of the app: a browser reads it too. */

/** The end of a place's id that its address carries: the last twelve characters, a uuid's last group. */
export const placeEnd = (id: string): string => id.slice(-12);

/**
 * The end a site is found by, out of whatever stands in its address: any name before it, none, or the
 * whole id. Null when there is no end, which is a page nobody has.
 */
export function endFromParam(param: string): string | null {
  return /(?:^|-)([0-9a-f]{12})$/i.exec(param)?.[1]?.toLowerCase() ?? null;
}
