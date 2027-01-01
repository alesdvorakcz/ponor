import { METADATA_SEPARATOR } from '@app/format/display';
import { expect, it } from 'vitest';

import { counted, joined, listed, orNull, SEPARATOR } from './joined';

it('puts words side by side as the app does (#181)', () => {
  expect(SEPARATOR).toBe(METADATA_SEPARATOR);
  expect(listed(['Drift', 'Reef', 'Blue water'])).toBe('Drift, reef, blue water');
  expect(joined(['Reef', null, '', 'Egypt'], SEPARATOR)).toBe('Reef · Egypt');
  expect([orNull(''), orNull('x')]).toEqual([null, 'x']);
});

it('counts things up with one *and*, before the last of them', () => {
  const all = (...parts: (string | null)[]) => counted(parts, ' and ');
  expect(all('1 region', null, '29 dive sites', '16 dive centres')).toBe('1 region, 29 dive sites and 16 dive centres');
  expect(all('2 dive sites', '98 dive centres')).toBe('2 dive sites and 98 dive centres');
  expect([all('1 dive site', null), all(null)]).toEqual(['1 dive site', '']);
});
