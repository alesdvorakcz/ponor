import { type ReactNode } from 'react';
import { Text, View, type ColorValue } from 'react-native';

import { t } from '../i18n';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { ChoiceGrid, type ChoiceBehaviour, type ChoiceExtraTile } from './ChoiceGrid';

export interface TokenGridProps<T extends string> {
  /** The field's label, for what a screen reader hears on each option. */
  label: string;
  /** The tokens held now, in stored order. May hold one `options` does not offer. */
  values: readonly T[];
  /** What this build offers, in the vocabulary's own order. */
  options: readonly T[];
  displayLabel: (option: T) => string;
  /** The set after a press: the offered options in `options` order, then any held token this
   * build does not offer, in its stored order. */
  onChange: (next: T[]) => void;
  scheme: ColorScheme;
  /** Every chip shut, and said so to a screen reader, while the value is being saved. */
  disabled?: boolean;
  /** `OptionChips`' `layout`, `columns` and `icon`, for the same reasons (issue #6). */
  layout?: 'chips' | 'tiles';
  columns?: 3 | 4;
  icon?: (option: T, ink: ColorValue, ground: ColorValue) => ReactNode;
  /**
   * **The members carried from the last dive** (#63: Training, on the dive form). A chosen one
   * wears the return mark in its corner, and a screen reader hears what a carried row's clear
   * control says — *Clear carried Training* — because pressing it is how that value is thrown
   * away. Per member rather than per field, unlike `OptionChips`' `carried`: a set's other
   * members (the site's types, Night) are this dive's own and never came from anywhere.
   */
  marked?: ReadonlySet<T>;
  /** A word under an option's own, or `undefined` for none (#58: *retired* on an item the dive
   * already holds) — `ChoiceBehaviour.note`. */
  noteFor?: (option: T) => string | undefined;
  /** A last tile that adds rather than toggles (#58's *Add item*) — `ChoiceGridProps.extraTile`. */
  extraTile?: ChoiceExtraTile;
}

/**
 * **The options of a set, without the field's label row** — what `TokenChips` draws under its
 * label, and what a second grid of the same field's options draws under the first (#63: the
 * types a dive's site does not list, opened below the ones it does). Each grid's press keeps
 * every member the other one shows, because a held token it does not offer is kept (below).
 */
export function TokenGrid<T extends string>({
  label,
  values,
  options,
  displayLabel,
  onChange,
  scheme,
  disabled,
  layout = 'chips',
  columns = 3,
  icon,
  marked,
  noteFor,
  extraTile,
}: TokenGridProps<T>) {
  const toggle = (option: T) => {
    const next = values.includes(option) ? values.filter((value) => value !== option) : [...values, option];
    onChange([...options.filter((offered) => next.includes(offered)), ...next.filter((value) => !options.includes(value))]);
  };
  // A press toggles one member, and a screen reader hears a checkbox; the look is `ChoiceGrid`'s.
  const behaviour = (option: T): ChoiceBehaviour => {
    const checked = values.includes(option);
    const carried = marked?.has(option) === true;
    return {
      on: checked,
      onPress: () => toggle(option),
      role: 'checkbox',
      state: { checked, disabled: disabled === true },
      carried,
      hint: checked && carried ? t('field.clearCarried', { label: displayLabel(option) }) : undefined,
      note: noteFor?.(option),
    };
  };
  return (
    <ChoiceGrid
      label={label}
      options={options}
      displayLabel={displayLabel}
      scheme={scheme}
      layout={layout}
      columns={columns}
      icon={icon}
      disabled={disabled}
      behaviour={behaviour}
      extraTile={extraTile}
    />
  );
}

export interface TokenChipsProps<T extends string> extends TokenGridProps<T> {
  /** A muted word at the label row's trailing edge — the slot `OptionChips`' caption takes. */
  caption?: string;
  /** What the field says under its options, inside the same row (#63: the form's *On this dive*
   * puts its Night caption and the site's other types there). */
  children?: ReactNode;
}

/**
 * A fixed-choice field that holds a **set** — a site's types, a centre's services, what one dive
 * included (#63) — drawn as `OptionChips`' row: the same styles, so a chosen chip is the inverted
 * one here as there (§0.6, §0.1: no hue on a control).
 *
 * A second component rather than a mode on `OptionChips`, whose own docblock refuses modes: a
 * press there picks one value or clears it, a press here toggles one member, and a screen reader
 * hears the second as a checkbox rather than a button. The look stays one rule because the
 * style keys are the same ones.
 *
 * **A token this build does not offer is kept, never dropped** (§10: store and flag). A newer
 * client's `cavern` has no chip here, but pressing *Reef* must not quietly delete it from the
 * row; it follows the offered ones in its stored order.
 */
export function TokenChips<T extends string>({ label, caption, children, scheme, ...grid }: TokenChipsProps<T>) {
  const styles = useStyles(scheme);
  return (
    <View style={styles.formField}>
      <View style={styles.formFieldRow}>
        <Text style={styles.formFieldLabel}>{label}</Text>
        {caption !== undefined && (
          <View style={styles.formFieldValue}>
            <Text style={styles.formFieldCaption}>{caption}</Text>
          </View>
        )}
      </View>
      <TokenGrid label={label} scheme={scheme} {...grid} />
      {children}
    </View>
  );
}
