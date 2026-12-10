import { useState, type ReactNode } from 'react';
import { Text, TextInput, View, useColorScheme } from 'react-native';

import { t, useT } from '../../i18n';
import type { CompareCell, FieldRow } from '../../format/adminFormat';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { DepthValue } from '../DepthValue';

/**
 * **The small pieces every admin pane and list is made of** (#56): a mark on a row, the mono label
 * of a cluster, a pane's header, a place's field rows, and a note field for a dialog. Words and
 * ink only — the one coloured thing is a site depth, in its band (`DepthValue`).
 */

/** A quiet outlined mark on a row (*Listed word*, *Not added before*…). */
export function AdminPill({ text }: { text: string }) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <View style={styles.adminPill}>
      <Text style={styles.adminPillText}>{text}</Text>
    </View>
  );
}

/** The mono, tracked label that starts a cluster (*Within 2 km*, *The place*). */
export function ClusterLabel({ text }: { text: string }) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return <Text style={styles.adminCluster}>{text}</Text>;
}

/** A pane's header: the mono kicker, the name, the quiet lines under it, and the marks. */
export function PaneHead({
  kicker,
  title,
  lines,
  pills = [],
}: {
  kicker: string;
  title: string;
  lines: readonly string[];
  pills?: readonly string[];
}) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.adminHeadKicker}>{kicker}</Text>
      <Text style={styles.adminHeadTitle} accessibilityRole="header">
        {title}
      </Text>
      {lines.map((line) => (
        <Text key={line} style={styles.adminHeadLine}>
          {line}
        </Text>
      ))}
      {pills.length > 0 && (
        <View style={styles.adminRowPills}>
          {pills.map((pill) => (
            <AdminPill key={pill} text={pill} />
          ))}
        </View>
      )}
    </View>
  );
}

/** A place's fields (`fieldRows`) as label-and-value rows between hairlines. */
export function FieldRows({ rows }: { rows: readonly FieldRow[] }) {
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  return (
    <View>
      {rows.map((row) => (
        <View key={row.field} style={styles.adminFieldRow}>
          <Text style={styles.adminFieldLabel}>{row.label}</Text>
          {row.depth !== undefined ? (
            <View style={{ flex: 1, alignItems: 'flex-start' }}>
              <DepthValue metres={row.depth} scheme={scheme} units="metric" />
            </View>
          ) : (
            <Text style={row.field === 'position' ? styles.adminFieldMono : styles.adminFieldValue}>{row.text}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

/**
 * **A note field for a dialog** — it keeps what is typed in its own state and tells the pane through
 * `onChange`, so a keystroke never waits on the pane to render and the dialog (drawn over the area,
 * one effect after the pane) to follow: a controlled field that is fed through that round trip lags,
 * and a lagging field on the web drops characters. The count is typed characters over `max`.
 */
export function AdminNoteField({
  label,
  max,
  onChange,
  children,
}: {
  label: string;
  max: number;
  onChange(text: string): void;
  children?: ReactNode;
}) {
  useT();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const [text, setText] = useState('');
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.adminNoteLabel}>{label}</Text>
      <TextInput
        style={styles.adminNoteInput}
        value={text}
        onChangeText={(next) => {
          const kept = next.slice(0, max);
          setText(kept);
          onChange(kept);
        }}
        multiline
        maxLength={max}
        accessibilityLabel={label}
      />
      <Text style={styles.adminNoteCount}>{t('admin.dialog.count', { count: text.length, max })}</Text>
      {children}
    </View>
  );
}

/** One side of a *Field · Now · Suggested* row: a depth in its band, words, or a dash. */
export function CompareCellView({ cell, muted }: { cell: CompareCell; muted?: boolean }) {
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  if (cell.depth !== undefined) {
    return (
      <View style={{ flex: 1, alignItems: 'flex-start' }}>
        <DepthValue metres={cell.depth} scheme={scheme} units="metric" />
      </View>
    );
  }
  return <Text style={muted === true ? styles.adminFieldNow : styles.adminFieldValue}>{cell.text ?? t('admin.suggestion.none')}</Text>;
}
