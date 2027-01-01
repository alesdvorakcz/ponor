import { type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityRole,
  type AccessibilityState,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useLargeText, useStyles } from '../theme/useStyles';
import { CarriedMark } from './CarriedMark';
import { ConditionIcon } from './ConditionIcon';
import { tileRows } from './tileRows';

/**
 * What one option does, which is all that differs between `OptionChips` (a pick: a press chooses
 * one value or clears it, heard as a button) and `TokenChips` (a set: a press toggles one member,
 * heard as a checkbox). `on` is chosen for the one and a member for the other, and inverts either way.
 */
export interface ChoiceBehaviour {
  on: boolean;
  onPress: () => void;
  role: AccessibilityRole;
  state: AccessibilityState;
  /** The option the app assumed rather than one anybody chose (#44): drawn with the dashed
   * `formChipAssumed` outline while it is not chosen. */
  assumed?: boolean;
  /** A member carried from the last dive (#63): the return mark in the option's top-right corner,
   * while it is chosen (`formTileCarriedMark`). */
  carried?: boolean;
  /** What a screen reader hears a press does, beyond the label and the state — a carried
   * member's *Clear carried …*. */
  hint?: string;
  /** A word about the option under its own (#58: a retired item's *retired*), in the tile's ink at
   * 70 % (`formTileNote`), and said after the option's word. Drawn on tiles only. */
  note?: string;
}

/**
 * **A last tile that is no option** (#58: the gear grid's *Add item*): a dashed hairline outline,
 * no fill, Ponor's + and the word in muted ink (`formTileAdd`). It is a button, never a member, so
 * it is never chosen and a press on it changes nothing in the value. Drawn on tiles only.
 */
export interface ChoiceExtraTile {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}

/**
 * What an option's icon stands on (its knocks are drawn in it): the held fill while one is drawn
 * (`pressedStyle`'s, so the one owner of the fills says which), else the option's resting ground —
 * a dim fills nothing, and neither does a press that is not held.
 */
function groundOf(style: StyleProp<ViewStyle>, resting: ColorValue): ColorValue {
  return StyleSheet.flatten(style)?.backgroundColor ?? resting;
}

export interface ChoiceGridProps<T extends string | number> {
  /** The field's label, for what a screen reader hears on each option. */
  label: string;
  options: readonly T[];
  displayLabel: (option: T) => string;
  scheme: ColorScheme;
  layout: 'chips' | 'tiles';
  /** Tiles to a row: 3, or 4 for the shorter waves row. Ignored for chips. */
  columns: 3 | 4;
  icon?: (option: T, ink: ColorValue, ground: ColorValue) => ReactNode;
  disabled?: boolean;
  /** Options drawn at the quiet opacity and shut (#57), the rest of the row as it was. */
  quietOptions?: readonly T[];
  behaviour: (option: T) => ChoiceBehaviour;
  /** Drawn after the options as the grid's last cell, in tile layout. */
  extraTile?: ChoiceExtraTile;
}

/**
 * **The options of a fixed-choice field, laid out and drawn** — the one owner of how a chip or a
 * tile looks for `OptionChips` and `TokenChips` (PR #66 review: the two carried the same layer line
 * for line). §4.1: what makes an option read as chosen is a rule, and a second copy of it is how two
 * rows end up looking different. Each caller keeps only what its press does and what a screen
 * reader is told about its state (`behaviour`).
 *
 * As chips, a row that wraps; as tiles (issue #6), a grid of `columns`, the last row padded with
 * spacers that carry the tile's padding and border, so a short row's tiles are as wide as a full
 * row's (`tileRows`, `formTileSpacer`). An `extraTile` takes the cell after the last option, so it
 * pads and wraps with them (#58).
 */
export function ChoiceGrid<T extends string | number>({
  label,
  options,
  displayLabel,
  scheme,
  layout,
  columns,
  icon,
  disabled,
  quietOptions,
  behaviour,
  extraTile,
}: ChoiceGridProps<T>) {
  const styles = useStyles(scheme);
  const largeText = useLargeText();
  const tiles = layout === 'tiles';
  const renderOption = (option: T) => {
    const { on, onPress, role, state, assumed, carried, hint, note } = behaviour(option);
    const word = displayLabel(option);
    const quiet = quietOptions?.includes(option) === true;
    const noted = tiles && note !== undefined;
    // The ink the option's own label is about to wear, read off the style rather than from the
    // theme directly — the same "take the colour from the style you are matching" move
    // `DateTimeField` makes for the native picker's `textColor`. It is handed to `icon` so a symbol
    // beside the label inverts with it (§0.6), instead of staying `fg` on an `action` ground where
    // it would vanish — and the ground with it, for the knocks in a drawn icon (issue #6).
    const text = tiles ? styles.formTileText : styles.formChipText;
    const textOn = tiles ? styles.formTileTextSelected : styles.formChipTextSelected;
    const box = tiles ? styles.formTile : styles.formChip;
    const boxOn = tiles ? styles.formTileSelected : styles.formChipSelected;
    const ink = (on ? textOn.color : text.color) as ColorValue;
    const outlined = assumed === true && !on;
    // **What it answers the finger with** (#5), by what it is drawn on: a chosen option is the
    // inverted thing and dims; a chip or tile is `surface` itself, so it fills `border` as a card
    // does (a `surface` fill would not show); the assumed chip, unfilled, fills `surface` as a row.
    const held = on ? 'dim' : outlined ? 'row' : 'card';
    const restingGround = (on ? boxOn.backgroundColor : box.backgroundColor) as ColorValue;
    return (
      <Pressable
        key={option}
        style={pressedStyle(styles, held, [
          box,
          tiles && columns === 4 && styles.formTileShort,
          outlined && styles.formChipAssumed,
          on && boxOn,
          quiet && styles.optionChipQuiet,
        ])}
        onPress={onPress}
        accessibilityRole={role}
        // Unchanged by the icon, deliberately: §0.6 makes the icon a supplement to the label, so
        // what a screen reader hears is exactly what the words say — the note's included.
        accessibilityLabel={t('field.labelValue', { label, value: noted ? `${word}, ${note}` : word })}
        disabled={quiet ? true : disabled}
        accessibilityState={quiet ? { ...state, disabled: true } : state}
        accessibilityHint={hint}
      >
        {(press) => (
          <>
            {carried === true && on && (
              <View style={styles.formTileCarriedMark}>
                <CarriedMark scheme={scheme} size={12} chosen />
              </View>
            )}
            {/* Held, an unchosen option's ground is its fill, so the icon's knocks follow it. */}
            {icon?.(option, ink, groundOf(pressedStyle(styles, held)(press), restingGround))}
            {noted ? (
              <View style={styles.formTileWords}>
                <Text style={[text, on && textOn]}>{word}</Text>
                <Text style={[styles.formTileNote, on && textOn]}>{note}</Text>
              </View>
            ) : (
              <Text style={[text, on && textOn]}>{word}</Text>
            )}
          </>
        )}
      </Pressable>
    );
  };
  if (!tiles) return <View style={styles.formChipRow}>{options.map(renderOption)}</View>;
  // The extra tile's + and word share one muted ink, read off its style as the options' are; it has
  // no fill, so what it stands on is the screen's own ground — and held, it fills `surface` as a
  // row on that ground does (#5).
  const renderExtra = (extra: ChoiceExtraTile) => {
    const restingGround = styles.screen.backgroundColor as ColorValue;
    return (
      <Pressable
        key="extra-tile"
        style={pressedStyle(styles, 'row', [styles.formTile, columns === 4 && styles.formTileShort, styles.formTileAdd])}
        onPress={extra.onPress}
        accessibilityRole="button"
        accessibilityLabel={extra.accessibilityLabel}
        disabled={disabled}
        accessibilityState={{ disabled: disabled === true }}
      >
        {(press) => (
          <>
            <ConditionIcon
              name="add"
              ink={styles.formTileAddText.color as ColorValue}
              ground={groundOf(pressedStyle(styles, 'row')(press), restingGround)}
            />
            <Text style={[styles.formTileText, styles.formTileAddText]}>{extra.label}</Text>
          </>
        )}
      </Pressable>
    );
  };
  const cells: ({ option: T } | { extra: ChoiceExtraTile })[] = options.map((option) => ({ option }));
  if (extraTile !== undefined) cells.push({ extra: extraTile });
  // **At a large text size a tile is a chip with its drawing before the word** (#261, the owner's pick
  // 1 A): as wide as the word, in the row the chips without a drawing wrap in. Three to a line broke
  // every word there.
  if (largeText) {
    return (
      <View style={styles.formChipRow}>
        {cells.map((cell) => ('extra' in cell ? renderExtra(cell.extra) : renderOption(cell.option)))}
      </View>
    );
  }
  return (
    <View style={styles.formTileGrid}>
      {tileRows(cells, columns).map((row, index) => (
        <View key={index} style={styles.formTileRow}>
          {row.map((cell, slot) =>
            cell === null ? (
              <View key={`spacer-${slot}`} style={styles.formTileSpacer} />
            ) : 'extra' in cell ? (
              renderExtra(cell.extra)
            ) : (
              renderOption(cell.option)
            ),
          )}
        </View>
      ))}
    </View>
  );
}
