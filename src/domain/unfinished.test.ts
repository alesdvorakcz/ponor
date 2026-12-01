import { dive } from './diveFixture';
import type { Tank } from './types';
import {
  BASICS,
  USUAL_EXTRAS,
  missingBasics,
  missingBasicsById,
  usualExtras,
  type UnfinishedDive,
} from './unfinished';

const TODAY = '2026-12-01';

const tank = (over: Partial<Tank> = {}): Tank => ({
  role: 'back', material: null, configuration: null, sizeL: null, workingBar: null,
  o2Pct: null, hePct: null, startBar: null, endBar: null, sizeBasis: null, ...over,
});

/** A dive that has every basic. */
const full = (date: string, over: Partial<UnfinishedDive> = {}): UnfinishedDive =>
  dive({
    date, siteName: 'Kotelna', maxDepthM: 20, durationMin: 40,
    tanks: [tank({ startBar: 200, endBar: 60 })], ...over,
  });

/** `n` consecutive days from 2026-11-01. */
const novDates = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);

describe('missingBasics', () => {
  it('site and max depth are asked with no history', () => {
    const d = dive({ date: '2026-11-30' });
    expect(missingBasics(d, [d], TODAY)).toEqual([...BASICS]);
    expect(BASICS).toEqual(['site', 'maxDepth', 'duration', 'startPressure', 'endPressure']);
  });

  it('a site name without an id is a site', () => {
    const named = dive({ date: '2026-11-30', siteName: 'Kotelna', siteId: null });
    expect(missingBasics(named, [named], TODAY)).not.toContain('site');
    const blank = dive({ date: '2026-11-30', siteName: '  ', siteId: null });
    expect(missingBasics(blank, [blank], TODAY)).toContain('site');
  });

  it('a site id alone is a site', () => {
    const d = dive({ date: '2026-11-30', siteId: 'site-1', siteName: null });
    expect(missingBasics(d, [d], TODAY)).not.toContain('site');
  });

  it('site and max depth ignore habit', () => {
    const earlier = novDates(10).map((date) => dive({ date }));
    const trip = Array.from({ length: 7 }, (_, i) => dive({ date: `2026-11-${20 + i}` }));
    const all = [...earlier, ...trip];
    for (const d of trip) {
      const m = missingBasics(d, all, TODAY);
      expect(m).toContain('site');
      expect(m).toContain('maxDepth');
    }
  });

  describe('duration and pressures follow habit', () => {
    const reference = (withEnd: number): UnfinishedDive[] =>
      novDates(10).map((date, i) =>
        full(date, { tanks: [tank({ startBar: 200, endBar: i < withEnd ? 50 : null })] }),
      );

    it('asks end pressure when filled on 5 of 10', () => {
      const d = dive({ date: '2026-11-30' });
      expect(missingBasics(d, [...reference(5), d], TODAY)).toContain('endPressure');
    });

    it('does not ask end pressure when filled on 4 of 10', () => {
      const d = dive({ date: '2026-11-30' });
      expect(missingBasics(d, [...reference(4), d], TODAY)).not.toContain('endPressure');
    });

    it('never asks pressures of a diver who never records them', () => {
      const past = novDates(10).map((date) => full(date, { tanks: [] }));
      const d = dive({ date: '2026-11-30' });
      expect(missingBasics(d, [...past, d], TODAY)).toEqual(['site', 'maxDepth', 'duration']);
    });
  });

  it('usual at exactly half with fewer dives', () => {
    const d = dive({ date: '2026-11-30' });
    const three = (filled: number) =>
      novDates(3).map((date, i) => full(date, { durationMin: i < filled ? 30 : null }));
    expect(missingBasics(d, [...three(2), d], TODAY)).toContain('duration');
    expect(missingBasics(d, [...three(1), d], TODAY)).not.toContain('duration');
  });

  it('the dive is not in its own reference set', () => {
    // Without the judged dive: 1 of 2 have a duration (usual). Were it counted: 1 of 3 (not).
    const judged = dive({ date: '2026-11-11' });
    const others = [full('2026-11-09'), dive({ date: '2026-11-10' })];
    expect(missingBasics(judged, [...others, judged], TODAY)).toContain('duration');
  });

  it('future-dated dives are not in the reference set', () => {
    // Ten past dives, 5 with a duration (usual). An empty dive dated ahead would push the
    // newest ten to 4 of 10 and switch the question off.
    const past = novDates(10).map((date, i) => full(date, { durationMin: i < 5 ? 30 : null }));
    const future = dive({ date: '2026-12-05' });
    const judged = dive({ date: '2026-11-30' });
    expect(missingBasics(judged, [...past, future, judged], TODAY)).toContain('duration');
  });

  it('only the 10 most recent are the reference set', () => {
    // 10 newest have no duration, an older 10 all do: 0 of 10, so not asked.
    const newest = novDates(10).map((date) => full(date, { durationMin: null }));
    const older = Array.from({ length: 10 }, (_, i) =>
      full(`2026-10-${String(i + 1).padStart(2, '0')}`),
    );
    const judged = dive({ date: '2026-11-30' });
    expect(missingBasics(judged, [...older, ...newest, judged], TODAY)).not.toContain('duration');
  });

  describe('back gas', () => {
    const usualHistory = (tanks: Tank[]) => novDates(10).map((date) => full(date, { tanks }));
    const usual = [tank({ startBar: 200, endBar: 50 })];

    it('only a stage tank means both pressures are missing', () => {
      const d = dive({ date: '2026-11-30', tanks: [tank({ role: 'stage', startBar: 200, endBar: 100 })] });
      expect(missingBasics(d, [...usualHistory(usual), d], TODAY)).toEqual(
        expect.arrayContaining(['startPressure', 'endPressure']),
      );
    });

    it('sidemount is missing when any side lacks it', () => {
      const d = dive({
        date: '2026-11-30',
        tanks: [
          tank({ role: 'left', startBar: 200, endBar: 60 }),
          tank({ role: 'right', startBar: null, endBar: null }),
        ],
      });
      expect(missingBasics(d, [...usualHistory(usual), d], TODAY)).toEqual(
        expect.arrayContaining(['startPressure', 'endPressure']),
      );
    });

    it('sidemount with both sides filled is finished', () => {
      const d = full('2026-11-30', {
        tanks: [
          tank({ role: 'left', startBar: 200, endBar: 60 }),
          tank({ role: 'right', startBar: 190, endBar: 70 }),
        ],
      });
      expect(missingBasics(d, [d], TODAY)).toEqual([]);
    });

    it('for habit a sidemount dive with one side filled counts as not filled', () => {
      const oneSide = [
        tank({ role: 'left', startBar: 200, endBar: 60 }),
        tank({ role: 'right', startBar: null, endBar: null }),
      ];
      const judged = dive({ date: '2026-11-30' });
      const m = missingBasics(judged, [...usualHistory(oneSide), judged], TODAY);
      expect(m).not.toContain('startPressure');
      expect(m).not.toContain('endPressure');
    });
  });

  it('the window', () => {
    const at = (date: string) => dive({ date });
    const inside = at('2026-11-01');
    expect(missingBasics(inside, [inside], TODAY)).toEqual([...BASICS]);
    const outside = at('2026-10-31');
    expect(missingBasics(outside, [outside], TODAY)).toEqual([]);
    const ahead = at('2027-01-10');
    expect(missingBasics(ahead, [ahead], TODAY)).toEqual([...BASICS]);
  });

  it('garbage answers never throw', () => {
    const empty = dive({ date: '2026-11-30', tanks: [] });
    expect(() => missingBasics(empty, [empty], TODAY)).not.toThrow();
    const junk = dive({ date: '2026-11-30', tanks: [null, 3, 'x'] as unknown as Tank[] });
    expect(() => missingBasics(junk, [junk], TODAY)).not.toThrow();
    const badDate = dive({ date: 'nonsense' });
    expect(missingBasics(badDate, [badDate], TODAY)).toEqual([]);
    expect(() => missingBasics(empty, [empty], 'nonsense')).not.toThrow();
  });
});

describe('usualExtras', () => {
  it('follows USUAL_EXTRAS order and never returns a filled field', () => {
    expect(USUAL_EXTRAS).toEqual([
      'avgDepthM', 'timeIn', 'weather', 'waterTempC', 'airTempC', 'visibility', 'visibilityM',
      'waves', 'current', 'surge', 'weightsFeel', 'title', 'notes', 'rating',
    ]);
    const history = novDates(4).map((date) =>
      full(date, { rating: 4, title: 'A', timeIn: '09:00', waterTempC: 18, notes: 'n' }),
    );
    const d = dive({ date: '2026-11-30', rating: 5, waterTempC: null, title: '   ' });
    expect(usualExtras(d, [...history, d], TODAY)).toEqual(['timeIn', 'waterTempC', 'title', 'notes']);
  });

  it('ignores the window', () => {
    // A dive far older than the 30 days is still asked the extras its diver usually adds.
    const history = novDates(4).map((date) => full(date, { rating: 4, notes: 'n' }));
    const old = dive({ date: '2025-01-01' });
    expect(usualExtras(old, [...history, old], TODAY)).toEqual(['notes', 'rating']);
  });

  it('asks nothing with no history, unlike the basics (ruling R6)', () => {
    // "You usually add" is untrue of a diver with no other dive, so an empty reference set makes
    // no extra usual; the basics keep the spec's rule and all count.
    const first = dive({ date: '2026-11-30' });
    expect(usualExtras(first, [first], TODAY)).toEqual([]);
    expect(missingBasics(first, [first], TODAY)).toEqual([...BASICS]);
    // Only dives dated ahead beside it is no history either: they stay out of the reference set.
    const ahead = full('2026-12-05', { rating: 4, notes: 'n' });
    expect(usualExtras(first, [first, ahead], TODAY)).toEqual([]);
  });
});

describe('missingBasicsById', () => {
  it('returns only unfinished ids, equal to missingBasics per dive', () => {
    const done = full('2026-11-28');
    const open = dive({ date: '2026-11-29' });
    const old = dive({ date: '2026-01-01' });
    const all = [done, open, old];
    const map = missingBasicsById(all, TODAY);
    expect([...map.keys()]).toEqual([open.id]);
    for (const d of all) {
      expect(map.get(d.id) ?? []).toEqual(missingBasics(d, all, TODAY));
    }
  });
});
