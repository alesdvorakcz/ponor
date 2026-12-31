import type { DiveCenter } from '@app/domain/types';
import { wordsOf } from '@app/domain/words';
import { formatDistance, formatPlaceToken, unnamedCenter } from '@app/format/display';

import { centrePath } from './address';
import { joined, listed, orNull, SEPARATOR } from './joined';
import type { PlaceLine } from './placeWords';

/** How a dive centre is put in words wherever it is one of several. */

export const centreNamed = (name: string | null): string => name?.trim() || unnamedCenter();

/** *Courses, rental, nitrox*. */
export const servicesOf = ({ services }: Pick<DiveCenter, 'services'>): string | null => orNull(listed(wordsOf(services).map((one) => formatPlaceToken('services', one))));

/** *PADI, SSI*. An agency this catalogue has no name for says nothing in a line, and stands in the centre's own facts. */
export const agenciesOf = ({ agencies }: Pick<DiveCenter, 'agencies'>, all = false): string | null =>
  orNull(
    wordsOf(agencies)
      .filter((one) => all || one !== 'other')
      .map((one) => (one === 'other' ? formatPlaceToken('agencies', one).toLowerCase() : formatPlaceToken('agencies', one)))
      .join(', '),
  );

export const centreLine = (centre: Pick<DiveCenter, 'name' | 'services' | 'agencies'> & { end: string; distanceKm: number | null }): PlaceLine => ({
  path: centrePath(centre),
  name: centreNamed(centre.name),
  about: orNull(joined([agenciesOf(centre), servicesOf(centre)], SEPARATOR)),
  depth: null,
  end: centre.distanceKm === null ? null : formatDistance(centre.distanceKm, 'metric'),
});
