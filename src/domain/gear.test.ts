import {
  carriedGear,
  compareGear,
  countGearUse,
  gearLabel,
  gearRefusal,
  gearTypeOf,
  isGearType,
  offeredGear,
  offeredGearIds,
  resolveGear,
} from './gear';
import { GEAR_TYPE_VALUES, type GearItem } from './types';

function item(over: Partial<GearItem> & { id: string }): GearItem {
  return {
    name: null,
    type: null,
    retiredAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    dirty: false,
    ...over,
  };
}

it('has the twelve gear types in the picker order', () => {
  expect(GEAR_TYPE_VALUES).toEqual([
    'regulator',
    'bcd',
    'computer',
    'mask',
    'fins',
    'suit',
    'hood',
    'gloves',
    'boots',
    'torch',
    'camera',
    'other',
  ]);
});

it('knows the twelve types and nothing else, whatever the stored value is', () => {
  expect(GEAR_TYPE_VALUES.every(isGearType)).toBe(true);
  expect([null, undefined, '', 'cavern', 'Torch', 3, ['torch']].some(isGearType)).toBe(false);
});

it('reads an unknown or missing type as other', () => {
  expect(gearTypeOf({ type: 'torch' })).toBe('torch');
  expect(gearTypeOf({ type: 'cavern' })).toBe('other');
  expect(gearTypeOf({ type: null })).toBe('other');
});

describe('gearLabel', () => {
  it('is the trimmed name', () => expect(gearLabel({ name: '  Big torch ', type: 'torch' })).toBe('Big torch'));
  it('falls back to the type word', () => expect(gearLabel({ name: '', type: 'torch' })).toBe('Torch'));
  it('reads a name of blanks as no name', () => expect(gearLabel({ name: '  ', type: 'torch' })).toBe('Torch'));
  it('falls back to a generic word with neither', () => expect(gearLabel({ name: null, type: null })).toBe('Item'));
});

describe('compareGear', () => {
  it('orders by type, then name', () => {
    const reg = item({ id: 'a', type: 'regulator', name: 'Z' });
    const big = item({ id: 'b', type: 'torch', name: 'Big torch' });
    const backup = item({ id: 'c', type: 'torch', name: 'Backup torch' });
    const odd = item({ id: 'd', type: 'cavern', name: 'A' });
    const other = item({ id: 'e', type: 'other', name: 'B' });
    expect([big, backup, other, odd, reg].sort(compareGear).map((g) => g.id)).toEqual(['a', 'c', 'b', 'd', 'e']);
  });

  it('breaks a tie on creation, then id', () => {
    const early = item({
      id: 'b',
      type: 'mask',
      name: 'M',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const late = item({
      id: 'a',
      type: 'mask',
      name: 'M',
      createdAt: '2026-02-01T00:00:00.000Z',
    });
    const same = item({
      id: 'c',
      type: 'mask',
      name: 'M',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect([late, same, early].sort(compareGear).map((g) => g.id)).toEqual(['b', 'c', 'a']);
  });
});

it('refuses an item with neither a name nor a type', () => {
  expect(gearRefusal({ name: ' ', type: null })).toBe(true);
  expect(gearRefusal({ name: null, type: 'mask' })).toBe(false);
  expect(gearRefusal({ name: 'x', type: null })).toBe(false);
});

// "Retired items do resolve" (the spec): a retired item was real on the dives it went on.
it('resolves only members naming a live item, retired ones included, once, in gear order', () => {
  const a = item({ id: 'idA', type: 'mask' });
  const gone = item({
    id: 'idDeleted',
    type: 'fins',
    deletedAt: '2026-03-01T00:00:00.000Z',
  });
  const old = item({ id: 'idRetired', type: 'regulator', retiredAt: '2026-02-01T00:00:00.000Z' });
  expect(resolveGear([3, null, '', '<unknown id>', 'idA', 'idA', 'idDeleted', 'idRetired'], [a, gone, old])).toEqual([
    old,
    a,
  ]);
  expect(resolveGear('oops', [a])).toEqual([]);
});

it('counts dives and holders, skipping malformed lists and repeats', () => {
  const use = countGearUse([
    { status: 'logged', gear: ['idA', 'idA'] },
    { status: 'planned', gear: ['idA'] },
    { status: 'logged', gear: 'oops' },
  ]);
  expect(use.get('idA')).toEqual({ dives: 1, holders: 2 });
  expect(use.size).toBe(1);
});

it('carries only the offered members of the previous list', () => {
  expect(carriedGear(['idA', 7, 'idRetired', 'idA'], new Set(['idA']))).toEqual(['idA']);
  expect(carriedGear(null, new Set(['idA']))).toEqual([]);
});

it('offers the live items that are not retired, in gear order, whatever order they came in', () => {
  const torch = item({ id: 'idTorch', type: 'torch' });
  const reg = item({ id: 'idReg', type: 'regulator' });
  const retired = item({ id: 'idOld', type: 'mask', retiredAt: '2026-03-01T00:00:00.000Z' });
  const gone = item({ id: 'idGone', type: 'bcd', deletedAt: '2026-03-01T00:00:00.000Z' });
  const given = [torch, retired, gone, reg];
  expect(offeredGear(given).map((g) => g.id)).toEqual(['idReg', 'idTorch']);
  // A new list: the caller's own stays in the order it handed over.
  expect(given.map((g) => g.id)).toEqual(['idTorch', 'idOld', 'idGone', 'idReg']);
  expect([...offeredGearIds(given)]).toEqual(['idReg', 'idTorch']);
});
