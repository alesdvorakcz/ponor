import { type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { InfoMark } from './InfoMark';
import { fieldInfoTitle, useInfoSheet, type FieldInfoKey } from './InfoSheet';

interface FieldLabelProps {
  label: string;
  scheme: ColorScheme;
  /** The field this label explains (#46): draws the ⓘ after it. Absent: today's label, unchanged. */
  info?: FieldInfoKey;
  /** A scale's picked option, by its index in the options — inverted in the sheet. */
  chosen?: number | null;
  /** A figure glyph before the label (issue #6). */
  leading?: ReactNode;
}

/**
 * **A form field's label, and the ⓘ after it where the field is explained** (issue #46). One
 * component for every label site the explanations touch, so where the mark sits is one rule: 7 pt
 * after the label's text, the pair shrinking together so a long Czech label wraps rather than
 * pushing the value, and `formFieldLabelInfo`'s trailing margin keeping the mark's 48 pt target
 * off the value slot. Without `info` it renders exactly the label it always did.
 */
export function FieldLabel({ label, scheme, info, chosen, leading }: FieldLabelProps) {
  const styles = makeStyles(scheme);
  const text = <Text style={styles.formFieldLabel}>{label}</Text>;
  const led =
    leading === undefined ? (
      text
    ) : (
      <View style={styles.formFieldLabelLed}>
        {leading}
        {text}
      </View>
    );
  if (info === undefined) return led;
  return (
    <View style={[styles.formFieldLabelInfo, leading !== undefined && styles.formFieldLabelInfoLed]}>
      {led}
      <FieldInfoMark info={info} chosen={chosen ?? null} scheme={scheme} />
    </View>
  );
}

function FieldInfoMark({ info, chosen, scheme }: { info: FieldInfoKey; chosen: number | null; scheme: ColorScheme }) {
  const sheet = useInfoSheet();
  return <InfoMark label={fieldInfoTitle(info)} onPress={() => sheet.open({ kind: 'field', key: info, chosen })} scheme={scheme} />;
}
