import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { useAuthSession } from '../cloud/useAuthSession';
import { FormField } from '../components/FormField';
import { RevealingScrollView } from '../components/FormReveal';
import { OptionChips } from '../components/OptionChips';
import { db } from '../db/client';
import { queueReport } from '../db/reportQueue';
import { useDiveRegions } from '../db/useDiveRegions';
import { usePlaceRow } from '../db/usePlaceRow';
import { useSuspended } from '../db/useSuspended';
import { type PlaceKind } from '../domain/placePicker';
import { placeStateOf } from '../domain/placeState';
import { REPORT_REASONS, type ReportReason } from '../domain/report';
import { regionLineParts } from '../domain/sitePage';
import { markSuggestionSent } from '../domain/suggestion';
import { SUPPORT_EMAIL } from '../domain/support';
import { ACTIVE_CATALOGUE_STATUS, type DiveSite } from '../domain/types';
import { formatRegionLine, unnamedCenter, unnamedSite } from '../format/display';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { t, useT } from '../i18n';
import { backToPlace } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { liftedBottomInset, makeStyles, screenTopInset } from '../theme/styles';

/** The longest note the server keeps (`report_place` cuts it there), so the field stops where the words would be lost. */
const REPORT_NOTE_CAP = 1000;

/**
 * **The report page** (#57, spec §6.4) — `/site/[id]/report` and `/center/[id]/report`, reached from a
 * public place's ⋯ sheet. It is the Suggest page's cousin and is drawn from the same parts: *Cancel*,
 * the title, the place's name and where it is, the head line; ***What's wrong*** as one choice of four
 * (`OptionChips`); the note; and the inverted ***Send report*** at the foot, quiet (the app's 0.35)
 * with its reason above it until it can send.
 *
 * Send writes one row into the phone's queue (`queueReport`, which never needs signal), marks the place
 * for the one-time *Report sent* line on its page, and goes back; the queue is sent with the next sync.
 *
 * **When there is nothing to send, the page says why and does not pretend:** the place is not in the
 * phone's catalogue or is not public (a stale link, a race with a hide) → *nothing to report*, only
 * *Cancel*; the diver is suspended → the line names the address, whatever they choose. **A guest** never
 * reaches the page (the ⋯ sheet offers sign-in instead); one who does by a stale link sees *Reports come
 * from signed-in divers.* above a quiet Send — the same quiet button, so the page has one way to say no.
 */
export default function ReportScreen({ kind, id }: { kind: PlaceKind; id: string }) {
  // The subscription that repaints this screen when the diver changes the language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const { session, resolved: authResolved } = useAuthSession();
  const viewer = usePlaceViewer();
  const suspended = useSuspended();
  const regions = useDiveRegions();
  const { place, resolved } = usePlaceRow(kind, id);

  const [reason, setReason] = useState<ReportReason | ''>('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  // Set and read in the press itself: `shut` comes from the render that drew the button, so two
  // taps before the next render would each queue the report and go back, and the second back
  // would pop the place's page (the final review). Cleared only when the write fails.
  const inFlight = useRef(false);

  const leaveFreely = useDiscardGuard({ dirty: reason !== '' || note.trim() !== '', subject: 'report' });

  const cancel = (
    <Pressable style={pressedStyle(styles, 'dim', styles.newPlaceBack)} onPress={() => backToPlace(kind, id)} accessibilityRole="button" accessibilityLabel={t('back.cancelLabel')}>
      <Text style={styles.newPlaceBackLabel}>{t('back.cancel')}</Text>
    </Pressable>
  );

  // Reportable: in the catalogue, public as this viewer sees it, and live (not a row on its way to review).
  const reportable = place !== null && placeStateOf(place, viewer) === 'public' && place.status === ACTIVE_CATALOGUE_STATUS;
  if (!reportable) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        {cancel}
        <View style={styles.centerFill}>
          {resolved && authResolved && <Text style={styles.messageText}>{t('report.gone')}</Text>}
        </View>
      </View>
    );
  }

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

  const where =
    kind === 'site'
      ? (() => {
          const { country, region } = regionLineParts(place as DiveSite, regions.byId);
          return formatRegionLine(country, region?.name ?? null);
        })()
      : formatRegionLine(place.country, null);
  const name = place.name ?? (kind === 'site' ? unnamedSite() : unnamedCenter());

  const send = async () => {
    if (shut || reason === '' || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    try {
      await queueReport(db, { kind, placeId: place.id, reason, note: noteText === '' ? null : noteText });
    } catch {
      // The write failed (a full disk): stay on the page with the choice kept, so Send can be pressed again.
      inFlight.current = false;
      setSending(false);
      return;
    }
    markSuggestionSent(place.id, 'reported');
    leaveFreely();
    backToPlace(kind, id);
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {cancel}
      <RevealingScrollView style={styles.newPlaceScroll} contentContainerStyle={styles.newPlaceContent} keyboardShouldPersistTaps="handled">
        <View style={styles.newPlaceHeader}>
          <Text style={styles.newPlaceHeading} accessibilityRole="header">
            {t(`report.action.${kind}`)}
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
          <Text style={styles.newPlaceNoteText}>{t('report.factsHint')}</Text>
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
      </RevealingScrollView>
      <View style={[styles.formFooter, { paddingBottom: liftedBottomInset(insets.bottom, 24, keyboardShown) }]}>
        {why !== null && (
          <View style={styles.newPlaceNote}>
            <Text style={styles.newPlaceNoteInk}>{why}</Text>
          </View>
        )}
        <Pressable
          style={pressedStyle(styles, 'dim', [styles.action, why !== null && styles.newPlaceSaveUnavailable])}
          onPress={() => void send()}
          disabled={shut}
          accessibilityRole="button"
          accessibilityLabel={t('report.send')}
          accessibilityState={{ disabled: shut, busy: sending }}
        >
          <Text style={styles.actionLabel}>{t('report.send')}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
