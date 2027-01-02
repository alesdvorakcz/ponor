import { useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { useAuthSession } from '../cloud/useAuthSession';
import { useSuspended } from '../db/useSuspended';
import { REPORT_REASONS, type ReportReason } from '../domain/report';
import { SUPPORT_EMAIL } from '../domain/support';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { t } from '../i18n';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { ActionButton } from './ActionButton';
import { FormField } from './FormField';
import { FormPage } from './FormPage';
import { OptionChips } from './OptionChips';

/** The longest note the server keeps (`report_place` cuts it there), so the field stops where the words would be lost. */
const REPORT_NOTE_CAP = 1000;

/**
 * **The form of a report** (#57; a review's since #43): what is reported and where, ***What's wrong*** as one
 * choice of four (`OptionChips`), the note, and the inverted ***Send report*** at the foot, quiet (the app's
 * 0.35) with its reason above it until it can send. One form for a place and a review, so the two cannot ask
 * two ways.
 *
 * `onSend` queues it on the phone; it throws when that write failed (a full disk), and then the page stays with
 * the choice kept. **A guest** never reaches a report's page through the app; one who does by a stale link reads
 * *Reports come from signed-in divers.* above a quiet Send, and a suspended diver the address to write to.
 */
export function ReportForm({
  title,
  name,
  where,
  hint,
  cancel,
  onSend,
  onSent,
  scheme,
}: {
  title: string;
  /** What is reported, by name. */
  name: string;
  /** The muted line under it. */
  where: string | null;
  /** What to do instead, when this is not what a report is for. */
  hint: string;
  cancel: ReactNode;
  onSend: (report: { reason: ReportReason; note: string | null }) => Promise<unknown>;
  onSent: () => void;
  scheme: ColorScheme;
}) {
  const styles = useStyles(scheme);
  const { session, resolved: authResolved } = useAuthSession();
  const suspended = useSuspended();
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  // Set and read in the press itself: `shut` comes from the render that drew the button, so two
  // taps before the next render would each queue the report and go back, and the second back
  // would pop the page under this one (the final review). Cleared only when the write fails.
  const inFlight = useRef(false);

  const leaveFreely = useDiscardGuard({ dirty: reason !== '' || note.trim() !== '', subject: 'report' });

  const guest = authResolved && session === null;
  const noteText = note.trim();
  const needsNote = reason === 'other' && noteText === '';
  // Why Send is quiet, the first reason that holds: the account's, then the page's own.
  const why = guest
    ? t('report.guestLine')
    : suspended
      ? t('report.off', { address: SUPPORT_EMAIL })
      : reason === ''
        ? t('report.nothing')
        : needsNote
          ? t('report.needsNote')
          : null;
  const shut = why !== null || sending || !authResolved;

  const send = async () => {
    if (shut || reason === '' || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    try {
      await onSend({ reason, note: noteText === '' ? null : noteText });
    } catch {
      // The write failed (a full disk): stay on the page with the choice kept, so Send can be pressed again.
      inFlight.current = false;
      setSending(false);
      return;
    }
    leaveFreely();
    onSent();
  };

  return (
    <FormPage
      scheme={scheme}
      top={cancel}
      scrollStyle={styles.newPlaceScroll}
      contentStyle={styles.newPlaceContent}
      footer={
        <>
          {why !== null && (
            <View style={styles.newPlaceNote}>
              <Text style={styles.newPlaceNoteInk}>{why}</Text>
            </View>
          )}
          <ActionButton
            kind="primary"
            label={t('report.send')}
            onPress={() => void send()}
            // Written to the phone's queue, which the next sync sends: nothing to wait for, so no ring (#153).
            running={false}
            unavailable={why !== null}
            disabled={shut}
          />
        </>
      }
    >
        <View style={styles.newPlaceHeader}>
          <Text style={styles.newPlaceHeading} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.formSuggestionText}>{name}</Text>
          {where !== null && where !== '' && <Text style={styles.newPlaceHeaderNote}>{where}</Text>}
          <Text style={styles.newPlaceHeaderNote}>{t('report.head')}</Text>
        </View>
        <OptionChips
          label={t('report.whatsWrong')}
          value={reason}
          options={REPORT_REASONS}
          displayLabel={(option) => t(`report.reason.${option}`)}
          onChange={setReason}
          scheme={scheme}
          disabled={sending}
        />
        <View style={styles.newPlaceNote}>
          <Text style={styles.newPlaceNoteText}>{hint}</Text>
        </View>
        <FormField
          label={t('suggest.note')}
          value={note}
          onChange={setNote}
          scheme={scheme}
          multiline
          caption={t('suggest.noteHint')}
          // Never an empty placeholder: an iOS multiline input that is typed into while it has none
          // keeps its placeholder hidden when it is reused, and later report pages lost *optional*.
          placeholder={reason === 'other' ? t('report.noteNeeded') : t('newPlace.optional')}
          autoCapitalize="sentences"
          editable={!sending}
          maxLength={REPORT_NOTE_CAP}
        />
    </FormPage>
  );
}
