import type { ListedSite } from '../catalogueLists';
import { marksPath } from './projection';

/** Sites as two paths of dots on the drawn world. */
export interface WorldMarks {
  confirmed: string;
  other: string;
}

/** Null when none of them has a position, and there is nothing to draw. */
export function marksOf(sites: readonly Pick<ListedSite, 'latitude' | 'longitude' | 'research'>[]): WorldMarks | null {
  const at = (wanted: boolean) =>
    marksPath(sites.flatMap((site) => (site.latitude === null || site.longitude === null || (site.research === 'verified') !== wanted ? [] : [[site.longitude, site.latitude] as const])));
  const [confirmed, other] = [at(true), at(false)];
  return confirmed === '' && other === '' ? null : { confirmed, other };
}
