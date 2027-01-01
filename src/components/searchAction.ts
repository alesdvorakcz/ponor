import { router } from 'expo-router';

import { t } from '../i18n';
import { type CapsuleAction } from './ActionCapsule';
import { type PlatformSymbol } from './symbolName';

/** Exported for `symbolName.test.tsx`, which checks the Android half against a real Material name. */
export const SEARCH_GLYPH: PlatformSymbol = { ios: 'magnifyingglass', android: 'search' };

/**
 * **The magnifier**, one glyph on the two tabs that have it: Dives, and the Map since #160. It is the
 * first in both capsules and opens the same page (`SearchScreen`), so neither can come to name or open
 * another.
 *
 * A plain trigger with a fixed label: no screen is ever "in search", it only opens the one that is.
 * `/search` is absolute because expo-router's typed routes check an absolute path against the files
 * that exist.
 */
export function searchAction(): CapsuleAction {
  return { key: 'search', symbol: SEARCH_GLYPH, label: t('search.open'), onPress: () => router.push('/search') };
}
