import { describe, expect, it } from 'vitest';

import { CatalogueUnavailable } from './catalogue';
import { readCentreAnswer } from './centreAnswer';
import { centrePageView } from './centrePage';
import { text } from './text';

const ID = '18100000-0000-4000-8000-0000000000a1';
const bare = {
  id: ID, name: 'Kelp Divers', country: null, latitude: 28.49853, longitude: 34.51786, website: null, address: null, phone: null, email: null,
  opening_hours: null, services: [], agencies: [], description: null, source: 'osm', updated_at: '2026-12-20T10:00:00.000Z',
};
const site = (end: string, name: string, more: object = {}) => ({
  end, name, site_types: ['reef'], min_depth_m: 5, max_depth_m: 20, research: 'verified', notice: null, latitude: 28.5, longitude: 34.52, distance_km: 0.28, ...more,
});
const answer = (centre: object, more: object = {}) => ({ state: 'active', centre: { ...bare, ...centre }, goes: [], near: [], ...more });
const view = (centre: object, more: object = {}) => {
  const read = readCentreAnswer(answer(centre, more));
  if (read.kind !== 'centre') throw new Error(read.kind);
  return centrePageView(read);
};
const facts = (centre: object) => Object.fromEntries(view(centre).facts.map(({ label, value, href }) => [label, href === undefined ? value : [value, href]]));

describe('what the server says of a dive centre (#181)', () => {
  it('is a centre, another one it was merged into, gone, or nobody’s', () => {
    expect(readCentreAnswer(null)).toEqual({ kind: 'none' });
    expect(readCentreAnswer({ state: 'gone' })).toEqual({ kind: 'gone' });
    expect(readCentreAnswer({ state: 'merged', end: '0000000000a1', name: 'Kelp Divers' })).toEqual({ kind: 'merged', end: '0000000000a1', name: 'Kelp Divers' });
  });

  it('is never *nobody has it* when it cannot be read', () => {
    for (const odd of [{ state: 'resting' }, 7, [], { state: 'active', centre: null }]) expect(() => readCentreAnswer(odd)).toThrow(CatalogueUnavailable);
  });

  it('stands without the sites it goes to, as the server said it before it knew of them', () => {
    const { goes: _goes, ...before } = answer({});
    expect(readCentreAnswer(before)).toMatchObject({ kind: 'centre', goes: [], near: [] });
  });
});

describe('a dive centre’s page (#181, board b181 strip 10 A)', () => {
  it('says what the centre offers and every way to reach it', () => {
    const full = {
      country: 'EG', website: 'https://www.kelp.example/en/', address: '1 Made Up Street, Dahab', phone: '+20 122 000 0000', email: 'dive@kelp.example',
      opening_hours: 'Mo-Su 08:00-17:00', services: ['courses', 'rental', 'nitrox'], agencies: ['padi', 'sdi_tdi', 'other'],
    };
    expect(facts(full)).toEqual({
      Services: 'Courses, rental, nitrox', Agencies: 'PADI, SDI/TDI, other', Address: '1 Made Up Street, Dahab', 'Opening hours': 'Mo-Su 08:00-17:00',
      Phone: ['+20 122 000 0000', 'tel:+201220000000'], Email: ['dive@kelp.example', 'mailto:dive@kelp.example'],
      Website: ['kelp.example', 'https://www.kelp.example/en/'], Position: '28.4985, 34.5179',
    });
    const its = view(full);
    expect(its.lines).toEqual(['Dive centre · PADI, SDI/TDI', '1 Made Up Street, Dahab']);
    expect(its.crumbs).toEqual([{ text: 'Dive centres', path: null }, { text: 'Egypt', path: '/country/egypt/centres' }]);
    expect(its.address).toBe('https://ponor.app/centre/kelp-divers-0000000000a1');
    expect(its.title).toBe('Kelp Divers, Egypt: dive centre');
    expect(its.onlyPlace).toBe(false);
  });

  it('leads to its website first, then to its phone, then to its mail, and nowhere when there is none', () => {
    const [website, phone, email] = [{ website: 'https://kelp.example' }, { phone: '+20 122' }, { email: 'dive@kelp.example' }];
    expect(view({ ...website, ...phone, ...email }).action).toEqual({ text: 'Open its website', href: 'https://kelp.example/' });
    expect(view({ ...phone, ...email }).action).toEqual({ text: 'Call +20 122', href: 'tel:+20122' });
    expect(view(email).action).toEqual({ text: 'Write an email', href: 'mailto:dive@kelp.example' });
    expect(view({}).action).toBeNull();
  });

  it('makes no link of what is no address, and still shows it', () => {
    const odd = { website: 'javascript:alert(1)', phone: 'ask at the bar', email: 'dive@' };
    expect(facts(odd)).toMatchObject({ Website: 'javascript:alert(1)', Phone: 'ask at the bar', Email: 'dive@' });
    expect(view(odd).action).toBeNull();
    expect(JSON.stringify(view(odd).structured)).not.toContain('javascript');
  });

  it('opens the address it shows, however it was written, and calls no two numbers at once', () => {
    expect(view({ website: 'https:kelp.example/x' }).action?.href).toBe('https://kelp.example/x');
    expect(facts({ website: 'https:kelp.example/x', phone: '+20 122 749 8129 / 065 354 6700' })).toMatchObject({ Website: ['kelp.example', 'https://kelp.example/x'], Phone: '+20 122 749 8129 / 065 354 6700' });
  });

  it('recommends the centre’s website to no search engine, not in the words for one either', () => {
    expect(JSON.stringify(view({ website: 'https://kelp.example' }).structured)).not.toContain('kelp.example');
  });

  it('does not say that only its place is known beside where it goes', () => {
    const its = view({}, { goes: [site('0000000000b1', 'Lighthouse')] });
    expect([its.onlyPlace, its.facts, its.lines]).toEqual([false, [], ['Dive centre']]);
  });

  it('has the sites it goes to, and then none that are only near', () => {
    const its = view({}, { goes: [site('0000000000b1', 'Lighthouse'), site('0000000000b2', 'Eel Garden', { distance_km: null })], near: [site('0000000000b3', 'Canyon')] });
    expect(its.goes).toMatchObject({ note: text.centre.goesNote(2), places: [{ name: 'Lighthouse', depth: '5–20 m', end: '280 m', path: '/site/lighthouse-0000000000b1' }, { name: 'Eel Garden', end: null }] });
    expect(its.near).toEqual([]);
    expect(its.map?.marks.features.map(({ properties }) => [properties.kind, properties.name])).toEqual([['centre', 'Kelp Divers'], ['confirmed', 'Lighthouse'], ['confirmed', 'Eel Garden']]);
    expect(its.summary).toBe('Dive centre at 28.4985, 34.5179. It goes to Lighthouse and Eel Garden.');
  });

  it('names three of many in the words for a search', () => {
    const goes = ['A', 'B', 'C', 'D', 'E'].map((name, at) => site(`0000000000c${at}`, name));
    expect(view({ country: 'EG' }, { goes }).summary).toBe('Dive centre in Egypt, at 28.4985, 34.5179. It goes to A, B, C and 2 more dive sites.');
  });

  it('has the ones near it when nobody knows where it goes', () => {
    const its = view({}, { near: [site('0000000000b3', 'Canyon')] });
    expect(its.goes).toBeNull();
    expect(its.near.map(({ name }) => name)).toEqual(['Canyon']);
  });

  it('says that only its place is known, and has no section for it', () => {
    const its = view({ country: 'EG' });
    expect([its.onlyPlace, its.facts, its.lines]).toEqual([true, [], ['Dive centre', '28.4985, 34.5179']]);
    expect(its.inApp).toBe(`/app/center/${ID}`);
  });

  it('stands without a name and without a position', () => {
    const its = view({ name: null, latitude: null, website: 'https://kelp.example' });
    expect([its.name, its.map, its.position]).toEqual(['Unnamed centre', null, null]);
    expect(view({ name: null }).map?.marks.features[0]?.properties.name).toBe('Unnamed centre');
    expect(its.address).toBe('https://ponor.app/centre/0000000000a1');
  });

  it('tells its description in its own lines, and cut to a search’s length', () => {
    const its = view({ description: `First line.\nSecond ${'word '.repeat(60)}` });
    expect(its.description).toMatch(/^First line\.\nSecond/);
    expect(its.summary.length).toBeLessThanOrEqual(156);
  });
});
