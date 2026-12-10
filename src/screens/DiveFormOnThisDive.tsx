import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Controller, useWatch } from 'react-hook-form';

import { drawnIcon } from '../components/ConditionIcon';
import { TokenChips, TokenGrid } from '../components/TokenChips';
import { offeredFeatures } from '../domain/onThisDive';
import { DIVE_FEATURE_VALUES, type Dive, type DiveFeature } from '../domain/types';
import { wordsOf } from '../domain/words';
import { formatFeature } from '../format/display';
import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import type { CarryOverControls, FormControl } from './DiveFormScreen';
import { ControlledTextField } from './DiveFormTextField';

/*
 * **The dive form's *On this dive* section** (#63): what this one dive included, under Date · Site ·
 * Centre and always in view — the site's own types, then Night and Training, as tiles, none chosen
 * for the diver. The types the site does not list open below a line saying so, and Training adds a
 * *Course* row with the guide beside it as *Instructor*. The screen owns the two rules that reach in
 * from outside: Night from sunset at the site, and the carried marks.
 */

/**
 * **The features a set holds**, in the vocabulary's order. A member is the word it holds
 * (`wordsOf`, #69's rule): a synced ` training` is Training, so its tile is checked,
 * the course shows, and the press that turns it off takes the padded member with it.
 */
export function featuresHeld(tokens: unknown): DiveFeature[] {
  const words = new Set(wordsOf(tokens));
  return DIVE_FEATURE_VALUES.filter((token) => words.has(token));
}

/** Whether a stored member reads as a feature this build knows. */
function isKnownFeature(member: unknown): boolean {
  return wordsOf([member]).some((word) => (DIVE_FEATURE_VALUES as readonly string[]).includes(word));
}

/**
 * A set in the vocabulary's order — the site types, then Night, then Training — written back as
 * their own words, with anything else kept after them exactly as stored: a token this build does
 * not know, or a member that is no word at all (§10's store-and-flag). Both of the section's
 * grids, and the screen's Night rule, write through this, so the set reads the same whichever
 * wrote it.
 */
export function inFeatureOrder(tokens: readonly string[]): DiveFeature[] {
  const foreign = tokens.filter((member) => !isKnownFeature(member));
  return [...featuresHeld(tokens), ...(foreign as DiveFeature[])];
}

/** The set with one member put in or taken out — any stored copy of its word with it — and
 * everything else as it was. */
export function withFeature(tokens: readonly string[], token: DiveFeature, held: boolean): DiveFeature[] {
  const rest = tokens.filter((member) => !wordsOf([member]).includes(token));
  return inFeatureOrder(held ? [...rest, token] : rest);
}

const TRAINING: ReadonlySet<DiveFeature> = new Set<DiveFeature>(['training']);

export interface OnThisDiveSectionProps {
  control: FormControl;
  scheme: ColorScheme;
  /** The held site's own types, or `null` with no site row to read them from. */
  siteTypes: readonly string[] | null;
  /** Whether the dive is at a site: the pill reads *+ Other features* rather than *+ Features*, and
   * the types it opens sit under *Not listed for this site*. */
  hasSite: boolean;
  /** The set the form was seeded with — the stored dive's own in edit mode — whose types stay
   * offered for the life of the form even where the site no longer lists them. */
  seeded: readonly string[];
  /** Why Night is chosen, while the sunset rule is what chose it; `null` otherwise. */
  nightCaption: string | null;
  /** Training came from the last dive and nobody has touched it: its tile wears the return mark. */
  carriedTraining: boolean;
  /** Told after every press, with the set before and after it — the screen's rules read which
   * members moved (a press on Wreck neither stops the Night rule nor drops Training's mark). */
  onFeaturesTouched: (previous: readonly string[], next: readonly string[]) => void;
  carryOver: CarryOverControls;
  /** The diver's dives, which the *Instructor* row suggests from as *Guide* does. */
  history: Dive[];
}

export function OnThisDiveSection({
  control,
  scheme,
  siteTypes,
  hasSite,
  seeded,
  nightCaption,
  carriedTraining,
  onFeaturesTouched,
  carryOver,
  history,
}: OnThisDiveSectionProps) {
  const styles = makeStyles(scheme);
  const watched: unknown = useWatch({ control, name: 'features' });
  const live = featuresHeld(watched);
  // **What the set held when the diver opened the other types**, or `null` while they are shut.
  // The two lists are worked out from it rather than from the live set while they are open, so a
  // type picked down there stays where it was picked instead of jumping up into the set above —
  // the canvas's *Reef picked*. Shut, a type the dive holds is offered above (`offeredFeatures`).
  const [othersFrom, setOthersFrom] = useState<readonly string[] | null>(null);
  const { offered, others } = offeredFeatures(siteTypes, [...seeded, ...(othersFrom ?? live)]);
  const training = live.includes('training');
  const more = t(hasSite ? 'field.otherFeatures' : 'field.features');

  return (
    <>
      <Controller
        control={control}
        name="features"
        render={({ field }) => {
          const stored = (Array.isArray(field.value) ? field.value : []) as string[];
          // The grid toggles the words the set holds; what it does not draw goes back as stored.
          const values = featuresHeld(stored);
          const unread = stored.filter((member) => !isKnownFeature(member));
          const grid = {
            label: t('field.onThisDive'),
            values,
            displayLabel: (option: DiveFeature) => formatFeature(option) ?? option,
            onChange: (next: DiveFeature[]) => {
              const ordered = inFeatureOrder([...next, ...unread]);
              field.onChange(ordered);
              onFeaturesTouched(values, ordered);
            },
            scheme,
            layout: 'tiles' as const,
            icon: drawnIcon('feature'),
            marked: carriedTraining ? TRAINING : undefined,
          };
          return (
            <TokenChips {...grid} options={offered} caption={t('field.anyThatApply')}>
              {nightCaption !== null && <Text style={styles.formFeaturesCaption}>{nightCaption}</Text>}
              {othersFrom !== null
                ? others.length > 0 && (
                    <View style={styles.formFeaturesOthers}>
                      {hasSite && <Text style={styles.formFeaturesNote}>{t('field.notListedHere')}</Text>}
                      <TokenGrid {...grid} options={others} />
                    </View>
                  )
                : others.length > 0 && (
                    <Pressable
                      style={styles.formFeaturesMore}
                      onPress={() => setOthersFrom(values)}
                      accessibilityRole="button"
                      accessibilityLabel={more}
                    >
                      {(state) => (
                        <View style={pressedStyle(styles, 'pill', styles.formFeaturesMorePill)(state)}>
                          <Text style={styles.formFeaturesMoreLabel}>{more}</Text>
                        </View>
                      )}
                    </Pressable>
                  )}
            </TokenChips>
          );
        }}
      />
      {/* A training dive's course, and the guide up beside it named for what they are on a course.
          The same `guide` value as *People*' row, which the screen draws only without Training, so
          the field is never on screen twice. */}
      {training && (
        <>
          <ControlledTextField control={control} name="course" label={t('field.course')} scheme={scheme} carryOver={carryOver} />
          <ControlledTextField
            control={control}
            name="guide"
            label={t('field.instructor')}
            scheme={scheme}
            carryOver={carryOver}
            history={history}
            autoCapitalize="words"
            autoCorrect={false}
            spellCheck={false}
          />
        </>
      )}
    </>
  );
}
