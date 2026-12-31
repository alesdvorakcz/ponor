import { describe, expect, it } from 'vitest';

import { endFromParam } from './address';
import type { ListedSite } from './catalogueLists';
import { text } from './text';
import { WORTH_A_LOOK } from './worthALook';
import { lookView } from './worthALookView';

const site = (end: string, more: Partial<ListedSite> = {}): ListedSite => ({
  end, name: `Place ${end.slice(-2)}`, altNames: [], latitude: 1, longitude: 2, country: 'EG', regionId: 'red', siteTypes: ['wreck'], minDepthM: 17, maxDepthM: 30, research: 'verified', notice: null, ...more,
});
const end = (group: number, at: number): string => `${group}0000000000${at}`;
/** Three groups of made-up places: two wrecks, three for the animals, two like nowhere else. */
const LIST = {
  wrecks: [[`one-${end(1, 1)}`, 'A wreck.'], [`two-${end(1, 2)}`, 'Another wreck.']],
  animals: [[`one-${end(2, 1)}`, 'A shark.'], [`two-${end(2, 2)}`, 'A ray.'], [`three-${end(2, 3)}`, 'A fish.']],
  unlike: [[`one-${end(3, 1)}`, 'A postbox.'], [`two-${end(3, 2)}`, 'A forest.']],
} as const;
const all = [end(1, 1), end(1, 2), end(2, 1), end(2, 2), end(2, 3), end(3, 1), end(3, 2)].map((its) => site(its));
const regions = [{ id: 'red', name: 'Red Sea' }];
const firsts = (day: number, sites = all) => lookView(sites, regions, day, LIST)?.map(({ places }) => places[0]?.hook);

describe('places worth a look (#181)', () => {
  it('says of each what it is, where, how deep, and why somebody would go', () => {
    const [wrecks] = lookView(all, regions, 0, LIST) ?? [];
    expect(wrecks?.title).toBe(text.front.look.kinds.wrecks);
    expect(wrecks?.places[0]).toEqual({ path: `/site/place-01-${end(1, 1)}`, name: 'Place 01', where: 'Red Sea, Egypt', depth: '17–30 m', hook: 'A wreck.' });
  });

  it('says where without a region, and nothing of a depth nobody knows', () => {
    const view = lookView([site(end(1, 1), { regionId: null, minDepthM: null, maxDepthM: null }), ...all.slice(1)], regions, 0, LIST);
    expect(view?.[0]?.places[0]).toMatchObject({ where: 'Egypt', depth: null });
  });

  it('has others the next day, the same ones all day, and each of them in turn', () => {
    expect(firsts(20_818)).toEqual(firsts(20_818));
    expect(firsts(20_819)).not.toEqual(firsts(20_818));
    expect(new Set([0, 1, 2].map((day) => firsts(day)?.[1])).size).toBe(3);
  });

  it('does not show tomorrow what a press shows today', () => {
    for (let day = 0; day < 13; day++) {
      const today = lookView(WHOLE, regions, day)!;
      const tomorrow = lookView(WHOLE, regions, day + 1)!;
      today.forEach(({ places }, at) => expect(tomorrow[at]?.places[0]).not.toEqual(places[1]));
    }
  });

  it('passes over a place that left the catalogue, is not confirmed any more, or may not be dived', () => {
    for (const less of [all.slice(1), [site(end(1, 1), { research: 'unclear' }), ...all.slice(1)], [site(end(1, 1), { notice: 'prohibited' }), ...all.slice(1)]]) {
      expect(lookView(less, regions, 0, LIST)?.[0]?.places.map(({ hook }) => hook)).toEqual(['Another wreck.']);
    }
    expect(lookView([site(end(1, 1), { notice: 'sensitive' }), ...all.slice(1)], regions, 0, LIST)?.[0]?.places).toHaveLength(2);
  });

  it('is not there when one of the three would be empty', () => {
    expect(lookView(all.slice(0, 5), regions, 0, LIST)).toBeNull();
  });
});

const WHOLE = Object.values(WORTH_A_LOOK).flatMap((group) => group.map(([param]) => site(endFromParam(param)!)));

describe('the list of them (#181)', () => {
  const entries = Object.values(WORTH_A_LOOK).flat();

  it('is about forty, each named once by an address that finds it', () => {
    expect(entries.length).toBeGreaterThanOrEqual(36);
    expect(entries.map(([param]) => endFromParam(param))).not.toContain(null);
    expect(new Set(entries.map(([param]) => endFromParam(param))).size).toBe(entries.length);
  });

  it('says why in a sentence or two, no longer than three lines of a laptop’s column', () => {
    for (const [param, hook] of entries) {
      expect(hook, param).toMatch(/^[A-Z][^"']*\.$/);
      expect(hook.length, param).toBeLessThanOrEqual(150);
    }
  });
});
