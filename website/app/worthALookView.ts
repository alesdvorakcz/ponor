import { countryName } from '@app/format/display';

import { endFromParam, sitePath } from './address';
import type { ListedSite } from './catalogueLists';
import { joined, orNull } from './joined';
import { depthWords, named } from './placeWords';
import { text } from './text';
import { WORTH_A_LOOK } from './worthALook';

export interface LookPlace {
  path: string;
  name: string;
  where: string | null;
  depth: string | null;
  hook: string;
}
/** One of the three that stand beside each other. The first of its places is the day's, and a press shows the next. */
export interface LookKind {
  title: string;
  places: LookPlace[];
}

type Kind = keyof typeof WORTH_A_LOOK;
type List = Record<Kind, readonly (readonly [address: string, why: string])[]>;

/** From one day to the next. Not one, or tomorrow would show what a press has shown today. */
const STRIDE = 5;

/**
 * The places worth a look on one day (`day` counts days, in UTC), a wreck, one for its animals and one like
 * nowhere else. **The same for everybody all day**, so the page can be kept. A place that left the
 * catalogue, is not confirmed any more or may not be dived is passed over; without one of the three there
 * is nothing.
 */
export function lookView(sites: readonly ListedSite[], regions: readonly { id: string; name: string }[], day: number, list: List = WORTH_A_LOOK): LookKind[] | null {
  const found = new Map(sites.map((site) => [site.end, site]));
  const regionNames = new Map(regions.map(({ id, name }) => [id, name]));
  const kinds = (Object.keys(list) as Kind[]).map((kind) => {
    const places = list[kind].flatMap(([address, hook]): LookPlace[] => {
      const site = found.get(endFromParam(address) ?? '');
      if (site === undefined || site.research !== 'verified' || site.notice === 'prohibited') return [];
      const country = site.country === null ? null : (countryName(site.country) ?? site.country);
      return [{ path: sitePath(site), name: named(site.name), where: orNull(joined([regionNames.get(site.regionId ?? '') ?? null, country], ', ')), depth: depthWords(site.minDepthM, site.maxDepthM), hook }];
    });
    const first = (day * STRIDE) % Math.max(1, places.length);
    return { title: text.front.look.kinds[kind], places: [...places.slice(first), ...places.slice(0, first)] };
  });
  return kinds.every(({ places }) => places.length > 0) ? kinds : null;
}
