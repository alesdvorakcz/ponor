import { dive } from './diveFixture';
import { pickerGroups, pickerMapPlaces, provenanceOf, shownBin, type PickerInput, type PickerPlace } from './placePicker';

const place = (over: Partial<PickerPlace> & { id: string }): PickerPlace => ({
  name: over.id,
  country: 'HR',
  latitude: null,
  longitude: null,
  createdBy: null,
  dirty: false,
  status: 'active',
  rejectedAt: null,
  ...over,
});

const guest = { signedIn: false, userId: null };
const me = { signedIn: true, userId: 'me' };

const input = (over: Partial<PickerInput> = {}): PickerInput => ({
  kind: 'site',
  places: [],
  dives: [],
  query: '',
  selectedId: null,
  selectedName: null,
  near: null,
  showAllNear: false,
  nearSite: null,
  viewer: me,
  today: '2026-12-01',
  foldedRegionNames: new Map(),
  ...over,
});

const ids = (group: { rows: { id: string }[] } | undefined) => group?.rows.map((r) => r.id);

describe('pickerGroups', () => {
  it('with nothing typed, lists only places with a dive, most recently dived first', () => {
    const places = [place({ id: 'a' }), place({ id: 'b' }), place({ id: 'c' }), place({ id: 'undived' })];
    const dives = [
      dive({ siteId: 'a', date: '2026-01-10' }),
      dive({ siteId: 'b', date: '2026-05-18' }),
      dive({ siteId: 'c', date: '2026-03-01' }),
    ];
    const groups = pickerGroups(input({ places, dives }));
    expect(groups.map((g) => g.key)).toEqual(['dived']);
    expect(ids(groups[0])).toEqual(['b', 'c', 'a']);
  });

  // Two sites on one boat day: the second dive's site is the one most recently dived, and the
  // list sorted them by the alphabet because it compared dates alone.
  it('dived the same day, the place of the later dive comes first', () => {
    const places = [place({ id: 'alpha', name: 'Alpha' }), place({ id: 'mike', name: 'Mike' }), place({ id: 'zeta', name: 'Zeta' })];
    const dives = [
      dive({ siteId: 'mike', date: '2026-05-17', timeIn: '18:00' }),
      dive({ siteId: 'alpha', date: '2026-05-18', timeIn: '09:00' }),
      dive({ siteId: 'zeta', date: '2026-05-18', timeIn: '14:00' }),
    ];
    expect(ids(pickerGroups(input({ places, dives }))[0])).toEqual(['zeta', 'alpha', 'mike']);
  });

  it('a place dived twice that day ranks by its later dive', () => {
    const places = [place({ id: 'alpha', name: 'Alpha' }), place({ id: 'zeta', name: 'Zeta' })];
    const dives = [
      dive({ siteId: 'zeta', date: '2026-05-18', timeIn: '07:00' }),
      dive({ siteId: 'alpha', date: '2026-05-18', timeIn: '14:00' }),
      dive({ siteId: 'zeta', date: '2026-05-18', timeIn: '16:30' }),
    ];
    expect(ids(pickerGroups(input({ places, dives }))[0])).toEqual(['zeta', 'alpha']);
  });

  // §2.5's order, which the dive numbers follow: with no times, the dive logged second is the
  // later one. The picker agrees with the logbook rather than with the alphabet.
  it('same-day dives with no time keep the logbook’s own order', () => {
    const places = [place({ id: 'alpha', name: 'Alpha' }), place({ id: 'zeta', name: 'Zeta' })];
    const dives = [
      dive({ siteId: 'zeta', date: '2026-05-18', createdAt: '2026-05-18T19:00:00.000Z' }),
      dive({ siteId: 'alpha', date: '2026-05-18', createdAt: '2026-05-18T18:00:00.000Z' }),
    ];
    expect(ids(pickerGroups(input({ places, dives }))[0])).toEqual(['zeta', 'alpha']);
  });

  // A dive with no site id belongs to every row its folded name matches, so two rows can share
  // their latest dive exactly; then the catalogue's own order (folded name, then id) decides.
  it('rows whose latest dive is the same dive keep the catalogue’s order', () => {
    const places = [place({ id: 'k-2', name: 'Kotelna' }), place({ id: 'k-1', name: 'kotelna' })];
    const dives = [dive({ siteName: 'Kotelna', siteId: null })];
    expect(ids(pickerGroups(input({ places, dives }))[0])).toEqual(['k-1', 'k-2']);
  });

  it("dived rows carry the logbook's counts", () => {
    const dives = [
      dive({ siteId: 's', date: '2026-02-01', maxDepthM: 20 }),
      dive({ siteId: 's', date: '2026-05-18', maxDepthM: 34.6 }),
      dive({ siteId: 's', date: '2026-04-01', maxDepthM: 12 }),
      dive({ siteId: 's', date: '2026-03-01', maxDepthM: null }),
      dive({ siteId: 's', date: '2026-12-01', maxDepthM: 80 }),
    ];
    const [group] = pickerGroups(input({ places: [place({ id: 's' })], dives }));
    expect(group?.rows[0]?.dived).toEqual({ dives: 5, lastDate: '2026-12-01', deepestM: 80, sites: 1 });
  });

  // The PR review of #40: *Dived here* means dived. A dive written ahead for a trip is not a visit
  // yet (`hasHappened`, as Stats' sites visited reads it), so it neither counts on a row, nor puts
  // a place under *Dived here* on its own, nor ranks one above a place dived more recently.
  it('leaves dives dated after today out of Dived here, its counts and its order', () => {
    const places = [place({ id: 'past' }), place({ id: 'both' }), place({ id: 'ahead' })];
    const dives = [
      dive({ siteId: 'past', date: '2026-11-28', maxDepthM: 18 }),
      dive({ siteId: 'both', date: '2026-11-02', maxDepthM: 22 }),
      dive({ siteId: 'both', date: '2026-12-05', maxDepthM: 40 }),
      dive({ siteId: 'ahead', date: '2026-12-02' }),
    ];
    const groups = pickerGroups(input({ places, dives }));
    expect(groups.map((g) => g.key)).toEqual(['dived']);
    expect(ids(groups[0])).toEqual(['past', 'both']);
    expect(groups[0]?.rows[1]?.dived).toEqual({ dives: 1, lastDate: '2026-11-02', deepestM: 22, sites: 1 });

    const typed = pickerGroups(input({ places, dives, query: 'ahead' }));
    expect(typed.map((g) => g.key)).toEqual(['other']);
    const mapped = pickerMapPlaces(
      input({ places: places.map((p) => ({ ...p, latitude: 43, longitude: 16 })), dives }),
    );
    expect(mapped.map((m) => [m.row.id, m.group])).toEqual([
      ['past', 'dived'],
      ['both', 'dived'],
      ['ahead', 'other'],
    ]);
  });

  it('a centre row counts the distinct sites dived with it', () => {
    const dives = [
      dive({ centerId: 'c', siteId: 'x' }),
      dive({ centerId: 'c', siteId: 'y' }),
      dive({ centerId: 'c', siteId: 'y' }),
    ];
    const [group] = pickerGroups(input({ kind: 'center', places: [place({ id: 'c' })], dives }));
    expect(group?.rows[0]?.dived).toMatchObject({ dives: 3, sites: 2 });
  });

  it('a row no dive points at is not dived', () => {
    const dives = [dive({ siteId: 'other' })];
    expect(pickerGroups(input({ places: [place({ id: 'p' })], dives }))).toEqual([]);
    const typed = pickerGroups(input({ places: [place({ id: 'p' })], dives, query: 'p' }));
    expect(typed.map((g) => g.key)).toEqual(['other']);
    expect(typed[0]?.rows[0]?.dived).toBeNull();
  });

  it('pairs an unpaired dive to a row by its recorded name, as the rest of the app does', () => {
    const dives = [dive({ siteName: 'Kotelna', siteId: null })];
    const groups = pickerGroups(input({ places: [place({ id: 'k', name: 'Kotelna' })], dives }));
    expect(ids(groups[0])).toEqual(['k']);
  });

  it('typed: dived matches first, then every other matching place at any distance', () => {
    const places = [
      place({ id: 'far', name: 'Vis Reef', latitude: -33, longitude: 151 }),
      place({ id: 'dived', name: 'Vis Wall', latitude: 43, longitude: 16 }),
      place({ id: 'nomatch', name: 'Krk' }),
    ];
    const dives = [dive({ siteId: 'dived' })];
    const groups = pickerGroups(input({ places, dives, query: 'vis' }));
    expect(groups.map((g) => g.key)).toEqual(['dived', 'other']);
    expect(ids(groups[0])).toEqual(['dived']);
    expect(ids(groups[1])).toEqual(['far']);
  });

  it('typed: a dived place that does not match the query is not listed', () => {
    const places = [place({ id: 'a', name: 'Alpha' })];
    const groups = pickerGroups(input({ places, dives: [dive({ siteId: 'a' })], query: 'zzz' }));
    expect(groups).toEqual([]);
  });

  it('orders other places with name-prefix matches first, then the catalogue order', () => {
    const places = [
      place({ id: '1', name: 'Blue Vis' }),
      place({ id: '2', name: 'Vis Wall' }),
      place({ id: '3', name: 'Avis' }),
      place({ id: '4', name: 'Vis Cave' }),
    ];
    const groups = pickerGroups(input({ places, query: 'vis' }));
    expect(ids(groups[0])).toEqual(['4', '2', '3', '1']);
  });

  it('matching folds accents on both sides', () => {
    const places = [place({ id: 'z', name: 'Železná' })];
    expect(ids(pickerGroups(input({ places, query: 'zelezna' }))[0])).toEqual(['z']);
    expect(ids(pickerGroups(input({ places: [place({ id: 'q', name: 'Zelezna' })], query: 'Železná' }))[0])).toEqual([
      'q',
    ]);
  });

  it('lists a catalogue place nobody has dived when its name matches', () => {
    const groups = pickerGroups(input({ places: [place({ id: 'n', name: 'Shark Point' })], query: 'shark' }));
    expect(groups.map((g) => g.key)).toEqual(['other']);
    expect(ids(groups[0])).toEqual(['n']);
  });

  // #31: *Stone Gate* finds *Kamena vrata*, and the row says which name it was found by — the
  // diver typed a name that is not the one on the row, and without a word the row looks like a
  // wrong answer.
  it('says which other name a typed row was found by', () => {
    const places = [place({ id: 'k', name: 'Kamena vrata', altNames: ['Stone Gate'] }), place({ id: 'v', name: 'Vis' })];
    const groups = pickerGroups(input({ places, query: 'stone' }));
    expect(groups.map((g) => g.key)).toEqual(['other']);
    expect(groups[0]?.rows).toEqual([expect.objectContaining({ id: 'k', alsoCalled: 'Stone Gate' })]);

    // Nothing typed, nothing matched by another name: a dived row shows the name it has.
    const dived = pickerGroups(input({ places, dives: [dive({ siteId: 'k' })] }));
    expect(dived[0]?.rows[0]).toMatchObject({ id: 'k', alsoCalled: null });
    // And a row found by its own name says nothing more, whatever else it is called.
    const own = pickerGroups(input({ places, query: 'kamena' }));
    expect(own[0]?.rows[0]).toMatchObject({ id: 'k', alsoCalled: null });
  });

  it("an existing place's full name is listed", () => {
    const groups = pickerGroups(input({ places: [place({ id: 'n', name: 'Shark Point' })], query: ' Shark Point ' }));
    expect(ids(groups[0])).toEqual(['n']);
  });

  it('a place created on this phone moments ago is found', () => {
    const fresh = place({ id: 'new', name: 'Brand New Reef', dirty: true, createdBy: null });
    const groups = pickerGroups(input({ places: [fresh], query: 'brand new', viewer: guest }));
    expect(ids(groups[0])).toEqual(['new']);
    expect(groups[0]?.rows[0]?.provenance).toBe('phoneOnly');
  });

  it('skips a malformed row instead of failing the list', () => {
    const places = [null, undefined, place({ id: 'ok', name: 'Okay' })] as unknown as PickerPlace[];
    expect(ids(pickerGroups(input({ places, query: 'ok' }))[0])).toEqual(['ok']);
    expect(pickerGroups(input({ places: null as unknown as PickerPlace[] }))).toEqual([]);
  });

  it('keeps a null name as null on a dived row', () => {
    const groups = pickerGroups(input({ places: [place({ id: 'u', name: null })], dives: [dive({ siteId: 'u' })] }));
    expect(groups[0]?.rows[0]?.name).toBeNull();
  });

  describe('Near you', () => {
    const fix = { latitude: 43.0, longitude: 16.0 };
    const north = (km: number) => ({ latitude: 43.0 + km / 111.195, longitude: 16.0 });
    // Seven places within 50 km, nearest first by id, and a dived place 200 km away.
    const nearby = Array.from({ length: 7 }, (_, i) =>
      place({ id: `n${i + 1}`, name: `Vis ${i + 1}`, ...north((i + 1) * 5) }),
    );
    const farDived = place({ id: 'farDived', name: 'Vis Far', ...north(200) });
    const places = [...nearby, farDived];
    const dives = [dive({ siteId: 'farDived' })];

    it('with nothing typed and a position, Near you leads with the nearest five, nearest first, then Dived here', () => {
      const groups = pickerGroups(input({ places, dives, near: fix }));
      expect(groups.map((g) => g.key)).toEqual(['near', 'dived']);
      expect(groups[0]?.rows.length).toBe(5);
      expect(groups[0]?.allCount).toBe(7);
      expect(ids(groups[0])).toEqual(['n1', 'n2', 'n3', 'n4', 'n5']);
      const km = groups[0]?.rows.map((r) => r.distanceKm ?? 0) ?? [];
      expect(km).toEqual([...km].sort((a, b) => a - b));
      expect(ids(groups[1])).toEqual(['farDived']);
    });

    it('showAllNear lists every place within 50 km and drops allCount', () => {
      const groups = pickerGroups(input({ places, dives, near: fix, showAllNear: true }));
      expect(groups[0]?.rows.length).toBe(7);
      expect(groups[0]?.allCount).toBeUndefined();
    });

    it('a dived place among the five shown stands only under Near you', () => {
      const groups = pickerGroups(input({ places, dives: [dive({ siteId: 'n2' })], near: fix }));
      expect(ids(groups.find((g) => g.key === 'near'))).toContain('n2');
      expect(groups.find((g) => g.key === 'dived')).toBeUndefined();
      expect(groups[0]?.rows.find((r) => r.id === 'n2')?.dived?.dives).toBe(1);
    });

    it('a dived place within 50 km but beyond the five stays in Dived here until showAllNear', () => {
      const d = [dive({ siteId: 'n7' })];
      const capped = pickerGroups(input({ places, dives: d, near: fix }));
      expect(ids(capped.find((g) => g.key === 'dived'))).toEqual(['n7']);
      expect(ids(capped.find((g) => g.key === 'near'))).not.toContain('n7');
      const all = pickerGroups(input({ places, dives: d, near: fix, showAllNear: true }));
      expect(ids(all.find((g) => g.key === 'near'))).toContain('n7');
      expect(all.find((g) => g.key === 'dived')).toBeUndefined();
    });

    it('five or fewer within range carry no allCount', () => {
      const groups = pickerGroups(input({ places: nearby.slice(0, 5), near: fix }));
      expect(groups[0]?.rows.length).toBe(5);
      expect(groups[0]?.allCount).toBeUndefined();
    });

    it('a place with no usable position is never under Near you', () => {
      const groups = pickerGroups(input({ places: [...nearby.slice(0, 2), place({ id: 'nopos', name: 'Vis Nowhere' })], near: fix }));
      expect(ids(groups[0])).toEqual(['n1', 'n2']);
    });

    it('typed, the position plays no part', () => {
      const typed = pickerGroups(input({ places, dives, near: fix, query: 'vis' }));
      const without = pickerGroups(input({ places, dives, query: 'vis' }));
      expect(typed.map((g) => g.key)).toEqual(['dived', 'other']);
      expect(typed).toEqual(without);
    });

    it('leaves distance null outside the near groups', () => {
      const groups = pickerGroups(input({ places, query: 'vis' }));
      expect(groups[0]?.rows.every((r) => r.distanceKm === null)).toBe(true);
    });

    it('rows carry the description and the point', () => {
      const rows = pickerGroups(
        input({
          places: [
            place({ id: 'blank', name: 'Blank', description: '  ', ...north(1) }),
            place({ id: 'ridge', name: 'Ridge', description: 'Ridge', ...north(2) }),
            place({ id: 'none', name: 'None' }),
          ],
          dives: [dive({ siteId: 'none' })],
          near: fix,
        }),
      ).flatMap((g) => g.rows);
      const byId = (id: string) => rows.find((r) => r.id === id);
      expect(byId('blank')?.description).toBeNull();
      expect(byId('ridge')?.description).toBe('Ridge');
      expect(byId('ridge')?.point).toEqual(north(2));
      expect(byId('none')?.point).toBeNull();
    });
  });

  describe('centre near its site', () => {
    const site = { latitude: 43.0, longitude: 16.0 };
    const centers = [
      place({ id: 'dived', name: 'Dived Shop', latitude: 43.01, longitude: 16.0 }),
      place({ id: 'near2', name: 'B Shop', latitude: 43.04, longitude: 16.0 }),
      place({ id: 'near1', name: 'A Shop', latitude: 43.02, longitude: 16.0 }),
      place({ id: 'far', name: 'Far Shop', latitude: 43.5, longitude: 16.0 }),
      place({ id: 'mine', name: 'My Shop', latitude: 43.0, longitude: 16.0, createdBy: 'me' }),
      place({ id: 'phone', name: 'Phone Shop', latitude: 43.0, longitude: 16.0, dirty: true }),
      place({ id: 'nopos', name: 'No Pos Shop' }),
    ];
    const dives = [dive({ centerId: 'dived' })];

    it("'nearSite' lists every centre with a position within 10 km by distance and leaves out ones already in 'dived'", () => {
      const groups = pickerGroups(input({ kind: 'center', places: centers, dives, nearSite: site }));
      expect(groups.map((g) => g.key)).toEqual(['dived', 'nearSite']);
      expect(ids(groups[0])).toEqual(['dived']);
      expect(ids(groups[1])).toEqual(['mine', 'phone', 'near1', 'near2']);
      expect(groups[1]?.rows[2]?.distanceKm).toBeCloseTo(2.2, 1);
    });

    it("a centre the diver added but never dived with appears in 'nearSite' within 10 km", () => {
      const added = place({ id: 'added', name: 'Added Shop', latitude: 43.03, longitude: 16.0, createdBy: 'me' });
      const groups = pickerGroups(input({ kind: 'center', places: [added], nearSite: site, viewer: me }));
      expect(groups.map((g) => g.key)).toEqual(['nearSite']);
      expect(groups[0]?.rows[0]).toMatchObject({ id: 'added', provenance: 'yours', dived: null });
    });

    it('is not offered once something is typed, and never for a site picker', () => {
      const typed = pickerGroups(input({ kind: 'center', places: centers, nearSite: site, query: 'shop' }));
      expect(typed.map((g) => g.key)).toEqual(['other']);
      const forSite = pickerGroups(input({ kind: 'site', places: centers, nearSite: site }));
      expect(forSite).toEqual([]);
    });

    it('the centre picker with a positioned dive site keeps Dived with and Near [site], whatever the position', () => {
      const groups = pickerGroups(
        input({ kind: 'center', places: centers, dives, nearSite: site, near: { latitude: 43.0, longitude: 16.0 } }),
      );
      expect(groups.map((g) => g.key)).toEqual(['dived', 'nearSite']);
    });

    it('the centre picker with no positioned site leads with Near you as the site picker does', () => {
      const groups = pickerGroups(
        input({ kind: 'center', places: centers, dives, near: { latitude: 43.0, longitude: 16.0 } }),
      );
      // The dived centre is within range, so it stands once, under Near you.
      expect(groups.map((g) => g.key)).toEqual(['near']);
      expect(groups[0]?.rows.find((r) => r.id === 'dived')?.dived).not.toBeNull();
    });
  });

  describe('the selected place', () => {
    it('is marked wherever it appears', () => {
      const places = [place({ id: 's', name: 'Vis' })];
      const dives = [dive({ siteId: 's' })];
      const nothing = pickerGroups(input({ places, dives, selectedId: 's' }));
      expect(nothing[0]?.rows[0]?.selected).toBe(true);
      const typed = pickerGroups(input({ places: [place({ id: 's', name: 'Vis' })], selectedId: 's', query: 'vi' }));
      expect(typed[0]?.rows[0]?.selected).toBe(true);
      const other = pickerGroups(input({ places: [place({ id: 't', name: 'Vis' })], selectedId: 's', query: 'vi' }));
      expect(other[0]?.rows[0]?.selected).toBe(false);
    });

    // A value carried from a dive that names its place without pairing it (#161, found on the
    // simulator): the row its dive is counted under is the row the field holds, by the same rule.
    it('is marked by its name when it has no id, as its dives are counted', () => {
      const places = [place({ id: 's', name: 'Nautica Vis' }), place({ id: 't', name: 'Nautica' })];
      const dives = [dive({ siteId: null, siteName: 'nautica vis' })];
      const rows = pickerGroups(input({ places, dives, selectedName: 'Nautica Vis' }))[0]?.rows ?? [];
      expect(rows.map((r) => [r.id, r.selected])).toEqual([['s', true]]);
      const typed = pickerGroups(input({ places, query: 'nau', selectedName: 'NAUTICA VIS' }))[0]?.rows ?? [];
      expect(typed.find((r) => r.id === 's')?.selected).toBe(true);
      expect(typed.find((r) => r.id === 't')?.selected).toBe(false);
    });

    // An id decides on its own: a value paired to another row is not this one, however it is spelled.
    it('is decided by its id when it has one, not by its name', () => {
      const places = [place({ id: 's', name: 'Vis' })];
      const typed = pickerGroups(input({ places, query: 'vi', selectedId: 'elsewhere', selectedName: 'Vis' }));
      expect(typed[0]?.rows[0]?.selected).toBe(false);
    });

    it('is not added to a group it does not belong to', () => {
      const places = [place({ id: 'fresh', name: 'Fresh' })];
      expect(pickerGroups(input({ places, selectedId: 'fresh' }))).toEqual([]);
      expect(pickerGroups(input({ places, selectedId: 'fresh', query: 'zzz' }))).toEqual([]);
    });
  });

  it('omits empty groups', () => {
    const places = [place({ id: 'a', name: 'Alpha' })];
    expect(pickerGroups(input({ places, query: 'alp' })).map((g) => g.key)).toEqual(['other']);
    expect(pickerGroups(input({ places }))).toEqual([]);
  });
});

/**
 * **Research's marks in the picker** (#93, strip 5's pick A). A row carries one word —
 * *unconfirmed* or *diving prohibited* — and an unconfirmed place sorts after the places that match
 * as well, never above a place the diver dived; a prohibited one keeps its rank, since it is a real
 * site and a dive there may predate the ban. Region names find places too (strip 8), after every
 * name match.
 */
describe('marks, regions and ranking', () => {
  it('marks a row unconfirmed or prohibited, and a grave or a plain place not at all', () => {
    const places = [
      place({ id: 'u', name: 'Mew Stone', research: 'unclear' }),
      place({ id: 'p', name: 'Brixham Harbour Wall', notice: 'prohibited' }),
      place({ id: 'g', name: 'Memorial', notice: 'sensitive' }),
      place({ id: 'v', name: 'Berry Head', research: 'verified' }),
      place({ id: 'c', name: 'Cod Rock' }),
    ];
    const rows = pickerGroups(input({ places, query: 'brixham' }))[0]?.rows ?? [];
    expect(rows.map((r) => [r.id, r.mark])).toEqual([['p', 'prohibited']]);
    const all = pickerMapPlaces(input({ places: places.map((p) => ({ ...p, latitude: 50.4, longitude: -3.5 })) }));
    expect(Object.fromEntries(all.map((m) => [m.row.id, m.row.mark]))).toEqual({
      u: 'unclear',
      p: 'prohibited',
      g: null,
      v: null,
      c: null,
    });
  });

  // The board's own example: *brixham*, typed. Name-prefix matches first, the unconfirmed one last
  // among them; then the places whose names merely contain it; then a place found only by its
  // region's name.
  it('puts an unconfirmed prefix match after the confirmed ones and before the non-prefix matches', () => {
    const places = [
      place({ id: 'unclear-prefix', name: 'Brixham Breakwater', research: 'unclear' }),
      place({ id: 'prefix', name: 'Brixham Harbour Wall', notice: 'prohibited' }),
      place({ id: 'prefix-2', name: 'Brixham Ledge', research: 'verified' }),
      place({ id: 'contains', name: 'Old Brixham Pier' }),
      place({ id: 'unclear-contains', name: 'East Brixham', research: 'unclear' }),
      place({ id: 'also', name: 'Mew Stone', altNames: ['Brixham Mewstone'] }),
    ];
    const groups = pickerGroups(input({ places, query: 'brixham' }));
    expect(ids(groups[0])).toEqual(['prefix', 'prefix-2', 'unclear-prefix', 'also', 'contains', 'unclear-contains']);
  });

  it('finds a place by its region’s name, after every place found by a name', () => {
    // Folded, as `foldedRegionNames` hands them over: once per region, never per keystroke.
    const foldedRegionNames = new Map([['r-torbay', 'torbay and brixham']]);
    const places = [
      place({ id: 'region-only', name: 'Cod Rock', regionId: 'r-torbay' }),
      place({ id: 'region-unclear', name: 'Anchor Stone', regionId: 'r-torbay', research: 'unclear' }),
      place({ id: 'named', name: 'West Brixham Reef', regionId: 'r-torbay', research: 'unclear' }),
      place({ id: 'elsewhere', name: 'Vis', regionId: 'r-other' }),
    ];
    const groups = pickerGroups(input({ places, query: 'brixham', foldedRegionNames }));
    expect(ids(groups[0])).toEqual(['named', 'region-only', 'region-unclear']);
    // A row found by its region says nothing more about how it was found.
    expect(groups[0]?.rows.find((r) => r.id === 'region-only')?.alsoCalled).toBeNull();
    // Without the region list, the region finds nothing.
    expect(ids(pickerGroups(input({ places, query: 'torbay' }))[0])).toBeUndefined();
  });

  it('leaves Dived here as it was: an unconfirmed place the diver dived is never moved down', () => {
    const places = [
      place({ id: 'unclear-dived', name: 'Brixham Breakwater', research: 'unclear' }),
      place({ id: 'dived', name: 'Brixham Ledge' }),
      place({ id: 'other', name: 'Brixham Harbour Wall' }),
    ];
    const dives = [
      dive({ siteId: 'dived', date: '2026-03-01' }),
      dive({ siteId: 'unclear-dived', date: '2026-05-18' }),
    ];
    const typed = pickerGroups(input({ places, dives, query: 'brixham' }));
    expect(typed.map((g) => g.key)).toEqual(['dived', 'other']);
    expect(ids(typed[0])).toEqual(['unclear-dived', 'dived']);
    expect(typed[0]?.rows[0]?.mark).toBe('unclear');
    expect(ids(pickerGroups(input({ places, dives }))[0])).toEqual(['unclear-dived', 'dived']);
  });

  // The coordinator's ruling on review: typing a region lists the places the diver dived there
  // first, under *Dived here*, as any other dived match is — then the rest of the region.
  it('puts a dived place found only by its region under Dived here', () => {
    const foldedRegionNames = new Map([['r-red', 'red sea']]);
    const places = [
      place({ id: 'dived', name: 'Brothers', regionId: 'r-red' }),
      place({ id: 'other', name: 'Abu Dabab', regionId: 'r-red' }),
      place({ id: 'elsewhere', name: 'Kotelna', regionId: 'r-cz' }),
    ];
    const groups = pickerGroups(input({ places, dives: [dive({ siteId: 'dived' })], query: 'red sea', foldedRegionNames }));
    expect(groups.map((g) => g.key)).toEqual(['dived', 'other']);
    expect(ids(groups[0])).toEqual(['dived']);
    expect(groups[0]?.rows[0]?.alsoCalled).toBeNull();
    expect(ids(groups[1])).toEqual(['other']);
  });

  // Typing 'ba' for *Barracuda Point* must not list every dived place in *Bali* ahead of it.
  it('puts a dived place found only by its region after the dived name matches', () => {
    const foldedRegionNames = new Map([['r-bali', 'bali']]);
    const places = [
      place({ id: 'region', name: 'Tulamben', regionId: 'r-bali' }),
      place({ id: 'named', name: 'Barracuda Point', regionId: 'r-other' }),
    ];
    const dives = [dive({ siteId: 'region', date: '2026-06-01' }), dive({ siteId: 'named', date: '2026-01-01' })];
    const groups = pickerGroups(input({ places, dives, query: 'ba', foldedRegionNames }));
    expect(ids(groups[0])).toEqual(['named', 'region']);
  });

  describe('Near me', () => {
    // 0.01° of latitude is ~1.112 km.
    const fix = { latitude: 43.0, longitude: 16.0 };
    const north = (km: number) => ({ latitude: 43.0 + km / 111.195, longitude: 16.0 });

    it('puts an unconfirmed place after a confirmed one the row shows at the same distance', () => {
      const places = [
        place({ id: 'unclear', name: 'Unclear', research: 'unclear', ...north(1.01) }),
        place({ id: 'confirmed', name: 'Confirmed', ...north(1.04) }),
      ];
      const rows = pickerGroups(input({ places, near: fix }))[0]?.rows ?? [];
      expect(rows.map((r) => r.id)).toEqual(['confirmed', 'unclear']);
      expect(rows.map((r) => Math.round((r.distanceKm ?? 0) * 10))).toEqual([10, 10]);
    });

    it('bins by the figure the row shows: tens of metres under 1 km, tenths under 10, whole km from 10', () => {
      expect(shownBin(0.31)).toBeLessThan(shownBin(0.34));
      expect(shownBin(0.996)).toBeLessThan(shownBin(1.04));
      expect(shownBin(9.96)).toBeLessThan(shownBin(10.4));
      expect(shownBin(5.5)).toBeLessThan(shownBin(22));
      expect(shownBin(1.04)).toBe(shownBin(1.01));
      expect(shownBin(1.04)).not.toBe(shownBin(1.2));
      expect(shownBin(12.4)).toBe(shownBin(12.2));
    });

    it('lets distance win under 1 km: 310 m confirmed-or-not before 340 m', () => {
      const places = [
        place({ id: 'confirmed', name: 'Confirmed', ...north(0.34) }),
        place({ id: 'unclear', name: 'Unclear', research: 'unclear', ...north(0.31) }),
      ];
      expect(ids(pickerGroups(input({ places, near: fix }))[0])).toEqual(['unclear', 'confirmed']);
    });

    it('still ranks unconfirmed after confirmed at 12.2 vs 12.4 km, which both show 12 km', () => {
      const places = [
        place({ id: 'unclear', name: 'Unclear', research: 'unclear', ...north(12.2) }),
        place({ id: 'confirmed', name: 'Confirmed', ...north(12.4) }),
      ];
      expect(ids(pickerGroups(input({ places, near: fix, }))[0])).toEqual(['confirmed', 'unclear']);
    });

    it('lets distance win when the rows show different distances', () => {
      const places = [
        place({ id: 'confirmed', name: 'Confirmed', ...north(1.3) }),
        place({ id: 'unclear', name: 'Unclear', research: 'unclear', ...north(1.0) }),
      ];
      expect(ids(pickerGroups(input({ places, near: fix }))[0])).toEqual(['unclear', 'confirmed']);
    });

    it('keeps a prohibited place in its distance order', () => {
      const places = [
        place({ id: 'plain', name: 'Plain', ...north(1.04) }),
        place({ id: 'banned', name: 'Banned', notice: 'prohibited', ...north(1.01) }),
      ];
      expect(ids(pickerGroups(input({ places, near: fix }))[0])).toEqual(['banned', 'plain']);
    });
  });

  it('carries the mark onto the map’s rows', () => {
    const places = [place({ id: 'u', name: 'Mew Stone', research: 'unclear', latitude: 50.4, longitude: -3.5 })];
    expect(pickerMapPlaces(input({ places }))[0]?.row.mark).toBe('unclear');
  });
});

describe('provenanceOf', () => {
  it('signed in: your own and your pending rows are yours, the rest community', () => {
    expect(provenanceOf(place({ id: 'a', createdBy: 'me' }), me)).toBe('yours');
    expect(provenanceOf(place({ id: 'a', dirty: true, status: 'pending' }), me)).toBe('inReview');
    expect(provenanceOf(place({ id: 'a', createdBy: 'someone' }), me)).toBe('community');
  });

  it('guest: a pending row is on this phone only, the rest community', () => {
    expect(provenanceOf(place({ id: 'a', dirty: true }), guest)).toBe('phoneOnly');
    expect(provenanceOf(place({ id: 'a', createdBy: 'someone' }), guest)).toBe('community');
  });

  it('own places in review and private ones read their words, a legacy guest row reads phoneOnly', () => {
    expect(provenanceOf(place({ id: 'a', createdBy: 'me', status: 'pending' }), me)).toBe('inReview');
    expect(provenanceOf(place({ id: 'a', createdBy: 'me', status: 'private' }), me)).toBe('onlyYours');
    // Declined: private again, said the same on a list (the reason is on the page).
    expect(
      provenanceOf(place({ id: 'a', createdBy: 'me', status: 'private', rejectedAt: '2026-12-01T00:00:00Z' }), me),
    ).toBe('onlyYours');
    // A guest's place on this build is private; one made on an older build is still `active` and dirty.
    expect(provenanceOf(place({ id: 'a', dirty: true, status: 'private' }), guest)).toBe('onlyYours');
    expect(provenanceOf(place({ id: 'a', dirty: true, status: 'active' }), guest)).toBe('phoneOnly');
    // Someone else's row is community whatever its status says.
    expect(provenanceOf(place({ id: 'a', createdBy: 'someone', status: 'pending' }), me)).toBe('community');
  });

  it('a signed-in viewer with no user id never matches a null creator', () => {
    expect(provenanceOf(place({ id: 'a', createdBy: null }), { signedIn: true, userId: null })).toBe('community');
  });
});

/**
 * **The picker's map (#30): every positioned place, in the list's own rows.** The list shows the
 * diver's history until something is typed; the map shows every place it can draw, so a diver can
 * find one by where it is. Each carries the row the list would have given it, so a mark's card and
 * a list row can never describe one place two ways.
 */
describe('pickerMapPlaces', () => {
  const at = (latitude: number, longitude: number) => ({ latitude, longitude });

  it('maps every positioned place, dived ones as dived with their history', () => {
    const places = [
      place({ id: 'quiet', name: 'Quiet', ...at(43.1, 16.2) }),
      place({ id: 'dived', name: 'Dived', ...at(43.0, 16.1) }),
      place({ id: 'nowhere', name: 'Nowhere' }),
    ];
    const dives = [dive({ siteId: 'dived', date: '2026-05-18' }), dive({ siteId: 'dived', date: '2026-05-19' })];
    const mapped = pickerMapPlaces(input({ places, dives }));
    expect(mapped.map((m) => [m.row.id, m.group])).toEqual([
      ['dived', 'dived'],
      ['quiet', 'other'],
    ]);
    expect(mapped[0]?.row.dived?.dives).toBe(2);
    expect(mapped[0]?.point).toEqual(at(43.0, 16.1));
  });

  it('narrows to what the search finds, by any name a place goes by', () => {
    const places = [
      place({ id: 'k', name: 'Kamena vrata', altNames: ['Stone Gate'], ...at(43.0, 16.0) }),
      place({ id: 'v', name: 'Vis', ...at(43.1, 16.1) }),
    ];
    const mapped = pickerMapPlaces(input({ places, query: 'stone' }));
    expect(mapped.map((m) => m.row.id)).toEqual(['k']);
    expect(mapped[0]?.row.alsoCalled).toBe('Stone Gate');
  });

  it('ignores the position: dived places are dived, the rest other', () => {
    const places = [place({ id: 'far', name: 'Far', ...at(44.08, 16.0) }), place({ id: 'dived', name: 'Dived', ...at(43.0, 16.1) })];
    const mapped = pickerMapPlaces(input({ places, dives: [dive({ siteId: 'dived' })], near: at(43.0, 16.0) }));
    expect(mapped.map((m) => [m.row.id, m.group])).toEqual([
      ['dived', 'dived'],
      ['far', 'other'],
    ]);
    expect(mapped.every((m) => m.row.distanceKm === null)).toBe(true);
  });

  it('never maps a place whose coordinates are not a usable point', () => {
    const places = [
      place({ id: 'nan', ...at(Number.NaN, 16.0) }),
      place({ id: 'east', ...at(43.0, 200) }),
      place({ id: 'half', latitude: 0, longitude: null }),
    ];
    expect(pickerMapPlaces(input({ places }))).toEqual([]);
  });

  it('marks the place the field already holds', () => {
    const places = [place({ id: 'held', ...at(43.0, 16.0) }), place({ id: 'other', ...at(43.1, 16.1) })];
    const mapped = pickerMapPlaces(input({ places, selectedId: 'held' }));
    expect(mapped.find((m) => m.row.id === 'held')?.row.selected).toBe(true);
    expect(mapped.find((m) => m.row.id === 'other')?.row.selected).toBe(false);
  });
});
