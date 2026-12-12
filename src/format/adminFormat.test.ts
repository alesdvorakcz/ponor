import { setActiveLanguage } from '../i18n';
import { ageOf, ageText, agoText, distanceText, compareRows, fieldRows, placeName, shortDate } from './adminFormat';

afterEach(() => setActiveLanguage('en'));

const NOW = Date.parse('2026-12-11T12:00:00Z');
const before = (ms: number) => new Date(NOW - ms).toISOString();

describe('ageOf', () => {
  it('counts whole minutes, hours and days, never under a minute', () => {
    expect(ageOf(before(5_000), NOW)).toEqual({ unit: 'minutes', count: 1 });
    expect(ageOf(before(59 * 60_000), NOW)).toEqual({ unit: 'minutes', count: 59 });
    expect(ageOf(before(20 * 3_600_000), NOW)).toEqual({ unit: 'hours', count: 20 });
    expect(ageOf(before(23 * 3_600_000), NOW)).toEqual({ unit: 'hours', count: 23 });
    expect(ageOf(before(47 * 3_600_000), NOW)).toEqual({ unit: 'days', count: 1 });
    expect(ageOf(before(72 * 3_600_000), NOW)).toEqual({ unit: 'days', count: 3 });
  });
  it('is null for no time and a time that cannot be read, and a future one is a minute', () => {
    expect(ageOf(null, NOW)).toBeNull();
    expect(ageOf('yesterday', NOW)).toBeNull();
    expect(ageOf(before(-3_600_000), NOW)).toEqual({ unit: 'minutes', count: 1 });
  });
});

describe('the words', () => {
  it('says an age and an ago in both languages, with Czech’s forms', () => {
    expect(ageText(before(24 * 3_600_000 * 2.5), NOW)).toBe('2 days');
    expect(agoText(before(24 * 3_600_000 * 5.5), NOW)).toBe('5 days ago');
    setActiveLanguage('cs');
    expect(ageText(before(24 * 3_600_000 * 2.5), NOW)).toBe('2 dny');
    expect(ageText(before(24 * 3_600_000 * 5.5), NOW)).toBe('5 dnů');
    expect(ageText(before(24 * 3_600_000 * 1.5), NOW)).toBe('1 den');
    expect(agoText(before(24 * 3_600_000 * 1.5), NOW)).toBe('před 1 dnem');
    expect(agoText(before(24 * 3_600_000 * 5.5), NOW)).toBe('před 5 dny');
    expect(agoText(null, NOW)).toBeNull();
  });
  it('says a day without the year, and nothing for a time it cannot read', () => {
    expect(shortDate('2026-12-02T12:00:00Z')).toMatch(/2/u);
    expect(shortDate('2026-12-02T12:00:00Z')).not.toMatch(/2026/u);
    expect(shortDate(null)).toBe('');
    expect(shortDate('nope')).toBe('');
  });
  it('says a distance in metres or kilometres', () => {
    expect(distanceText(120)).toBe('120 m');
    expect(distanceText(1400)).toBe('1.4 km');
    expect(distanceText(Number.NaN)).toBe('10 m');
  });
});

describe('fieldRows', () => {
  it('lists a site’s fields in the board’s order, with the words the app uses', () => {
    const rows = fieldRows('site', {
      description: 'Text',
      country: 'HR',
      entry: ['boat', 'shore'],
      max_depth_m: 32,
      latitude: 43.0571,
      longitude: 16.2318,
      alt_names: ['A', ' ', 'B'],
    });
    expect(rows.map((row) => row.field)).toEqual(['country', 'entry', 'max_depth_m', 'position', 'alt_names', 'description']);
    expect(rows[1]?.text).toBe('Boat · Shore');
    expect(rows[2]).toEqual(expect.objectContaining({ depth: 32, text: null }));
    expect(rows[3]?.text).toBe('43.05710, 16.23180');
    expect(rows[4]?.text).toBe('A · B');
  });
  it('leaves out what is missing, odd or not a field, and never throws', () => {
    expect(fieldRows('site', {})).toEqual([]);
    expect(
      fieldRows('center', { name: 'N', entry: ['boat'], services: 7, phone: 12, address: '  ', latitude: 1, unknown: 'x', description: null }),
    ).toEqual([]);
    expect(fieldRows('site', { max_depth_m: -4, latitude: 1, longitude: 'x', wreck_sunk_year: 'old' })).toEqual([]);
  });
  it('lists a centre’s fields', () => {
    const rows = fieldRows('center', { phone: '+000 0', services: ['rental'], website: 'https://example.com' });
    expect(rows.map((row) => row.field)).toEqual(['phone', 'website', 'services']);
  });
  it('labels in the language', () => {
    setActiveLanguage('cs');
    expect(fieldRows('site', { country: 'HR' })[0]?.label).toBe('Země');
  });
});

describe('placeName', () => {
  it('is the trimmed name or null', () => {
    expect(placeName({ name: ' Rt ' })).toBe('Rt');
    expect(placeName({ name: '  ' })).toBeNull();
    expect(placeName({ name: 4 })).toBeNull();
  });
});

describe('compareRows', () => {
  it('shows the raw value of a known field it cannot word, not a dash', () => {
    const rows = compareRows(
      'site',
      { max_depth_m: -3, wreck_sunk_year: 'long ago', latitude: 43.1 },
      { max_depth_m: 'deep' },
      {},
    );
    const byField = Object.fromEntries(rows.map((row) => [row.field, row]));
    expect(byField.max_depth_m?.suggested.text).toBe('-3');
    expect(byField.max_depth_m?.now.text).toBe('deep');
    expect(byField.wreck_sunk_year?.suggested.text).toBe('long ago');
    expect(byField.position?.suggested.text).toBe('43.1, —');
  });
});
