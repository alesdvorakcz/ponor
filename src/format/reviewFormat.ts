import type { Review } from '../cloud/reviews';
import { CONDITION_SCALE_VALUES, VISIBILITY_VALUES, WEATHER_VALUES, type ConditionLevel } from '../domain/types';
import { t } from '../i18n';
import { formatDepthBoundary, formatTemperature } from './display';
import type { UnitSystem } from './units';

/**
 * **A review's line of facts after its depth** (#43): *19 °C · visibility high · medium current* for a
 * site, *boat and gear 4 · guides 5 · after 7 dives with them* for a centre. Each part says what it is
 * about, since in a line there is no label beside it. Visibility in metres replaces the judged word. A
 * value this build has no words for is left out: a bare number in a line says nothing.
 *
 * The depth is not here: it is the one part that takes a colour (§0.1), so the card draws it first.
 */
export function reviewFacts(review: Review, system: UnitSystem): string[] {
  const level = (scale: 'waves' | 'current' | 'surge', value: number | null): string | null =>
    value !== null && (CONDITION_SCALE_VALUES as readonly number[]).includes(value)
      ? t(`review.facts.${scale}.${value as ConditionLevel}`)
      : null;
  // To the whole metre: nobody measures how far they saw.
  const visibilityM = review.visibilityM === null ? null : formatDepthBoundary(review.visibilityM, system);
  const seen = VISIBILITY_VALUES.find((word) => word === review.visibility);
  const sky = WEATHER_VALUES.find((word) => word === review.weather);
  const rated = (['boat', 'guides', 'safety', 'value'] as const).map((aspect) => {
    const rating = review[aspect];
    return rating === null ? null : t(`review.facts.${aspect}`, { rating });
  });
  return [
    formatTemperature(review.waterTempC, system),
    visibilityM !== null
      ? t('review.facts.visibilityDistance', { distance: visibilityM })
      : seen === undefined
        ? null
        : t(`review.facts.visibility.${seen}`),
    level('current', review.current),
    level('waves', review.waves),
    level('surge', review.surge),
    sky === undefined ? null : t(`review.facts.weather.${sky}`),
    ...rated,
    // A centre can be reviewed without a logged dive, and then its review says so (#43, the owner's call).
    review.divesWith === null ? null : review.divesWith === 0 ? t('review.facts.noDivesWith') : t('review.facts.divesWith', { count: review.divesWith }),
  ].filter((part): part is string => part !== null);
}

/** Who signs it: the name with the username beside it, the username alone, or *A diver* when neither may be shown. */
export function reviewSignature(review: Pick<Review, 'name' | 'username'>): { who: string; at: string | null } {
  const at = review.username === null ? null : `@${review.username}`;
  if (review.name !== null) return { who: review.name, at };
  return { who: at ?? t('review.aDiver'), at: null };
}
