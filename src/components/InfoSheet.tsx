import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';

import { CONDITION_SCALE_VALUES, VISIBILITY_VALUES, WEIGHTS_FEEL_VALUES } from '../domain/types';
import { type Working } from '../format/working';
import { t, type TranslationKey } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { themeFor } from '../theme/resolve';
import { INFO_SHEET_MAX_SHARE, INFO_STEP_ICON } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { ConditionIcon } from './ConditionIcon';
import { EmphasisText } from './EmphasisText';
import { useSheetCard } from './sheetCard';

/**
 * Issue #46: **the sheet a field's ⓘ opens.** What the field is, where a diver reads it, what Ponor
 * does with it — or, for a computed figure on the dive detail, that figure worked out with the
 * dive's own numbers (`format/working.ts`). It never nags and never edits: its only action is
 * *Close*.
 *
 * One sheet per screen, behind a context: the screen wraps its content in `InfoSheetProvider`,
 * and a mark or a row calls `useInfoSheet().open(content)`. The ground, shape, scrim and *Close*
 * are the ⋯ sheet's (`RecordActionsSheet`, DiveDetailScreen), so the app has one kind of sheet.
 */

/** The fields that carry a mark on the dive form (§2.2). */
export type FieldInfoKey =
  | 'timeIn'
  | 'avgDepth'
  | 'gas'
  | 'cylinder'
  | 'pressure'
  | 'visibility'
  | 'waves'
  | 'current'
  | 'surge'
  | 'weighting';

type ScaleKey = 'visibility' | 'waves' | 'current' | 'surge' | 'weighting';

/** A scale's steps, in order, as the option values its chips store. */
export const FIELD_INFO_STEPS: Record<ScaleKey, readonly string[]> = {
  visibility: VISIBILITY_VALUES,
  waves: CONDITION_SCALE_VALUES.map(String),
  current: CONDITION_SCALE_VALUES.map(String),
  surge: CONDITION_SCALE_VALUES.map(String),
  weighting: WEIGHTS_FEEL_VALUES,
};

/** Where each scale's step names live — the chips' own words, never repeated here. */
const STEP_NAMES: Record<ScaleKey, string> = {
  visibility: 'vocabulary.visibility',
  waves: 'vocabulary.waves',
  current: 'vocabulary.current',
  surge: 'vocabulary.surge',
  weighting: 'vocabulary.weightsFeel',
};

const FIELD_TITLES: Record<FieldInfoKey, TranslationKey> = {
  timeIn: 'field.timeIn',
  avgDepth: 'field.avgDepth',
  gas: 'field.gas',
  cylinder: 'field.cylinder',
  pressure: 'field.pressure',
  visibility: 'field.visibility',
  waves: 'field.waves',
  current: 'field.current',
  surge: 'field.surge',
  weighting: 'field.weighting',
};

/** The field's own label — what its sheet is titled and its mark announces, whatever the row says. */
export function fieldInfoTitle(key: FieldInfoKey): string {
  return t(FIELD_TITLES[key]);
}

export type InfoContent =
  | { kind: 'field'; key: FieldInfoKey; chosen?: number | null }
  | { kind: 'computed'; title: string; lead: string; working: Working; why?: string };

interface InfoSheetApi {
  open: (content: InfoContent) => void;
}

const InfoSheetContext = createContext<InfoSheetApi | null>(null);

export function useInfoSheet(): InfoSheetApi {
  const api = useContext(InfoSheetContext);
  if (api === null) throw new Error('useInfoSheet needs an InfoSheetProvider above it');
  return api;
}

export function InfoSheetProvider({ scheme, children }: { scheme: ColorScheme; children: ReactNode }) {
  // **Whether it shows and what it says are two states** (final review): iOS keeps drawing a
  // Modal's children while it fades out, so Close hides the sheet and leaves its words in place;
  // the next `open` replaces them.
  const [content, setContent] = useState<InfoContent | null>(null);
  const [visible, setVisible] = useState(false);
  const open = useCallback((next: InfoContent) => {
    Keyboard.dismiss();
    setContent(next);
    setVisible(true);
  }, []);
  const api = useMemo(() => ({ open }), [open]);
  return (
    <InfoSheetContext.Provider value={api}>
      {children}
      <InfoSheet scheme={scheme} content={content} visible={visible} onClose={() => setVisible(false)} />
    </InfoSheetContext.Provider>
  );
}

const isScale = (key: FieldInfoKey): key is ScaleKey => key in FIELD_INFO_STEPS;

function InfoSheet({
  scheme,
  content,
  visible,
  onClose,
}: {
  scheme: ColorScheme;
  content: InfoContent | null;
  visible: boolean;
  onClose: () => void;
}) {
  const styles = useStyles(scheme);
  const card = useSheetCard(styles);
  const { height } = useWindowDimensions();
  const text = (value: string, extra?: object) => (
    <EmphasisText text={value} style={[styles.infoText, extra]} emphasisStyle={styles.infoItalic} />
  );
  const part = (heading: string, body: string) => (
    <View style={styles.infoPart}>
      <Text style={styles.infoHeading}>{heading}</Text>
      {text(body)}
    </View>
  );

  let body: ReactNode = null;
  if (content?.kind === 'field') {
    const base = `info.field.${content.key}`;
    const has = (leaf: string) => t(`${base}.${leaf}` as TranslationKey) !== `${base}.${leaf}`;
    body = (
      <>
        <View style={styles.infoHead}>
          <Text style={styles.infoTitle}>{fieldInfoTitle(content.key)}</Text>
        </View>
        <View style={styles.infoLead}>{text(t(`${base}.lead` as TranslationKey))}</View>
        {isScale(content.key) && (
          <View style={styles.infoSteps}>
            {FIELD_INFO_STEPS[content.key].map((step, index) => {
              const chosen = content.chosen === index;
              const key = content.key as ScaleKey;
              return (
                <View key={step} style={styles.infoStep}>
                  <View style={[styles.infoStepBadge, chosen && styles.infoStepBadgeChosen]}>
                    <Text style={chosen ? styles.infoStepLabelChosen : styles.infoStepLabel}>
                      {t(`${STEP_NAMES[key]}.${step}` as TranslationKey)}
                    </Text>
                  </View>
                  <Text style={styles.infoStepText}>{t(`${base}.steps.${step}` as TranslationKey)}</Text>
                  {key === 'waves' && (
                    <ConditionIcon name={`waves.${step}` as never} ink={themeFor(scheme).fgMuted} ground={themeFor(scheme).sheet} size={INFO_STEP_ICON} />
                  )}
                </View>
              );
            })}
          </View>
        )}
        {has('where') && part(t('info.where'), t(`${base}.where` as TranslationKey))}
        {has('ponor') && part(t('info.ponor'), t(`${base}.ponor` as TranslationKey))}
      </>
    );
  } else if (content?.kind === 'computed') {
    const { working } = content;
    body = (
      <>
        <View style={styles.infoHead}>
          <Text style={styles.infoTitle}>{content.title}</Text>
          <View style={styles.infoValue}>
            <Text style={styles.detailValueMark}>{working.mark}</Text>
            <Text style={styles.infoValueText}>{working.value}</Text>
          </View>
        </View>
        <View style={styles.infoLead}>{text(content.lead)}</View>
        <View style={styles.infoCard}>
          <Text style={styles.infoHeading}>{t('info.thisDive')}</Text>
          {working.lines.map((line, index) => (
            <View key={index} style={styles.infoLine}>
              <Text style={styles.infoLineFigure}>{line.figure}</Text>
              <Text style={styles.infoLineNote}>{line.note}</Text>
            </View>
          ))}
          <Text style={styles.infoResult}>{working.result}</Text>
        </View>
        {content.why !== undefined && part(t('info.why'), content.why)}
        {working.notes.map((note, index) => (
          <Text key={index} style={styles.infoNote}>
            {note}
          </Text>
        ))}
      </>
    );
  }

  return (
    <Modal visible={visible && content !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        // pressable-parity: scrim
        style={styles.recordSheetScrim}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('info.close')}
      />
      <View style={[styles.recordSheet, card]} accessibilityViewIsModal>
        <ScrollView style={[styles.infoSheetBody, { maxHeight: height * INFO_SHEET_MAX_SHARE }]}>{body}</ScrollView>
        <Pressable style={pressedStyle(styles, 'card', styles.infoClose)} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('info.close')}>
          <Text style={styles.recordSheetCancelLabel}>{t('info.close')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
