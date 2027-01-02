import { describe, expect, it } from 'vitest';

import { endFromParam } from './address';
import { type ListedSite, readNamed } from './catalogueLists';
import type { PlacePhoto } from './placePhoto';
import { text } from './text';
import { WORTH_A_LOOK } from './worthALook';
import { type Look, threeAt } from './threeAt';
import { dayOf, endsNamed, lookView } from './worthALookView';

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
const PICTURE = { file: 'made-up-1a2b3c4d.webp', width: 1200, height: 1236, top: 336, kind: 'photo', year: 2007, author: 'A. Diver', licence: 'CC BY 2.0', licence_url: 'https://creativecommons.org/licenses/by/2.0/' };

describe('places worth a look (#181)', () => {
  it('says of each what it is, where, how deep, and why somebody would go', () => {
    const [wrecks] = lookView(all, regions, 0, undefined, LIST) ?? [];
    expect(wrecks?.title).toBe(text.front.look.kinds.wrecks);
    expect(wrecks?.places[0]).toEqual({ path: `/site/place-01-${end(1, 1)}`, name: 'Place 01', where: 'Red Sea, Egypt', depth: '17–30 m', hook: 'A wreck.', photo: null });
  });

  it('says where without a region, and nothing of a depth nobody knows', () => {
    const view = lookView([site(end(1, 1), { regionId: null, minDepthM: null, maxDepthM: null }), ...all.slice(1)], regions, 0, undefined, LIST);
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
      const days = Array.from({ length: length * 3 }, (_, day) => lookView(its, regions, day, undefined, { wrecks: group, animals: group, unlike: group })!);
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
      expect(lookView(less, regions, 0, undefined, LIST)?.[0]?.places.map(({ hook }) => hook)).toEqual(['Another wreck.']);
    }
    expect(lookView([site(end(1, 1), { notice: 'sensitive' }), ...all.slice(1)], regions, 0, undefined, LIST)?.[0]?.places).toHaveLength(2);
  });

  it('stays with the day’s others when an import takes one away', () => {
    const [left] = lookView(WHOLE, regions, 3)!.map(({ places }) => places[5]!);
    const fewer = WHOLE.filter(({ end: its }) => !left!.path.endsWith(its));
    expect(lookView(fewer, regions, 3)!.map(({ places }) => places[0])).toEqual(lookView(WHOLE, regions, 3)!.map(({ places }) => places[0]));
  });

  it('is not there when one of the three would be empty', () => {
    expect(lookView(all.slice(0, 5), regions, 0, undefined, LIST)).toBeNull();
  });

  it('asks the server about every one of them', () => {
    expect(endsNamed(LIST)).toEqual([end(1, 1), end(1, 2), end(2, 1), end(2, 2), end(2, 3), end(3, 1), end(3, 2)]);
    expect(endsNamed()).toHaveLength(Object.values(WORTH_A_LOOK).flat().length);
    // File 16 answers a hundred.
    expect(endsNamed().length).toBeLessThanOrEqual(100);
  });

  it('shows a merged place as the one it was merged into, with that one’s picture', () => {
    const now = readNamed({ [end(1, 1)]: [end(9, 9), [PICTURE]], [end(1, 2)]: [end(1, 2), []] });
    const [first, second] = lookView([site(end(9, 9), { name: 'Survivor' }), ...all.slice(1)], regions, 0, now, LIST)![0]!.places;
    expect(first).toMatchObject({ path: `/site/survivor-${end(9, 9)}`, name: 'Survivor', hook: 'A wreck.' });
    expect(first?.photo).toEqual({
      file: '/photos/made-up-1a2b3c4d-plain.webp', width: 1200, height: 900, shows: 'Picture of Survivor. A. Diver', credit: '2007 · A. Diver',
      licence: { text: 'CC BY 2.0', url: 'https://creativecommons.org/licenses/by/2.0/' }, source: null,
    });
    expect(second?.photo).toBeNull();
  });

  it('shows a place once, though two of them were merged into each other or into a third', () => {
    const into = (its: string) => [its, []];
    const names = (now: object) => lookView([site(end(9, 9)), ...all], regions, 0, readNamed(now), LIST)!.flatMap(({ places }) => places.map(({ path }) => path));
    const one = names({ [end(1, 1)]: into(end(2, 1)), [end(2, 1)]: into(end(2, 1)) });
    expect([one.length, new Set(one).size]).toEqual([6, 6]);
    const third = names({ [end(1, 1)]: into(end(9, 9)), [end(2, 2)]: into(end(9, 9)) });
    expect([third.length, new Set(third).size]).toEqual([6, 6]);
  });
});

describe('the one that leads with its picture (#274)', () => {
  const photo = { file: '/x.webp' } as PlacePhoto;
  /** Kinds whose places have a picture where the letter is large. */
  const look = (day: number, ...kinds: string[]): Look => ({
    day,
    kinds: kinds.map((letters, at) => ({ title: `kind ${at}`, places: [...letters].map((name) => ({ path: `/${name}`, name, where: null, depth: null, hook: '', photo: name === name.toUpperCase() ? photo : null })) })),
  });
  const shown = (view: Look, step: number) => {
    const { lead, rest } = threeAt(view, step);
    return [lead?.name ?? '-', ...rest.map(({ name }) => name)].join('');
  };

  it('is the one that has one, beside the two others in their order', () => {
    expect(shown(look(0, 'abc', 'def', 'Ghi'), 0)).toBe('Gad');
    expect(threeAt(look(0, 'abc', 'dEf', 'ghi'), 1)).toMatchObject({ lead: { name: 'E', kind: 'kind 1' }, rest: [{ kind: 'kind 0' }, { kind: 'kind 2' }] });
  });

  it('is another from day to day and from press to press, when several have one', () => {
    expect([0, 1, 2, 3].map((day) => shown(look(day, 'A', 'B', 'C'), 0))).toEqual(['ABC', 'BAC', 'CAB', 'ABC']);
    expect([0, 1, 2].map((step) => shown(look(0, 'A', 'b', 'C'), step))).toEqual(['AbC', 'CAb', 'AbC']);
  });

  it('is there although none of the three has one: the first kind that has any gives it', () => {
    expect(shown(look(0, 'abcdEf', 'ghi', 'jkl'), 0)).toBe('Egj');
    expect(shown(look(0, 'ab', 'ghI', 'jkl'), 0)).toBe('Iaj');
    expect(shown(look(0, 'ab', 'cd', 'ef'), 0)).toBe('-ace');
    // One kind gives up its turn, and the others keep theirs.
    expect(shown(look(0, 'abcdEf', 'ghIj', 'klMn'), 0)).toBe('Egk');
  });

  it('is there every day of a year and at every press, and is no ship of the press or the day beside it', () => {
    // What is known to have one on the day this was written. More of them only make it easier.
    const pictured = ['baron-gautsch', 'fujikawa-maru', 'hilma-hooker', 'sms-kronprinz-wilhelm', 'ss-president-coolidge', 'ss-thistlegorm', 'sweepstakes-schooner', 'um-el-faroud', 'usat-liberty-wreck', 'uss-oriskany', 'stoney-cove'];
    const now = readNamed(Object.fromEntries(Object.values(WORTH_A_LOOK).flat().map(([address]) => {
      const its = endFromParam(address)!;
      return [its, [its, pictured.some((name) => address.startsWith(name)) ? [PICTURE] : []]];
    })));
    const wreck = (day: number, step: number) => {
      const { lead, rest } = threeAt({ day, kinds: lookView(WHOLE, regions, day, now)! }, step);
      expect(lead, `day ${day}, press ${step}`).not.toBeNull();
      return [lead!, ...rest].find(({ kind }) => kind === text.front.look.kinds.wrecks)!.path;
    };
    for (let day = 20_455; day < 20_455 + 365; day++) {
      const today = [0, 1, 2, 3].map((step) => wreck(day, step));
      expect(new Set(today).size, `day ${day}`).toBe(4);
      expect(today.slice(0, 2), `day ${day}`).not.toContain(wreck(day + 1, 0));
    }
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
