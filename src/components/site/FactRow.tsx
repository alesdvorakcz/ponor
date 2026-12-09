import { type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { t } from '../../i18n';
import { type Styles } from '../../theme/styles';

/**
 * **One fact about a place, in the board's row** (#93): the label (led by a glyph on *Conditions*)
 * and the value on one line, and under the value the row's own note when it has one — a disputed
 * row's *sources give …*, or *Suitable for*'s sources' wording. The site page's *The site* and
 * *Conditions* both draw their rows with it, so the two sections cannot set a row two ways.
 *
 * The label is `factLabel` (it keeps its width; the value wraps), the value `siteFactValue`, ink and
 * never a band colour (§0.1) — a site depth included.
 *
 * **`own`** (#55): the line saying the row's field is the diver's own (`OwnVersionLine`), drawn under
 * the row's value and before the next row's rule. It is a control of its own, so it stands after the
 * row's padded box on the column rather than inside it, as the board draws it. A field that is the
 * diver's carries no research mark (`withoutOwnRows`); the one row both can show under is *Wreck*,
 * whose name research does not describe — a diver's name over a disputed public year keeps the year's
 * *sources give …* in the row, and the name's line after it.
 *
 * **A `null` value is a field the diver emptied for themselves** (#55, the owner's call of 2026-12-09):
 * the row stays, with *(hidden)* in muted ink in the value's place (`factHiddenValue`), not pressable,
 * and heard as one thing — *Altitude, hidden* — with its `own` line under it as any other row's.
 */
export function FactRow({
  label,
  value,
  glyph,
  under,
  own,
  styles,
}: {
  label: string;
  /** The value as drawn, or `null` for a field the diver emptied: *(hidden)*, muted. */
  value: string | null;
  /** The row's figure glyph, drawn before the label in its muted ink (strip 11). */
  glyph?: ReactNode;
  under?: string | null;
  /** The line saying the row's field is the diver's own (#55), under the value. */
  own?: ReactNode;
  styles: Styles;
}) {
  const labelText = <Text style={styles.factLabel}>{label}</Text>;
  const hidden = value === null;
  const row = (
    <View
      style={styles.siteFactRow}
      accessible={hidden || undefined}
      accessibilityLabel={hidden ? t('ownVersion.hiddenHeard', { field: label }) : undefined}
    >
      <View style={styles.siteFactRowLine}>
        {glyph === undefined ? (
          labelText
        ) : (
          <View style={styles.detailLabelLed}>
            {glyph}
            {labelText}
          </View>
        )}
        {hidden ? (
          <Text style={styles.factHiddenValue}>{t('ownVersion.hidden')}</Text>
        ) : (
          <Text style={styles.siteFactValue}>{value}</Text>
        )}
      </View>
      {under !== undefined && under !== null && <Text style={styles.variantLine}>{under}</Text>}
    </View>
  );
  return (
    <>
      {row}
      {own}
    </>
  );
}
