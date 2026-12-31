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

const DAY_MS = 86_400_000;
/** The number of a day, in UTC. */
export const dayOf = (ms: number): number => Math.floor(ms / DAY_MS);

const shared = (a: number, b: number): number => (b === 0 ? a : shared(b, a % b));

/**
 * Where a list of so many begins on a day. The step from one day to the next shares no factor with the
 * length, so each place has its day before any has a second, and it is not one, or tomorrow would begin with
 * what a press shows today. Once a list is through it begins `behind` places on, or two lists as long as
 * each other would always show the same pairs. A list of six or fewer may not have such a step.
 */
function startOf(day: number, length: number, behind: number): number {
  let step = 1;
  for (let tried = 5; tried < 5 + length && step === 1; tried++) {
    if (shared(tried, length) === 1 && tried % length !== 1 && (tried + behind) % length > 1) step = tried;
  }
  return (day * step + Math.floor(day / length) * behind) % length;
}

/**
 * The places worth a look on one day (`dayOf`), a wreck, one for its animals and one like
 * nowhere else. **The same for everybody all day**, so the page can be kept. A place that left the
 * catalogue, is not confirmed any more or may not be dived is passed over, and moves no other; without one of
 * the three there is nothing.
 */
export function lookView(sites: readonly ListedSite[], regions: readonly { id: string; name: string }[], day: number, list: List = WORTH_A_LOOK): LookKind[] | null {
  const found = new Map(sites.map((site) => [site.end, site]));
  const regionNames = new Map(regions.map(({ id, name }) => [id, name]));
  const kinds = (Object.keys(list) as Kind[]).map((kind, at) => {
    const start = startOf(day, list[kind].length, at);
    const places = [...list[kind].slice(start), ...list[kind].slice(0, start)].flatMap(([address, hook]): LookPlace[] => {
      const site = found.get(endFromParam(address) ?? '');
      if (site === undefined || site.research !== 'verified' || site.notice === 'prohibited') return [];
      const country = site.country === null ? null : (countryName(site.country) ?? site.country);
      return [{ path: sitePath(site), name: named(site.name), where: orNull(joined([regionNames.get(site.regionId ?? '') ?? null, country], ', ')), depth: depthWords(site.minDepthM, site.maxDepthM), hook }];
    });
    return { title: text.front.look.kinds[kind], places };
  });
  return kinds.every(({ places }) => places.length > 0) ? kinds : null;
}
