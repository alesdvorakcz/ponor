import { dive } from './diveFixture';
import { type PickerPlace } from './placePicker';
import { SEARCH_GROUPS, searchGroups, shownOf, type SearchGroup, type SearchInput } from './searchGroups';

const place = (id: string, name: string, over: Partial<PickerPlace> = {}): PickerPlace => ({
  id,
  name,
  country: 'EG',
  latitude: null,
  longitude: null,
  createdBy: null,
  dirty: false,
  status: 'active',
  rejectedAt: null,
  ...over,
});

const base: SearchInput = {
  query: '',
  dives: [],
  sites: [],
  centres: [],
  viewer: { signedIn: false, userId: null },
  today: '2027-01-01',
  foldedRegionNames: new Map(),
  opened: new Set(),
  complete: true,
};
const find = (over: Partial<SearchInput>) => searchGroups({ ...base, ...over });
const keys = (groups: readonly SearchGroup[]) => groups.map((group) => group.key);
/** What a group draws, by name for a place and by id for a dive. */
const drawn = (group: SearchGroup | undefined) =>
  group === undefined ? [] : group.key === 'dives' ? group.rows.map((row) => row.id) : group.rows.map((found) => found.row.name);

const reefs = (count: number) => Array.from({ length: count }, (_, i) => place(`s${i}`, `Reef ${String(i).padStart(2, '0')}`));
const reefDives = (count: number) => Array.from({ length: count }, (_, i) => dive({ id: `d${i}`, date: '2026-05-18', siteName: 'Reef out there' }));

it('finds sites, dives and centres by one word, in that order (the owner’s pick 3 B)', () => {
  const groups = find({
    query: 'zenobia',
    sites: [place('s', 'Zenobia Shipwreck'), place('other', 'Elphinstone')],
    dives: [dive({ id: 'd', date: '2026-05-18', notes: 'better than the Zenobia' }), dive({ id: 'not', date: '2026-05-17' })],
    centres: [place('c', 'Zenobia Divers')],
  });
  expect(keys(groups)).toEqual(['sites', 'dives', 'centres']);
  expect(groups.map(drawn)).toEqual([['Zenobia Shipwreck'], ['d'], ['Zenobia Divers']]);
  expect(groups.map((group) => group.count)).toEqual([1, 1, 1]);
  expect([...SEARCH_GROUPS]).toEqual(['sites', 'dives', 'centres']);
});

it('leaves a group with nothing in it out, and finds nothing with nothing typed', () => {
  expect(keys(find({ query: 'reef', sites: reefs(2) }))).toEqual(['sites']);
  expect(keys(find({ query: 'nowhere', sites: reefs(2), dives: reefDives(2) }))).toEqual([]);
  expect(find({ query: '  ', sites: reefs(2), dives: reefDives(2), centres: [place('c', 'Any')] })).toEqual([]);
});

it('draws three of a group while another stands beside it, and counts them all', () => {
  const [sites, dives] = find({ query: 'reef', sites: reefs(38), dives: reefDives(7) });
  expect(sites?.count).toBe(38);
  expect(drawn(sites)).toEqual(['Reef 00', 'Reef 01', 'Reef 02']);
  expect(dives?.count).toBe(7);
  expect(drawn(dives)).toEqual(['d0', 'd1', 'd2']);
});

it('draws a fourth rather than hide one row behind another', () => {
  expect([0, 1, 3, 4, 5, 38].map((count) => shownOf(count, false))).toEqual([0, 1, 3, 4, 3, 3]);
  expect(shownOf(38, true)).toBe(38);
});

it('opens the one group that was asked for, and no other', () => {
  const [sites, dives] = find({ query: 'reef', sites: reefs(38), dives: reefDives(7), opened: new Set(['sites']) });
  expect(drawn(sites)).toHaveLength(38);
  expect(drawn(dives)).toHaveLength(3);
});

it('lists one group alone whole, unless something is missing from the search', () => {
  const buddy = Array.from({ length: 12 }, (_, i) => dive({ id: `d${i}`, date: '2026-05-18', buddy: 'Lucie' }));
  expect(drawn(find({ query: 'lucie', dives: buddy, sites: reefs(3) })[0])).toHaveLength(12);
  // A sentence stands under the group then, and under twelve dives nobody would meet it.
  expect(drawn(find({ query: 'lucie', dives: buddy, sites: reefs(3), complete: false })[0])).toHaveLength(3);
});

// The picker's order and the picker's ways to a name, by asking the picker (`pickerGroups`).
it('puts the places the diver has dived first, then the names that begin with the word', () => {
  const sites = [place('a', 'Abu Ras'), place('b', 'Ras Abu Galum'), place('c', 'Ras Umm Sid'), place('d', 'The Terraces')];
  const dives = [dive({ id: 'd1', date: '2026-05-18', siteId: 'c', siteName: 'Ras Umm Sid', maxDepthM: 28.4 })];
  const [group] = find({ query: 'ras', sites, dives });
  expect(drawn(group)).toEqual(['Ras Umm Sid', 'Ras Abu Galum', 'Abu Ras']);
  expect(group?.key === 'sites' && group.rows.map((found) => found.dived)).toEqual([true, false, false]);
});

it('finds a site by another name and by its region, and no centre by a region', () => {
  const names = new Map([['red', 'red sea']]);
  const sites = [place('a', 'Kamena vrata', { altNames: ['Stone Gate'] }), place('b', 'Elphinstone', { regionId: 'red' })];
  expect(drawn(find({ query: 'stone gate', sites })[0])).toEqual(['Kamena vrata']);
  expect(drawn(find({ query: 'red sea', sites, foldedRegionNames: names })[0])).toEqual(['Elphinstone']);
  expect(find({ query: 'red sea', centres: [place('c', 'Nautica', { regionId: 'red' })], foldedRegionNames: names })).toEqual([]);
});

it('reads the word as every search in the app does, without accents or case', () => {
  expect(drawn(find({ query: 'ZELEZNA', sites: [place('a', 'Železná')] })[0])).toEqual(['Železná']);
});
