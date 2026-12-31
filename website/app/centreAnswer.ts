import type { Agency, DiveCenter, Service } from '@app/domain/types';

import { isRow, position, type Row, text, words } from './read';
import { type Fate, type NearPlace, nearPlaces, placeAnswer } from './siteAnswer';

/** A dive centre as everybody may read it. The app's own type, without who made it and how it was approved. */
export type PublicCentre = Pick<
  DiveCenter,
  | 'id' | 'name' | 'country' | 'latitude' | 'longitude' | 'website' | 'address' | 'phone' | 'email' | 'openingHours' | 'services' | 'agencies'
  | 'description' | 'source'
>;

export type CentreAnswer =
  | {
      kind: 'centre';
      centre: PublicCentre;
      /** The sites it goes to, the nearest first. Empty for a centre nobody has read that of. */
      goes: NearPlace[];
      near: NearPlace[];
    }
  | Fate;

const publicCentre = (row: Row, id: string): PublicCentre => ({
  id,
  name: text(row.name),
  country: text(row.country),
  ...position(row.latitude, row.longitude),
  website: text(row.website),
  address: text(row.address),
  phone: text(row.phone),
  email: text(row.email),
  openingHours: text(row.opening_hours),
  services: words<Service>(row.services),
  agencies: words<Agency>(row.agencies),
  description: text(row.description),
  source: text(row.source),
});

/** What `website_centre` answered (file 16). */
export const readCentreAnswer = (value: unknown): CentreAnswer =>
  placeAnswer(value, 'website_centre', (row) => {
    const centre = isRow(row.centre) ? row.centre : null;
    const id = centre === null ? null : text(centre.id);
    return centre === null || id === null ? null : { kind: 'centre' as const, centre: publicCentre(centre, id), goes: nearPlaces(row.goes), near: nearPlaces(row.near) };
  });
