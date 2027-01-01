import { formatDepth, formatDiveDate, formatDuration } from '@app/format/display';
import { depthBand } from '@app/theme/depth';
import { describe, expect, it } from 'vitest';

import { sitePath } from '../address';
import { type DiveOfDiver, diverOf } from './diver';
import { bandOf, dateWords, depthWords, timesWords } from './diveWords';

const SITE = '18100000-0000-4000-8000-0000000000a1';
const OTHER = '18100000-0000-4000-8000-0000000000a2';
const placeOf = (id: string, name: string) => ({ path: sitePath({ end: id.slice(-12), name }), name });
const kelpstone = placeOf(SITE, 'SS Kelpstone');

let made = 0;
const dive = (columns: Partial<DiveOfDiver> = {}): DiveOfDiver => {
  made += 1;
  const at = String(made).padStart(12, '0');
  return { id: `19200000-0000-4000-8000-${at}`, date: '2026-05-12', timeIn: null, manualOrder: null, createdAt: `2026-05-12T10:00:${at.slice(-2)}.000Z`, siteId: SITE, siteName: 'SS Kelpstone', maxDepthM: null, durationMin: null, ...columns };
};
const diver = (dives: DiveOfDiver[], more: { divesBefore?: unknown; merges?: Parameters<typeof diverOf>[0]['merges'] } = {}) =>
  diverOf({ user: 'u', dives, divesBefore: more.divesBefore ?? null, merges: more.merges ?? [] });

describe('a diver’s dives at a site (#181)', () => {
  it('are newest first, each with its number in the whole logbook, its time and its depth', () => {
    const [first, second, third] = [
      dive({ date: '2025-09-02', timeIn: '07:05', durationMin: 45, maxDepthM: 18.9 }),
      dive({ date: '2025-09-03', siteId: OTHER }),
      dive({ date: '2026-05-12', timeIn: '09:40', durationMin: 42, maxDepthM: 29.6 }),
    ];
    const its = diver([third, first, second], { divesBefore: 11 });
    expect(its.divesAt(kelpstone)).toEqual([
      { id: third.id, path: `/app/dive/${third.id}`, date: '12 May 2026', about: '#14 · 09:40 · 42 min', depth: '29.6 m', band: 4 },
      { id: first.id, path: `/app/dive/${first.id}`, date: '2 Sep 2025', about: '#12 · 07:05 · 45 min', depth: '18.9 m', band: 3 },
    ]);
    expect(its.at(kelpstone)).toBe(2);
    expect(its.last(kelpstone)).toBe('12 May 2026');
  });

  it('say only what was written down', () => {
    const only = dive({ date: '2026-05-12' });
    expect(diver([only]).divesAt(kelpstone)).toEqual([{ id: only.id, path: `/app/dive/${only.id}`, date: '12 May 2026', about: '#1', depth: null, band: null }]);
  });

  it('are those with its id, and those that only name it, however it is spelled', () => {
    const its = diver([dive(), dive({ siteId: null, siteName: ' ss kélpstone ' }), dive({ siteId: OTHER, siteName: 'SS Kelpstone' }), dive({ siteId: null, siteName: null })]);
    expect(its.at(kelpstone)).toBe(2);
    expect(its.at(placeOf(OTHER, 'Another'))).toBe(1);
    expect(its.at(placeOf('18100000-0000-4000-8000-0000000000a9', 'Nowhere'))).toBe(0);
  });

  it('are counted at the site theirs was merged into, over two merges too', () => {
    const [old, older] = ['18100000-0000-4000-8000-0000000000d1', '18100000-0000-4000-8000-0000000000d2'];
    const merges = [{ id: old, status: 'merged' as const, mergedInto: SITE }, { id: older, status: 'merged' as const, mergedInto: old }];
    expect(diver([dive(), dive({ siteId: old }), dive({ siteId: older, siteName: 'The old name' })], { merges }).at(kelpstone)).toBe(3);
  });

  it('are at no dive centre, region or country that happens to be called so', () => {
    const its = diver([dive({ siteId: null, siteName: 'Dahab' })]);
    for (const path of ['/centre/dahab-0000000000c1', '/region/dahab', '/country/dahab', '/search?q=dahab']) expect(its.at({ path, name: 'Dahab' })).toBe(0);
  });
});

/** The app's formatters bring its every word, so the browser is not given them. */
describe('what the website writes of a dive itself is what the app would', () => {
  it.each(['2026-01-31', '2026-02-01', '2026-03-09', '2026-04-10', '2026-05-12', '2026-06-30', '2026-07-04', '2026-08-16', '2026-09-02', '2026-10-28', '2026-11-11', '1999-12-31', 'sometime', '2026-02-30'])('the date %s', (date) => {
    expect(dateWords(date)).toBe(formatDiveDate(date));
  });

  it('every depth, and its colour', () => {
    for (let metres = 0; metres <= 62; metres += 0.05) {
      expect(depthWords(metres)).toBe(formatDepth(metres, 'metric'));
      expect(bandOf(metres)).toBe(depthBand(metres));
    }
    for (const unusable of [null, -1, NaN, Infinity]) {
      expect(depthWords(unusable)).toBe(formatDepth(unusable, 'metric'));
      expect(bandOf(unusable)).toBeNull();
    }
  });

  it('how long it took', () => {
    for (const minutes of [0, 1, 41.6, 42, 120]) expect(timesWords(null, minutes)).toBe(formatDuration(minutes));
    expect(timesWords('9:05', null)).toBe('09:05');
    expect(timesWords('not a time', null)).toBe('');
  });
});
