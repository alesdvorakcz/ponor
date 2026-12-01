import { addProfileHref, editDiveHref, fillDiveHref } from './editDiveLink';

/**
 * The links to the edit form and the fill-in page.
 *
 * This module exists because the two ends live in files a test cannot otherwise reach
 * across: screens push these hrefs, and `src/app/dive/[id]/edit.tsx` reads the id back — and
 * nothing under `src/app/` carries tests, by this repo's own convention.
 */

describe('opening the edit form', () => {
  it('names the route template and the dive, not a hand-built path', () => {
    // expo-router's typed routes check the template plus params against the routes that
    // actually exist on disk — and additionally require `id`. An interpolated
    // `/dive/<id>/edit` string is resolved at runtime and checked against nothing.
    expect(editDiveHref('d1')).toEqual({ pathname: '/dive/[id]/edit', params: { id: 'd1' } });
  });
});

describe('opening the fill-in page', () => {
  it('names the route template and the dive, like the edit link', () => {
    expect(fillDiveHref('d1')).toEqual({ pathname: '/dive/[id]/fill', params: { id: 'd1' } });
  });
});

describe('opening the Add profile page', () => {
  it('names the route template, the dive and the token of the read file', () => {
    expect(addProfileHref('d1', 't1')).toEqual({ pathname: '/dive/[id]/profile', params: { id: 'd1', token: 't1' } });
  });
});
