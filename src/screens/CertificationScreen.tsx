import { useRef, useState } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '../components/ActionButton';
import { DateTimeField } from '../components/DateTimeField';
import { FieldNote } from '../components/FieldNote';
import { FormPage } from '../components/FormPage';
import { WalkField } from '../components/WalkField';
import { OutlinePill, PillRow } from '../components/OutlinePill';
import {
  createCertification,
  softDeleteCertification,
  updateCertification,
} from '../db/certifications';
import { db } from '../db/client';
import { useCertifications } from '../db/useCertifications';
import {
  certificationRefusal,
  type CertificationFields,
  type CertificationTextField,
} from '../domain/certifications';
import { type Certification } from '../domain/types';
import { t, useT } from '../i18n';
import { backToCertifications } from '../navigation/leaveScreen';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { confirmDestructive } from '../platform/confirmDestructive';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenTopInset, type Styles } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * Shown when the id names nothing live — deleted on another device, or a stale deep link.
 *
 * Said rather than swallowed, and above all this screen does not fall back to a blank *new*
 * card: `missingDiveMessage` (DiveFormScreen.tsx) records why that is the dangerous option —
 * a form that quietly created a NEW row because it could not find the one it was editing would
 * duplicate on the device that still has it, and again on every later attempt. `mode` is what
 * makes the two cases tellable apart here, exactly as it does on the dive form.
 */
function missingCertificationMessage(): string {
  return t('certification.notFound');
}

/**
 * What a failed read says, on both screens that show a card.
 *
 * A different sentence from the one above on purpose: `useCertifications`' `error` field exists
 * for exactly this distinction, and telling a diver their card may have been deleted when the
 * database simply could not be read sends them looking for something that is still there.
 * Shared with *Certifications* (#163), which says the same thing about the same event one route
 * up — two screens naming the same object is what turns a look-alike into a copy.
 */
export function certificationsUnreadable(): string {
  return t('unreadable.certifications');
}

/** Shown when the write rejects. §10: "a local save failure is shown to the diver" — the
 * alternative is a diver believing their card is stored and finding an empty wallet on the
 * boat where they were asked for it. */
function saveErrorMessage(): string {
  return t('certification.saveFailed');
}

/** Shown when `softDeleteCertification`'s write rejects. Its own literal, unlike the read
 * failure above: no other screen deletes a card, so there is nothing here for a second copy to
 * drift from. */
function deleteErrorMessage(): string {
  return t('certification.deleteFailed');
}

/** What the delete confirmation says. Held
 * here rather than inline so a test can assert on the same strings the diver reads. */
function deleteTitle(): string {
  return t('certification.deleteTitle');
}
function deleteBody(): string {
  return t('certification.deleteBody');
}

/**
 * The five fields as text and *Doesn't expire* (#144), plus the card they came from.
 *
 * **Keyed on the id, not on the object**, for this reason:
 * `useCertifications` hands back a fresh array of fresh objects whenever the query re-runs,
 * including on this screen's own save, so an identity comparison could never settle. A string
 * compares by value and settles on the second render.
 *
 * **And there is no `units` half.**
 * Nothing on this screen is a converted figure: an agency, a course and a card number are
 * text, and a date is a calendar date in both systems. So no unit-change defect can
 * arise here.
 *
 * The consequence worth stating, and it is the same one: once seeded, the diver's draft wins
 * over a later change to the same CARD from elsewhere — the gate compares an identity that has
 * not changed, so there is nothing to reseed from.
 */
interface CertificationDraft extends CertificationFields {
  /** `null` in create mode, where there is no card to be keyed on and the draft seeds once. */
  sourceId: string | null;
}

function draftFor(certification: Certification | null): CertificationDraft {
  return {
    sourceId: certification?.id ?? null,
    agency: certification?.agency ?? null,
    course: certification?.course ?? null,
    cardNumber: certification?.cardNumber ?? null,
    issuedOn: certification?.issuedOn ?? null,
    expiresOn: certification?.expiresOn ?? null,
    // Never beside a date (#144): a row holding both, from no client of ours, opens on its date.
    neverExpires: certification?.neverExpires === true && (certification?.expiresOn ?? null) === null,
  };
}

const CERTIFICATION_FIELDS: readonly CertificationTextField[] = ['agency', 'course', 'cardNumber', 'issuedOn', 'expiresOn'];

export interface CertificationScreenProps {
  /**
   * `'create'` writes a new card, `'edit'` writes the one `certificationId` names.
   *
   * **A mode rather than "an id means edit"**, which is `DiveFormScreen`'s shape and is the
   * one that can tell *there is no card yet* from *the card you asked for is gone*. Without
   * it those two states are both "no certification in hand", and the screen would either
   * refuse to create or silently create a duplicate — the defect `missingDiveMessage`
   * records. A certification has nowhere else to come from, so the create mode is needed.
   */
  mode: 'create' | 'edit';
  /** Which card `mode="edit"` is for — found inside `useCertifications()`'s own list, never
   * fetched with a second query, by id, the way a dive is found. */
  certificationId?: string;
}

/**
 * The certification editor (DESIGN.md §3's wallet, §6's table), at `/certification/new` and
 * `/certification/[id]` via thin re-exports in `src/app/certification/`; this file lives
 * outside expo-router's swept tree so its colocated test is not bundled into the app, the same
 * shape every other screen here has.
 *
 * **The read is `useCertifications()` and nothing else**: the card shown here is found by id in the list the
 * row was tapped from on *Certifications*, never fetched with a second, independent query. A second read
 * path is a second place this screen could disagree with the list that opened it — the class
 * of mistake §4.1 opens with.
 *
 * **It is not react-hook-form**: that library buys a
 * thirty-field form per-field validation, dirty tracking and a resolver, and this is five text
 * boxes and one pill with no coercion at all — the dates are the platform's picker's and are canonicalised
 * by `db/certifications.ts` (§4.1), and the three text fields are trimmed by
 * `certificationRefusal` (domain/certifications.ts). A second Zod schema here would be a rule
 * written twice.
 *
 * **No chips.** `agency` is free text and `domain/certifications.ts` carries the whole
 * argument for why — the short version is that §6's `PADI·SSI·CMAS·…` is an open list, and a
 * closed one would make §10's store-and-flag ruling tell a BSAC diver that their own correct
 * answer came from another version of Ponor.
 */
export default function CertificationScreen({ mode, certificationId }: CertificationScreenProps) {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  // The device's own top clearance, from the app's one owner of that rule (`screenTopInset`,
  // theme/styles.ts) — never a constant, which is inside the safe area on an island phone.
  const insets = useSafeAreaInsets();
  // `resolved` is read alongside the list because `certifications` alone cannot say whether it
  // has been read yet — see the not-found branch below.
  const { certifications, error, resolved } = useCertifications();

  const certification =
    mode === 'create' || certificationId === undefined
      ? null
      : (certifications.find((card) => card.id === certificationId) ?? null);

  // React's own documented "adjusting some state when a prop changes" pattern, not the
  // effect-plus-setState round trip it replaces (which this repo's lint config rejects
  // outright). See `CertificationDraft` for what the gate is keyed on and why.
  const [draft, setDraft] = useState<CertificationDraft>(() => draftFor(certification));
  // What the page opened with, and what there is to lose is measured against: a sync can bring a newer
  // row under it, and that is nothing the diver wrote.
  const [openedWith, setOpenedWith] = useState<CertificationDraft>(draft);
  if (draft.sourceId !== (certification?.id ?? null)) {
    setDraft(draftFor(certification));
    setOpenedWith(draftFor(certification));
  }

  const leaveFreely = useDiscardGuard({
    // An emptied box holds what an untouched one does.
    dirty:
      CERTIFICATION_FIELDS.some((field) => (draft[field] ?? '') !== (openedWith[field] ?? '')) ||
      draft.neverExpires !== openedWith.neverExpires,
    subject: 'certification',
    editing: mode === 'edit',
  });

  // The one refusal this screen can state (`certificationRefusal`), under the row it is about
  // — §0.6: "a field error is text, not a field. Muted, trailing, under the row it belongs
  // to." It sits under the LAST row rather than under a field, because the rule it reports is
  // about the card as a whole and no single row is at fault.
  const [note, setNote] = useState<string | null>(null);
  // Non-null only while an attempt has failed and not yet been retried — cleared at the START
  // of the next attempt, never on a timer, so it reads as "still true" for exactly as long as
  // it still is.
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // §10's in-flight guard, in the two halves that must not be confused: the ref is written and
  // read synchronously, so the second tap of a double-tap is turned away before it can reach
  // the repository; `busy` is only how that is SHOWN. Without the ref a double-tap in create
  // mode writes two cards and pops the navigation stack twice.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const edit = (field: CertificationTextField, value: string) => {
    // Typing clears the note: it described a card that held nothing, and the diver has just
    // put something in it.
    setNote(null);
    setDraft((current) => ({
      ...current,
      [field]: value,
      // A date replaces *Doesn't expire* (#144): never both, and the date wins.
      ...(field === 'expiresOn' && value.trim() !== '' ? { neverExpires: false } : {}),
    }));
  };

  // #144's two acts on *Expires*: the pill says the card does not expire, and the row's × empties
  // whichever it holds, a date or *Doesn't expire*.
  const sayNeverExpires = () => {
    setNote(null);
    setDraft((current) => ({ ...current, neverExpires: true, expiresOn: null }));
  };
  const clearExpiry = () => setDraft((current) => ({ ...current, expiresOn: '', neverExpires: false }));

  if (mode === 'edit' && certification === null) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <BackControl styles={styles} />
        <View style={styles.centerFill}>
          {/* **Neither sentence is said until there is an answer to say one about** (M1f) —
              the gate `DiveDetailScreen` also puts on its own
              not-found line, so both go quiet in the same circumstances instead of each
              inventing a rule. `error` decides WHICH sentence; `resolved` decides WHETHER
              there is one, which works only because a failed read counts as an answer
              (`isResolved`, db/liveQuery.ts). The way out above is rendered on both branches
              and in both states (§0.6): a screen that could not find its card is exactly the
              one a diver most needs to leave. */}
          {resolved && (
            <Text style={styles.messageText}>
              {error === undefined ? missingCertificationMessage() : certificationsUnreadable()}
            </Text>
          )}
        </View>
      </View>
    );
  }

  const save = async () => {
    if (busyRef.current) return;

    // `certificationRefusal` (domain/certifications.ts) decides what is wrong and what the
    // stored values are; this decides where to say it. Nothing here trims or blanks a field
    // itself — that would be the same rule in two places, free to disagree about what a card
    // of spaces is.
    const refusal = certificationRefusal(draft);
    setNote(refusal.note);
    if (refusal.refused) return;

    busyRef.current = true;
    setBusy(true);
    setSaveError(null);
    setDeleteError(null);
    try {
      if (certification === null) {
        await createCertification(db, refusal.stored);
      } else {
        // The whole card, not a diff. `updateCertification`'s own docblock states why it can
        // take one: it compares field by field against the row as it stands, so an unchanged
        // Save is a no-op there rather than a write that advances §7's clock over nothing.
        await updateCertification(db, certification.id, refusal.stored);
      }
      leaveFreely();
      backToCertifications();
    } catch {
      setSaveError(saveErrorMessage());
    } finally {
      // Released on both paths, so a failed save leaves a control the diver can press again
      // rather than one that silently stopped working.
      busyRef.current = false;
      setBusy(false);
    }
  };

  const runDelete = async () => {
    if (busyRef.current || certification === null) return;
    busyRef.current = true;
    setBusy(true);
    setDeleteError(null);
    try {
      // Soft, never hard (§6): the `deleted_at` tombstone is what §7 needs to carry the
      // deletion to the diver's other devices. Every read already filters on it, so the card
      // leaves the wallet at once.
      await softDeleteCertification(db, certification.id);
      leaveFreely();
      backToCertifications();
    } catch {
      setDeleteError(deleteErrorMessage());
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // A confirmation drawn by the platform, not by this app — `DiveDetailScreen` carries the
  // whole reasoning: §0.1 reserves colour for depth, so the destructive weight goes into
  // chrome the app does not draw, and `platform/confirmDestructive.ts` owns which chrome.
  const confirmDelete = () => {
    confirmDestructive({
      title: deleteTitle(),
      body: deleteBody(),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => void runDelete(),
    });
  };

  return (
    <FormPage
      scheme={scheme}
      top={<BackControl styles={styles} />}
      walk={{ order: CERTIFICATION_FIELDS }}
      scrollStyle={styles.formScroll}
      contentStyle={styles.formScrollContent}
      notice={
        saveError !== null && (
          <View style={styles.pageColumn}>
            <View style={styles.certificationNotice}>
              <Text style={styles.certificationNoticeText}>{saveError}</Text>
            </View>
          </View>
        )
      }
      footer={
        <ActionButton
          kind="primary"
          // Verb plus noun, naming what it writes — the shape `Save dive`
          // already uses, and the same words in both modes because it is the same act.
          label={t('certification.save')}
          onPress={() => void save()}
          // Written to the phone: nothing to wait for, so no ring (#153).
          running={false}
          // Disabled only while a write is in flight, never for validity: §1's "never block a
          // save" binds the control itself, and a refusal here is a sentence next to the rows
          // it is about rather than a control that does nothing.
          disabled={busy}
        />
      }
    >
        {/* What this screen is, not what the card is called: the agency and the course are
            editable fields two rows down, and a heading repeating them would go stale the
            moment they are typed over. `headingFor`'s own shape one screen over. */}
        <Text style={styles.certificationHeading}>
          {t(certification === null ? 'certification.addHeading' : 'certification.editHeading')}
        </Text>

        {/* §3's own three words for this row — "agency, level, card number" — with `course`
            taking the middle one, because that is what §6 calls the column and what an agency
            prints on the card. The labels are literals for the reason §4.1 records (roughly
            twenty-five of them across the app, awaiting i18next). */}
        <WalkField
          name="agency"
          label={t('certification.agency')}
          value={draft.agency ?? ''}
          onChange={(text) => edit('agency', text)}
          scheme={scheme}
        />
        <WalkField
          name="course"
          label={t('certification.course')}
          value={draft.course ?? ''}
          onChange={(text) => edit('course', text)}
          scheme={scheme}
        />
        <WalkField
          name="cardNumber"
          label={t('certification.cardNumberLabel')}
          value={draft.cardNumber ?? ''}
          onChange={(text) => edit('cardNumber', text)}
          scheme={scheme}
          // §0.6: "Figures in mono, names in sans." A card number is a figure, and a mono row
          // is what makes a long one readable back off the plastic digit by digit.
          mono
        />
        {/* Dates through the platform's picker (§10, M1d: "an invalid date cannot be
            entered"), the same control the dive form's own date row uses. Both carry a clear
            (`onClear`), because both are genuinely optional, and "not recorded" has to be
            reachable from a field the diver has filled in by mistake. */}
        <DateTimeField
          name="issuedOn"
          label={t('certification.issuedLabel')}
          value={draft.issuedOn}
          onChange={(value) => edit('issuedOn', value)}
          onClear={(value) => edit('issuedOn', value)}
          mode="date"
          scheme={scheme}
          placeholder={t('form.notSet')}
        />
        {/* *Expires* reads *Not set* when it holds nothing, like *Issued* (#144, the owner's call
            of 10 Dec). *Doesn't expire* is a value the diver sets with the pill under it (pick 1 A):
            then it is the row's value, in ink with ×, and a picked date replaces it. */}
        <DateTimeField
          name="expiresOn"
          label={t('certification.expiresLabel')}
          value={draft.expiresOn}
          onChange={(value) => edit('expiresOn', value)}
          onClear={clearExpiry}
          mode="date"
          scheme={scheme}
          placeholder={t('form.notSet')}
          stated={draft.neverExpires ? t('certification.neverExpires') : undefined}
        />
        {/* The pill is an act (#5's grammar): one press, and the row says what it did. Only while the
            row holds nothing — a card with a date that does not expire after all empties it first. */}
        {!draft.neverExpires && (draft.expiresOn ?? '').trim() === '' && (
          <PillRow scheme={scheme}>
            <OutlinePill label={t('certification.neverExpires')} onPress={sayNeverExpires} scheme={scheme} disabled={busy} />
          </PillRow>
        )}
        <FieldNote message={note ?? undefined} scheme={scheme} />

        {/* Deleting, at the END of the content — the position *Delete dive* occupies,
            for the reason that screen records: a deliberate act on the one
            thing you are looking at should take a deliberate reach. Absent in create mode,
            where there is nothing yet to delete. */}
        {certification !== null && (
          <>
            {deleteError !== null && (
              <View style={styles.certificationNotice}>
                <Text style={styles.certificationNoticeText}>{deleteError}</Text>
              </View>
            )}
            <PillRow scheme={scheme}>
              <OutlinePill
                label={t('certification.deleteLabel')}
                onPress={confirmDelete}
                scheme={scheme}
                destroys
                disabled={busy}
              />
            </PillRow>
          </>
        )}
    </FormPage>
  );
}

/**
 * The way out (§0.6: "leaving a screen has one treatment everywhere") — `formBack`, the
 * definition the dive form's `‹ Cancel`, the dive detail's `‹ Back` all
 * share. Pinned above the scroll rather than scrolling with it, and rendered in the not-found
 * state too.
 *
 * It writes NOTHING. `backToCertifications` (navigation/leaveScreen.ts) pops the stack, or
 * replaces to *Certifications* for a cold deep link — never to the dives list, nor to the hub
 * above that page, neither of which is the screen this one sits on top of (#163).
 */
function BackControl({ styles }: { styles: Styles }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.formBack)}
      onPress={backToCertifications}
      accessibilityRole="button"
      // Says what leaving does, which is the half a diver cannot see from the chevron —
      // deliberately free of the word "Save", so it can never be mistaken, by a screen reader
      // or by a test query, for the control at the bottom of the screen.
      accessibilityLabel={t('back.cancelLabel')}
    >
      <Text style={styles.formBackLabel}>{t('back.cancel')}</Text>
    </Pressable>
  );
}
