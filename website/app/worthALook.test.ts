import { describe, expect, it } from 'vitest';

import { endFromParam } from './address';
import type { ListedSite } from './catalogueLists';
import { text } from './text';
import { WORTH_A_LOOK } from './worthALook';
import { dayOf, lookView } from './worthALookView';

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

  it('has the same ones all day, by UTC', () => {
    const midnight = Date.UTC(2027, 0, 1);
    expect([midnight, midnight + 86_399_999, midnight + 86_400_000, midnight - 1].map((ms) => dayOf(ms) - dayOf(midnight))).toEqual([0, 0, 1, -1]);
    expect(Number.isInteger(dayOf(midnight + 1))).toBe(true);
  });

  it('has others the next day, not those of the first press, and gives each its day, however long the list is', () => {
    for (let length = 7; length <= 20; length++) {
      const group = Array.from({ length }, (_, at) => [String(at + 1).padStart(12, '0'), `${at}.`] as const);
      const its = group.map(([param]) => site(param));
      const days = Array.from({ length: length * 3 }, (_, day) => lookView(its, regions, day, { wrecks: group, animals: group, unlike: group })!);
      for (const kind of [0, 1, 2]) {
        const shown = days.map((view) => view[kind]!.places.slice(0, 2).map(({ hook }) => hook));
        for (let from = 0; from < days.length; from += length) expect(new Set(shown.slice(from, from + length).map(([first]) => first)).size, `${length}`).toBe(length);
        shown.slice(1).forEach(([first], day) => expect(shown[day], `${length}, day ${day}`).not.toContain(first));
      }
    }
  });

  it('puts an animal’s place beside every one like nowhere else in time', () => {
    const pairs = new Set(Array.from({ length: 13 * 13 }, (_, day) => lookView(WHOLE, regions, day)!.slice(1).map(({ places }) => places[0]?.path).join()));
    expect(pairs.size).toBeGreaterThan(160);
  });

  it('passes over a place that left the catalogue, is not confirmed any more, or may not be dived', () => {
    for (const less of [all.slice(1), [site(end(1, 1), { research: 'unclear' }), ...all.slice(1)], [site(end(1, 1), { notice: 'prohibited' }), ...all.slice(1)]]) {
      expect(lookView(less, regions, 0, LIST)?.[0]?.places.map(({ hook }) => hook)).toEqual(['Another wreck.']);
    }
    expect(lookView([site(end(1, 1), { notice: 'sensitive' }), ...all.slice(1)], regions, 0, LIST)?.[0]?.places).toHaveLength(2);
  });

  it('stays with the day’s others when an import takes one away', () => {
    const [left] = lookView(WHOLE, regions, 3)!.map(({ places }) => places[5]!);
    const fewer = WHOLE.filter(({ end: its }) => !left!.path.endsWith(its));
    expect(lookView(fewer, regions, 3)!.map(({ places }) => places[0])).toEqual(lookView(WHOLE, regions, 3)!.map(({ places }) => places[0]));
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

  it('says why in a sentence or two, in 150 characters at most', () => {
    for (const [param, hook] of entries) {
      expect(hook, param).toMatch(/^[A-Z][^"']*\.$/);
      expect(hook.length, param).toBeLessThanOrEqual(150);
    }
  });
});
