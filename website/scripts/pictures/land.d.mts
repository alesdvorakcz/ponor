export interface Around {
  latitude: number;
  longitude: number;
  /** Where in the picture the place stands. */
  at: { x: number; y: number };
  size: { width: number; height: number };
  from?: number;
}
export interface Land {
  countries: { name: string; path: string; islets: string }[];
  lakes: string;
  /** How long a line of coasts and borders shows in the picture, of shapes somebody could know. `specks` is of everything. */
  seen: number;
  specks: number;
}
export const ENOUGH: number;
export function countryOnMap(country: string): string | null;
export function landAround(place: Around & { kilometres: number }): Land;
export function landToKnowBy(place: Around): Land & { kilometres: number };
