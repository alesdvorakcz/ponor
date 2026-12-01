import { type Basic } from '../domain/unfinished';
import { t } from '../i18n';
import { METADATA_SEPARATOR } from './display';

/**
 * The words for what a dive is missing (#40, DESIGN.md §2.4 as rewritten for #40). The rule
 * itself is `domain/unfinished.ts`'s; this module only says it, in two registers that must not
 * drift apart: the **short** words joined by commas, for the Dives list's tag, and the **long**
 * ones joined by a middot, for the dive page's card (§0.6's metadata separator).
 *
 * **Both pressures are one word.** A dive missing its start and its end pressure is missing "the
 * pressures"; listing both would spend the tag's one line saying the same thing twice. Either
 * alone keeps its own name, since then it is the more useful thing to say.
 */
type Register = 'short' | 'long';

function words(missing: readonly Basic[], register: Register): string[] {
  const both = missing.includes('startPressure') && missing.includes('endPressure');
  const out: string[] = [];
  for (const basic of missing) {
    if (both && basic === 'endPressure') continue;
    const key = both && basic === 'startPressure' ? 'pressures' : basic;
    out.push(t(`unfinished.${register}.${key}`));
  }
  return out;
}

/** `Missing: site, depth, pressures` — the tag's sentence, and what its row announces. */
export function missingSentence(missing: readonly Basic[]): string {
  return t('unfinished.missing', { list: words(missing, 'short').join(', ') });
}

/** `site · max depth · pressures` — the dive page's card line, joined with §0.6's one separator
 * (`METADATA_SEPARATOR`, its one owner per §4.1) rather than a middot of its own. */
export function missingLine(missing: readonly Basic[]): string {
  return words(missing, 'long').join(METADATA_SEPARATOR);
}
