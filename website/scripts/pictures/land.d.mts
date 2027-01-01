export interface Around {
  latitude: number;
  longitude: number;
  /** Where in the picture the place stands. */
  at: { x: number; y: number };
  size: { width: number; height: number };
  from?: number;
}
export interface Land {
  name: string;
  path: string;
  islets: string;
  seen: number;
}
export function countryOnMap(country: string): string | null;
export function landAround(place: Around & { kilometres: number }): Land[];
export function landToKnowBy(place: Around): Land[];
