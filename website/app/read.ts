/**
 * **How anything the server answers is read** (#181): each value for what it should be, and nothing in
 * its place when it is something else, so one damaged part never takes a page with it.
 */
export type Row = Record<string, unknown>;

export const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
export const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
export const figure = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** The end of a place's id, which its address carries (`address.ts`). */
export const end = (value: unknown): string | null => (typeof value === 'string' && /^[0-9a-f]{12}$/.test(value) ? value : null);

/** A word out of one of the app's vocabularies. One this build does not know is handed on: the app's
 * formatters write such a word as it stands, on the website as on a phone (DESIGN.md §10). */
export const word = <T extends string>(value: unknown): T | null => text(value) as T | null;
export const words = <T extends string>(value: unknown): T[] =>
  Array.isArray(value) ? value.filter((one): one is T => text(one) !== null) : [];

/** Both or neither: half a position is a place somewhere else. */
export function position(latitude: unknown, longitude: unknown): { latitude: number | null; longitude: number | null } {
  const [north, east] = [figure(latitude), figure(longitude)];
  return north === null || east === null ? { latitude: null, longitude: null } : { latitude: north, longitude: east };
}
