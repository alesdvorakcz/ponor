import { adminParams, parseAdminParams, type AdminItemRef } from './adminRoute';

const A = '0192f3c0-1111-7000-8000-000000000001';
const B = '0192f3c0-2222-7000-8000-000000000002';

const ITEMS: [AdminItemRef, string][] = [
  [{ kind: 'place', placeKind: 'site', id: A }, `place:site:${A}`],
  [{ kind: 'suggestion', placeKind: 'center', id: A }, `suggestion:center:${A}`],
  [{ kind: 'report', placeKind: 'site', id: A }, `report:site:${A}`],
  [{ kind: 'review', placeKind: 'center', id: A }, `review:center:${A}`],
  [{ kind: 'note', siteId: A, id: B }, `note:${A}:${B}`],
  [{ kind: 'diver', id: A }, `diver:${A}`],
  [{ kind: 'place-page', placeKind: 'site', id: A }, `page:site:${A}`],
];

describe('adminParams / parseAdminParams', () => {
  it.each(ITEMS)('round-trips %j', (item, text) => {
    expect(adminParams('places', item)).toEqual({ view: 'places', item: text });
    expect(parseAdminParams({ view: 'places', item: text })).toEqual({ view: 'places', item });
  });

  it('keeps center as the app spells it', () => {
    const item: AdminItemRef = { kind: 'place', placeKind: 'center', id: A };
    expect(parseAdminParams(adminParams('waiting', item)).item).toEqual(item);
  });

  it('reads the first of a repeated param', () => {
    expect(parseAdminParams({ view: ['divers', 'places'], item: [`diver:${A}`] })).toEqual({
      view: 'divers',
      item: { kind: 'diver', id: A },
    });
  });

  it('takes anything unreadable for Waiting and no item', () => {
    expect(parseAdminParams({ view: 'nope', item: 'x' })).toEqual({ view: 'waiting', item: null });
    expect(parseAdminParams({})).toEqual({ view: 'waiting', item: null });
    for (const bad of [`place:moon:${A}`, 'place:site:not-a-uuid', `note:${A}`, `diver:${A}:${B}`, `__proto__:site:${A}`, `constructor:site:${A}`]) {
      expect(parseAdminParams({ item: bad }).item).toBeNull();
    }
  });

  it('clears the item when none is open', () => {
    expect(adminParams('research', null)).toEqual({ view: 'research', item: undefined });
  });
});
