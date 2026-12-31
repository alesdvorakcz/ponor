import { METADATA_SEPARATOR } from '@app/format/display';
import { expect, it } from 'vitest';

import { joined, listed, orNull, SEPARATOR } from './joined';

it('puts words side by side as the app does (#181)', () => {
  expect(SEPARATOR).toBe(METADATA_SEPARATOR);
  expect(listed(['Drift', 'Reef', 'Blue water'])).toBe('Drift, reef, blue water');
  expect(joined(['Reef', null, '', 'Egypt'], SEPARATOR)).toBe('Reef · Egypt');
  expect([orNull(''), orNull('x')]).toEqual([null, 'x']);
});
