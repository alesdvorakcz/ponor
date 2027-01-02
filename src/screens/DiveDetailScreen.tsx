import { Fragment, useRef, useState, type ReactNode } from 'react';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { Pressable, Text, View, useColorScheme, useWindowDimensions, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionsSheet, useActionsSheet } from '../components/ActionsSheet';
import { conditionIconFor, DepthGlyph, FigureGlyph, gearIcon, type IconField } from '../components/ConditionIcon';
import { ConditionTiles, type ConditionTile } from '../components/ConditionTiles';
import { RatingDots } from '../components/RatingDots';
import { RowMark } from '../components/RowMark';
import { DepthProfile } from '../components/DepthProfile';
import { DepthValue } from '../components/DepthValue';
import { FillInCard } from '../components/FillInCard';
import { InfoGlyph } from '../components/InfoMark';
import { InfoSheetProvider, useInfoSheet, type InfoContent } from '../components/InfoSheet';
import { MapCard } from '../components/MapCard';
import { PicturePage } from '../components/place/PicturePage';
import { MoreButton } from '../components/MoreButton';
import { type PlatformSymbol } from '../components/symbolName';
import { useLogbookDownload } from '../cloud/catalogueDownload';
import { checkIdentity } from '../db/attachProfile';
import { db } from '../db/client';
import { softDeleteDive } from '../db/dives';
import { useDives } from '../db/useDives';
import { useDiveSamples } from '../db/useDiveSamples';
import { useDiveSiteRead } from '../db/useDiveSite';
import { useGearItems } from '../db/useGearItems';
import { useMissing } from '../db/useMissing';
import { useUnitSystem } from '../db/useUnitSystem';
import { gasKind, isBackGas, usesAssumedSize } from '../domain/cylinders';
import { gasUsedLitres, mod, nitrogenPct, rmv, surfaceIntervalMin, timeOut } from '../domain/derived';
import { gearLabel, resolveGear } from '../domain/gear';
import { importerLabelFor, importerLabels, readImportFile } from '../domain/import/registry';
import { focusTarget, type MapFocus } from '../domain/mapFocus';
import { type MapPoint } from '../domain/mapSites';
import { todayCalendarDate } from '../domain/datetime';
import { missingBasics } from '../domain/unfinished';
import { ALTITUDE_DIVING_FROM_M } from '../domain/onThisDive';
import { DIVE_FEATURE_VALUES, RATING_VALUES, type Dive, type DiveSite, type GearItem, type Tank } from '../domain/types';
import { wordsOf } from '../domain/words';
import { backToDives } from '../navigation/leaveScreen';
import { editDiveHref, fillDiveHref } from '../navigation/editDiveLink';
import { openAddProfile } from '../navigation/profilePick';
import {
  countryName,
  diveSiteLabel,
  formatDepthParts,
  // The three 0–3 condition scales, in the words the form's chips offer (M1h).
  formatWaves,
  formatCurrent,
  formatSurge,
  formatCoordinates,
  N2_LABEL,
  formatDepth,
  formatDiveDate,
  formatDuration,
  formatAltitude,
  formatEntry,
  formatFeature,
  formatGasMix,
  formatGasUsed,
  formatPercent,
  formatPressureRange,
  formatRating,
  formatRmv,
  formatSalinity,
  formatSuit,
  formatSuitThickness,
  formatSurfaceInterval,
  formatRig,
  formatTankRole,
  formatTemperature,
  formatVisibility,
  formatWaterBody,
  formatWeather,
  formatWeight,
  formatWeightsFeel,
  METADATA_SEPARATOR,
} from '../format/display';
import { depthUnderName } from '../format/diveHead';
import { type UnitSystem } from '../format/units';
import {
  gasUsedWorking,
  modWorking,
  n2Working,
  rmvWorking,
  surfaceIntervalWorking,
  timeOutWorking,
  type Working,
} from '../format/working';
import { useSitePicture } from '../hooks/useSitePicture';
import { fitsTwoColumns, LIST_WIDTH, PAGE_COLUMN, useWindowLayout } from '../hooks/useWideLayout';
import { t, useT, type TranslationKey } from '../i18n';
import { confirmDestructive } from '../platform/confirmDestructive';
import { notify } from '../platform/notify';
import { pickImportFile } from '../platform/pickImportFiles';
import { showOnMap } from '../platform/showOnMap';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { notifyAttachRefusalIn } from './attachRefusal';

/**
 * The dive detail screen (DESIGN.md §3) — rendered at route `/dive/[id]` via a thin
 * re-export in `src/app/dive/[id].tsx`; this file itself lives outside expo-router's
 * swept `src/app/` tree on purpose, so its colocated test isn't swept into the app
 * bundle too (see DivesScreen.tsx for the same shape and why it matters).
 *
 * The read is `useDives()` and nothing else, exactly as DivesScreen.tsx documents: the
 * dive shown here is found by `id` inside the list `useDives()` already returns, never
 * fetched with a second, independent query. A second read path is a second place the
 * dive shown here could disagree with the dive shown in the list it was tapped from —
 * this codebase has already paid for that class of mistake three times (diveNumber.ts's
 * docblock: "a logbook rendering dives numbered #2, #1, #3").
 *
 * Every field below is nullable except `date` (DESIGN.md §6), and a dive
 * carrying only a date is a normal, expected case (§1 — no form-shaming), not a broken
 * one: a field that is `null` is omitted outright, and a cluster whose every field is
 * `null` is omitted entirely, rather than either rendering as a placeholder dash or a
 * heading with nothing under it. `date` is shown unconditionally — there is always a real
 * value to show, so there is nothing to omit. (A *Status* row stood beside it until #40.)
 *
 * The six values `src/domain/derived.ts` computes (used pressure, gas used, RMV, MOD,
 * time out, surface interval) are never recomputed here — each is read from that module
 * directly (time out via `timeOut`, called once per tank for MOD and once for the dive for
 * the rest) and rendered only when the function actually returned a value. Those functions
 * return `null` precisely when their inputs were absent or contradictory; inventing a
 * displayed value in that case would defeat the safety reasoning they carry, so this
 * screen shows nothing there instead — never a NaN, never a dash standing in for the real
 * number. MOD is the one exception to "one row per value": `mod()` is called once per
 * tank, not once for the dive (DESIGN.md §10, "MOD is per cylinder, and there is no single
 * 'dive MOD'"), so it is read inside `cylinderFields` above rather than alongside gas-used/RMV.
 *
 * Time in and time out are two separate rows (M1c task 5), not the one merged
 * "09:15 – 09:59" range this screen used to show via `formatTimeRange`: half of that range
 * was the diver's own entry and half was worked out from it, and a single row can't be
 * marked as partly computed. `dive.timeIn` renders as-is — already the diver's own
 * "HH:MM", no formatter needed, the same way `whereFields` below renders `siteName`
 * straight — while "Time out" reads `timeOut()`'s own return.
 *
 * Every one of the six derived values carries the computed-value marker (§0.6): the rule
 * is *derived or entered*, with no exception for arithmetic simple enough to do in your
 * head — anything read from `src/domain/derived.ts` is marked, used pressure included,
 * for the same reason RMV is. `Row`'s `mark` prop (see below) is what turns the marker
 * on; it is independent of `mono` even though, on this screen today, every computed field
 * also happens to be one.
 *
 * The hero at the top of the screen (also M1c task 5, §0.6) is the same anchor idea
 * DiveRow.tsx's row gives a dive — depth, in its band colour, is the value that actually
 * differs dive to dive — read at detail scale, and since issue #3 drawn as the owner's design
 * canvas draws it: the number on a line of its own, the site name, a `date · time · centre`
 * mono sub-line (`heroSubline` below), and `<DepthValue variant="hero" />`. Every piece of
 * it is independently nullable (no site name, no number if the numbering holds none, no time,
 * no centre) except the date, which DESIGN.md §6 never allows to be null — so the sub-line
 * always has at least the date to show, and the screen never opens on a truly empty hero.
 *
 * §0.4's depth profile is drawn here, between the hero and the first cluster — the space
 * that rule reserved for it and left empty until a dive could carry a real sample series.
 * `<DepthProfile>` (components/DepthProfile.tsx) owns everything about the drawing; this
 * screen owns only the read, `useDiveSamples(id)`, because a screen reads and a component
 * takes the answer as a prop (db/useUnitSystem.ts's standing rule), and because that is what
 * keeps the card testable without a database under it.
 *
 * **What that does not license.** §0.4's other half is untouched: nothing is drawn that was
 * not measured. The card renders `null` for a dive with no series, for a series too short to
 * stroke, and for one with no elapsed time in it — no placeholder, no skeleton, and no
 * reserved space where it would have been, so a hand-logged dive opens on exactly the screen
 * it always did. That judgement lives in the component and is deliberately not repeated here:
 * this screen cannot ask "will it draw?" without owning a second copy of a rule §4.1 says has
 * one owner.
 *
 * **The first cluster sits flush under the card either way, and that is the same rule.**
 * `detailClusterHeaderFirst` drops the cluster's 22 of air because the hero and every card above
 * it close on their own; whether the profile card drew does not change that, so the screen never
 * has to ask. The one thing that does is the `Imported from` row, which is this screen's own
 * decision to draw and closes on no air of its own (issue #3).
 *
 * Beneath the card sits §7's `Imported from` row: the dive computer the dive was read off
 * (`importDevice`), falling back to the importer's own label (`importerLabelFor`) where the
 * export never named a model. That fallback is not defensive tidiness — it is the permanent
 * state of every dive imported before the column existed, because dedupe means re-running the
 * same files writes nothing. Absent entirely for a dive the diver logged by hand, like every
 * other null field on this screen, and **carrying no chevron**: §0.6 spends that mark on
 * in-place disclosure and never on navigation, and there is nowhere to navigate to. It is a
 * row of its own rather than part of the card, because the two are independent — a computer
 * can export a dive with no profile in it — and because the provenance is a fact about the
 * dive, not a caption under a drawing.
 *
 * The screen supplies its own back control (BackButton, below) rather than relying on a
 * native header: `_layout.tsx` sets `headerShown: false` for the whole app, and flipping
 * that globally would also put a header on the Dives list, which the design does not call
 * for. See BackButton's own docblock for the rest of the reasoning.
 *
 * The screen also owns the dive's write actions (M1d tasks 7 and 8), and each says one thing:
 * *Edit* at the trailing edge of the top bar, for **every** dive, opening `/dive/[id]/edit`;
 * *Fill in what's missing* (#40, §2.4) as the first card of the content, for a dive whose
 * basics are unfinished, opening `/dive/[id]/fill`; and *Delete*, behind ⋯ in the record's own
 * sheet since issue #3, which confirms through platform chrome (`platform/confirmDestructive.ts`:
 * the OS `Alert` on a device, the browser's own dialog on web) and then tombstones the dive
 * (`softDeleteDive`). All three are described where they are built (`EditButton`,
 * `FillInCard`, `ActionsSheet`, `runDelete`/`confirmDelete` below). The two links are
 * `editDiveHref` and `fillDiveHref` — one module owns both ends of each (editDiveLink.ts), and
 * which control sends which is the single fact this area's tests exist to pin.
 *
 * **Three optional props, the first two added for M1b's wide (tablet) layout and the third
 * for the delete it needs, DivesScreen.tsx's own job to use — every other caller, i.e. the
 * real `/dive/[id]` route, passes none and gets exactly today's behaviour:**
 *
 * - `id` overrides the route's own `id` param. On a wide layout the diver never navigates
 *   to `/dive/[id]` at all — DivesScreen.tsx renders this component directly, beside the
 *   list, for whichever row is selected — so there is no route match to read an `id` from.
 *   This is the ONLY change that reuse needed: the search (`useDives()`, unchanged), the
 *   formatting and every cluster below are exactly the same code either way. The
 *   alternative — a second, list-aware detail view that duplicates this file's rendering —
 *   is exactly what this task's own brief rules out, and what this codebase's docblocks
 *   elsewhere already name as a repeat mistake.
 * - `showBackButton` (default `true`, so the routed case is unaffected) hides BackButton
 *   when `false`. Side by side, there is nothing to go back TO — the list is still on
 *   screen the entire time — and the `router.back()`/`canGoBack()` behind BackButton
 *   (`backToDives`, navigation/leaveScreen.ts) reads the app's real navigation stack,
 *   which embedding never pushed anything onto; showing it
 *   would either do nothing a diver could make sense of or, worse, leave the Dives screen
 *   entirely, since `canGoBack()` reports on whatever brought the app to `/`, not on
 *   whether a detail pane happens to be open next to it.
 * - `onDeleted` (default `backToDives`) replaces what happens after a successful delete,
 *   for the same reason and in the same one case: side by side there is nowhere to navigate
 *   to, so the Dives screen opens the next dive in the pane instead of being left.
 */

/** One group of the page (#143): whether this dive has it, and its column when there are two. */
interface ClusterPlace {
  key: string;
  side: 'left' | 'right';
  shown: boolean;
  draw: (first: boolean) => ReactNode;
}

/**
 * A label/value pair for one raw field, already formatted for display. `mono` selects IBM
 * Plex Mono for a data figure (a depth, pressure, duration, or timestamp — DESIGN.md
 * §0.2) versus Archivo for free text or a categorical label ("wet", a site name, a
 * buddy's name) — decided explicitly at each call site below rather than inferred from
 * the value's type, so a new field can't silently pick up the wrong one.
 *
 * `mark` (M1c task 5, default none) marks a value DESIGN.md §0.6 calls derived rather
 * than diver-entered with `=`, or with `≈` when it was worked out from a size the app assumed (#44): the rule is anything read from `src/domain/derived.ts`, with no
 * exception for arithmetic simple enough to do in your head — named here as the module,
 * not as a list of the values it currently exports, so this docblock can't go stale the
 * next time one is added. Set explicitly at each call site, the same reasoning `mono`
 * above already uses, rather than inferred from anything about the field itself.
 */
interface Field {
  label: string;
  value: string;
  mono: boolean;
  mark?: '=' | '≈';
  /** A small line under the value (*assumed*), mono 11 in muted ink. */
  caption?: string;
  /** Muted ink for a value that is a placeholder or an assumption rather than a reading. */
  muted?: boolean;
  /**
   * A computed row's explanation (#46): the whole row becomes the target, the ⓘ after its label
   * the cue, and pressing it opens the sheet that works the figure out with this dive's numbers.
   * Built when pressed, never on every render.
   */
  info?: () => InfoContent | null;
  /**
   * Where pressing this row goes, for the two rows on this screen that go anywhere: the **centre**
   * (M3c) and the **site** (M3f), each when §6's `*_id` pairs the dive to a catalogue row.
   *
   * **Present only when the dive carries an id**, which is the whole rule and is worth stating
   * because the other case is the ordinary one. §6 stores each id *and* a name snapshot; a place
   * typed by hand and never published has the snapshot and no id, so there is no row to open and
   * the row stays exactly what it was — text. That is not a degraded state: §2.3 makes a name-only
   * place the normal case, and every dive logged before M2o has one.
   *
   * A dive whose id names a row this device does not hold — an admin has hidden it, or a pull has
   * not brought it down — still gets the link, and that row's page says it could not find it. That
   * is `DiveDetailScreen`'s own shape for a dive reached by an unknown id, one screen along, rather
   * than a second rule: the alternative is reading the whole catalogue here to decide whether one
   * row may be pressed, which makes the dive detail depend on tables it otherwise never touches.
   */
  opens?: Href;
}

/**
 * `mark` prefixes the value with a muted `=` (computed) or `≈` (computed from an assumed size,
 * #44), and mutes+shrinks the value itself (§0.6, revised M1c task 7: "prefixed with a muted
 * `=`... a symbol that needs a legend has already failed" — replacing an earlier 6 px outlined
 * square that the owner read as a broken glyph in the running app, DESIGN.md §10). The mark is
 * a real sibling `Text` — `styles.detailValueMark` — placed immediately before the value's own
 * `Text` inside one `detailValueWrap` row, never concatenated into the value's own string:
 * `value` reaches this component already formatted by `format/display.ts`, and stays exactly
 * that string whether or not `mark` is set, so nothing here can turn a real "09:59" into an
 * unparseable "= 09:59" for anything downstream that reads it back out. `detailValueMark`'s
 * fixed `width` is what keeps it a slot rather than letting it push the value around — see that
 * style's own comment in theme/styles.ts. A `caption` sits under the value, right-aligned.
 */
function Row({
  label,
  value,
  mono,
  mark,
  caption,
  muted,
  opens,
  info,
  styles,
  scheme,
}: Field & { styles: Styles; scheme: ColorScheme }) {
  const valueStyle = mono
    ? mark
      ? [styles.detailValue, styles.detailValueComputed]
      : styles.detailValue
    : muted
      ? [styles.detailValueText, styles.detailValueMuted]
      : styles.detailValueText;
  const line = (
    <View style={styles.detailValueWrap}>
      {mark && <Text style={styles.detailValueMark}>{mark}</Text>}
      <Text style={valueStyle}>{value}</Text>
    </View>
  );
  const stack =
    caption === undefined ? (
      line
    ) : (
      <View style={styles.detailValueStack}>
        {line}
        <Text style={styles.detailValueCaption}>{caption}</Text>
      </View>
    );
  const contents = (
    <>
      {info === undefined ? (
        <Text style={styles.detailLabel}>{label}</Text>
      ) : (
        <View style={styles.detailLabelInfo}>
          <Text style={styles.detailLabel}>{label}</Text>
          {/* The label's own muted ink: the mark is metadata about the row, never a hue (§0.1). */}
          <InfoGlyph ink={styles.detailLabel.color as ColorValue} />
        </View>
      )}
      {opens !== undefined && info === undefined ? (
        // › after the value (#5, §0.6). The two travel together: as a third child of `detailRow`'s
        // space-between the value landed mid-row. The mark is held to the first line of a value that
        // wraps and does not shrink, so it never pushes or overlaps the value.
        <View style={styles.detailValueEnd}>
          {stack}
          <View style={styles.detailRowMark}>
            <RowMark kind="page" scheme={scheme} />
          </View>
        </View>
      ) : (
        stack
      )}
    </>
  );
  // **A row that goes somewhere is a Pressable, at the same height as every other row** (M3k,
  // then issue #3). M3c shipped it with no tap target, and the owner measured a ~9 pt band
  // between the *Site* and *Centre* rows where a press was swallowed; M3k gave it §0.5's floor,
  // and since #3 every row on this screen is the canvas's 48, so the floor is simply the row. A
  // taller pressable row was tried as the cue for "this opens a page" and read as uneven spacing
  // on the device; since #5 the cue is the › after the value (§0.6). The announcement says what
  // pressing does rather than what the row is called, Settings' rule for every row that opens something.
  if (info !== undefined) {
    return <ExplainedRow label={label} value={value} mark={mark} info={info} styles={styles} contents={contents} />;
  }
  if (opens === undefined) return <View style={styles.detailRow}>{contents}</View>;
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.detailRow)}
      onPress={() => router.push(opens)}
      accessibilityRole="button"
      accessibilityLabel={t('common.open', { name: value })}
    >
      {contents}
    </Pressable>
  );
}

/** The computed rows the detail explains (#46), by their `info.computed` key. */
type ComputedKey = 'timeOut' | 'surfaceInterval' | 'gasUsed' | 'rmv' | 'n2' | 'mod';

/** A computed row's sheet: its title, its lead, this dive's working — or nothing to open. */
function explain(key: ComputedKey, title: string, working: Working | null): InfoContent | null {
  if (working === null) return null;
  const content: InfoContent = { kind: 'computed', title, lead: t(`info.computed.${key}.lead`), working };
  return key === 'surfaceInterval' ? { ...content, why: t('info.computed.surfaceInterval.why') } : content;
}

/**
 * A computed row that explains itself (#46): the same 48 pt row, pressable as a whole, opening
 * the sheet that works its figure out with this dive's numbers. It says its label and value, as
 * every row here is read, and what pressing does.
 */
function ExplainedRow({
  label,
  value,
  mark,
  info,
  styles,
  contents,
}: {
  label: string;
  value: string;
  mark: Field['mark'];
  info: () => InfoContent | null;
  styles: Styles;
  contents: ReactNode;
}) {
  const sheet = useInfoSheet();
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.detailRow)}
      onPress={() => {
        const content = info();
        if (content !== null) sheet.open(content);
      }}
      accessibilityRole="button"
      // The row speaks for its children, the `≈` among them (review of #108): an assumed figure
      // is heard as "about", never as an exact one.
      accessibilityLabel={t(mark === '≈' ? 'field.labelValueAbout' : 'field.labelValue', { label, value })}
      accessibilityHint={t('info.howWorkedOut')}
    >
      {contents}
    </Pressable>
  );
}

/**
 * One titled group of rows: its label, then the rows, each of which draws its own hairline on its
 * top edge (`detailRow`) — so the first row's line is the rule under the label, and the cluster
 * ends on its last row with nothing beneath it, the next cluster's 22 of air doing the separating
 * (issue #3, the canvas's `clusterLabel.padTop 22 between groups`).
 *
 * `first` drops that 22 for the cluster that begins right under the hero or a card, both of which
 * close on their own air already. It belongs to POSITION rather than to any cluster, and is passed
 * by the one call site that knows what is above it, because this component renders one cluster at
 * a time and cannot see.
 */
function Cluster({
  title,
  styles,
  first,
  children,
}: {
  title: string;
  styles: Styles;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <View>
      <View style={first ? [styles.detailClusterHeader, styles.detailClusterHeaderFirst] : styles.detailClusterHeader}>
        <Text style={styles.detailClusterTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

const NOT_HERE: Record<'running' | 'failed' | 'signedOut', TranslationKey> = {
  running: 'detail.downloading',
  failed: 'detail.notReached',
  signedOut: 'detail.signedOut',
};

/** What the page says where the dive would be, once the logbook was read and has none by this id: it may only be
 * on its way (#181, as a site's page says of a site). Nothing until it is known which. */
function WhyNoDive({ styles, id }: { styles: Styles; id: string }) {
  const download = useLogbookDownload();
  const missing = useMissing('dive', id, download === 'done');
  if (missing) return <Text style={styles.messageText}>{t('detail.notFound')}</Text>;
  if (download === 'unread' || download === 'done') return null;
  return <Text style={styles.messageText}>{t(NOT_HERE[download])}</Text>;
}

/**
 * The screen's only exit besides the iOS edge-swipe gesture, which has no on-screen
 * affordance at all — undiscoverable, and the swipe itself isn't a 48 dp tap target
 * either way (§0.5). Rendered in both of this screen's branches (found and not-found):
 * a dive reached by an unknown id is exactly as much a dead end without this as a real
 * one would be, maybe more so since there's no content to scroll through either.
 *
 * Which navigation that actually performs — pop the stack, or replace to `/` when a deep
 * link left nothing to pop — belongs to `backToDives` (navigation/leaveScreen.ts), not to
 * this component. DiveFormScreen needs the identical rule on a successful save and used to
 * hold a character-for-character copy of it, under its own paragraph of the same reasoning;
 * that copy is gone and both screens call the one owner.
 *
 * **It says *Back* rather than *‹ Dives*, and this screen is where that mistake started** (M3k).
 * It read *‹ Dives* from M1c, when the list was the only way in; there are five now — the list,
 * full-screen search, the Map's own sheet, a site's page and a centre's page — and `leaveTo` pops
 * the stack, so on four of them the label was naming a screen the diver had not just been on. M3c
 * then cited it as the precedent for the centre page's *‹ Centres* and M3f for the site's, which
 * is how one screen's stale label became three. **A way out names a destination only when the
 * screen has exactly one way in**; `/` inside `backToDives` is the cold-deep-link fallback, not a
 * promise this control may make. The account screen kept *‹ Settings* on exactly that test until
 * issue #24 gave it a second way in, and says *‹ Back* now.
 */
function BackButton({ styles, onPress, overPicture = false }: { styles: Styles; onPress: () => void; overPicture?: boolean }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.detailBack)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('back.anyLabel')}
    >
      <Text style={[styles.detailBackLabel, overPicture && styles.backOverPicture]}>{t('back.any')}</Text>
    </Pressable>
  );
}

/** What the delete confirmation says. Held here rather than inline so the test can assert
 * on the same strings the diver reads, without either copy drifting. The body states the
 * consequence in the diver's terms — there is no undo in the app — rather than in the
 * schema's ("a tombstone is written", DESIGN.md §6, which is true and means nothing here). */
function deleteTitle(): string {
  return t('detail.deleteTitle');
}
function deleteBody(): string {
  return t('detail.deleteBody');
}
function deleteErrorMessage(): string {
  return t('detail.deleteFailed');
}

/**
 * The dive's own action (M1d task 7), at the trailing edge of the top bar — where the back
 * control is the leading edge of the same row. Deleting does not sit beside it: it is behind ⋯,
 * in the record's own sheet (`ActionsSheet`, issue #3), two deliberate presses away.
 *
 * **It reads *Edit* for every dive, and sends `editDiveHref` for every dive.** Finishing an
 * unfinished dive is its own control, the card at the head of the content (`FillInCard`), so
 * each label states one act. `editDiveLink.ts` owns both ends of the link — nothing here
 * hand-builds a route.
 *
 * The route is a typed template plus params rather than an interpolated path, and that is
 * the point: expo-router's typed routes (app.config.ts) check it against the routes that
 * actually exist on disk — and additionally require `id` — where a relative or hand-built
 * string is resolved at runtime and checked against nothing. Same reasoning
 * DivesScreen.tsx's own `logDive` records, and the same reason this pushes rather than
 * replaces (the diver goes back to this dive, not past it).
 */
function EditButton({ dive, styles }: { dive: Dive; styles: Styles }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.detailAction)}
      onPress={() => router.push(editDiveHref(dive.id))}
      accessibilityRole="button"
      accessibilityLabel={t('detail.edit')}
    >
      <Text style={styles.detailActionLabel}>{t('detail.edit')}</Text>
    </Pressable>
  );
}

/** The page's bar: the way out, *Edit* and ⋯. Its ink is the page's, or the light one over a picture (#267). */
function DiveBar({
  scheme,
  overPicture,
  measure,
  onBack,
  dive,
  onMore,
  deleting,
}: {
  scheme: ColorScheme;
  overPicture: boolean;
  measure: StyleProp<ViewStyle>;
  /** Null where the list stands beside the dive. */
  onBack: (() => void) | null;
  dive: Dive;
  onMore: () => void;
  deleting: boolean;
}) {
  const styles = useStyles(scheme);
  return (
    <View style={[styles.detailTopBar, measure]}>
      {onBack !== null && <BackButton styles={styles} onPress={onBack} overPicture={overPicture} />}
      <View style={styles.detailTopActions}>
        <EditButton dive={dive} styles={styles} />
        <MoreButton scheme={scheme} label={t('detail.moreActions')} onPress={onMore} disabled={deleting} />
      </View>
    </View>
  );
}

/**
 * The record sheet's *Delete dive* glyph. Exported for `symbolName.test.tsx`, whose census
 * holds every symbol the app ships to a pin by the very object the app draws (#49).
 */
export const DELETE_DIVE_GLYPH: PlatformSymbol = { ios: 'trash', android: 'delete' };

/**
 * The record sheet's *Add profile from a file* glyph (#25) — the built stand-in for the canvas's
 * file-with-a-line glyph. Exported for `symbolName.test.tsx`'s census, as `DELETE_DIVE_GLYPH` is.
 */
export const ADD_PROFILE_GLYPH: PlatformSymbol = { ios: 'chart.xyaxis.line', android: 'show_chart' };

/**
 * **Where the dive's "Show on map" card goes, and whether it is drawn at all** (issue #3 drew the
 * card; issue #21 gave it Ponor's own map; issue #39 pointed it at the dive's site). The card
 * itself is `components/MapCard.tsx`, shared with a site's and a centre's page.
 *
 * **A dive's place is its site** (#39, the owner's call of 2026-11-16) — a dive carries no position
 * of its own — so the card shows the site's coordinates and opens Ponor's map on the site's mark,
 * and **a dive whose site the map cannot draw gets no card**: no site id (a place typed by hand and
 * never published has no mark anywhere), a row this device does not hold, or a row with no
 * position.
 *
 * **A dive opens the map focused on itself** (`platform/showOnMap.ts`): its site's mark,
 * selected, with the place's sheet up. The map is pushed over this dive's own page, so a link
 * back to it from the map goes back. Every dive is drawn (#40), so there is no other case.
 *
 * **"Can the map show it" is asked of the map's own rule** (`focusTarget`, domain/mapFocus.ts),
 * with the same logbook and the site's own row, so the card and the map cannot disagree (#27's
 * second review). The row is read live by the screen (`useDiveSite`, one row by id), so the press
 * decides with what it already holds: an awaited read at the press could open the map over a page
 * the diver had already gone back from. Unlike the Site row's link (`Field.opens` above), which
 * trusts the id because the page it opens can say "not found" and a map cannot. A read that has not
 * answered yet, or failed, or still holds the dive's previous site, counts as a row that is not
 * there.
 */
function mapCardTarget(
  dive: Dive,
  logbook: readonly Dive[],
  site: DiveSite | null,
): { focus: MapFocus; point: MapPoint } | null {
  if (site === null) return null;
  const focus: MapFocus = { kind: 'dive', id: dive.id, overItsPage: true };
  const target = focusTarget(focus, { dives: logbook, sites: [site], centers: [] });
  if (target === null || target === 'pending') return null;
  return { focus, point: target.point };
}

/**
 * DESIGN.md §6's "Where" fields, under this screen's own cluster name "Site & centre" — with no
 * position since #39 (the site's is the map card's). `entry`/`salinity`/`waterBody` go through
 * format/display.ts's formatters rather than rendering the stored value directly —
 * "shore"/"salt"/"quarry" are the database's vocabulary, not the diver's.
 */
function whereFields(dive: Dive): Field[] {
  const fields: Field[] = [];
  if (dive.siteName !== null) {
    // **The link is the id's, never the snapshot's** (M3f, on M3c's own rule one column over).
    // §6 pairs `site_id` with a `site_name` snapshot; a site typed by hand and never published has
    // the snapshot and no id, so there is no row to open and the row stays exactly what it was —
    // text. That is the ordinary case rather than a fault: §2.3 only started publishing sites in
    // M2o, and every dive logged before it is one.
    fields.push({
      label: t('field.site'),
      value: dive.siteName,
      mono: false,
      opens: dive.siteId === null ? undefined : `/site/${dive.siteId}`,
    });
  }
  if (dive.centerName !== null) {
    // **The link is the id's, never the snapshot's** (M3c). §6 pairs `center_id` with a
    // `center_name` snapshot, and `Field.opens` above carries why a dive with only the snapshot
    // has nowhere to go: the centre was typed by hand and never published, which §2.3 makes the
    // ordinary case rather than a fault. The row is the same row either way.
    fields.push({
      label: t('field.centre'),
      value: dive.centerName,
      mono: false,
      opens: dive.centerId === null ? undefined : `/center/${dive.centerId}`,
    });
  }
  // Entry and water body are tiles since issue #6 (`conditionTiles` below); salinity has no shape
  // to draw (§0.6) and stays a row. No GPS row: a dive has no position of its own since #39, and
  // its site's is the map card's.
  const salinity = formatSalinity(dive.salinity);
  if (salinity !== null) fields.push({ label: t('field.salinity'), value: salinity, mono: false });
  return fields;
}

/**
 * DESIGN.md §6's "Profile & conditions" fields, minus max/avg depth and duration, which
 * this screen groups into its own "Depth & duration" cluster instead. Water temp, air
 * temp and the visibility distance go through `formatTemperature`/`formatDepth` (that
 * distance takes the same m/ft pair a depth does, at the same precision);
 * waves/current/surge go through `formatWaves`/`formatCurrent`/`formatSurge`, which read the
 * 0–3 scale back in the same words the form's chips offer it in (§0.6, M1h) — and which fall
 * back to the bare number for a value outside the scale, since DESIGN.md §10 keeps these
 * columns unclamped and a row that vanished would hide what the dive actually holds.
 *
 * **Two visibility rows, and they carry two different labels on purpose.** §10 keeps the
 * judgement (high · average · low) and the estimate in metres as two encodings of one
 * subject, the scale being the primary; so the scale takes the plain word a diver uses and
 * the number is named for what it actually is. Two rows both reading "Visibility" would be
 * unreadable in a column and indistinguishable to a screen reader.
 */
function conditionsFields(dive: Dive, units: UnitSystem): Field[] {
  const fields: Field[] = [];
  const waterTemp = formatTemperature(dive.waterTempC, units);
  if (waterTemp !== null) fields.push({ label: t('field.waterTemp'), value: waterTemp, mono: true });
  const airTemp = formatTemperature(dive.airTempC, units);
  if (airTemp !== null) fields.push({ label: t('field.airTemp'), value: airTemp, mono: true });
  // The visibility scale, waves, current, surge and weather are tiles since issue #6
  // (`conditionTiles` below); the distance is a figure, not a level, and stays a row.
  const visibilityDistance = formatDepth(dive.visibilityM, units);
  if (visibilityDistance !== null) {
    fields.push({ label: t('field.visibilityDistance'), value: visibilityDistance, mono: true });
  }
  return fields;
}

/**
 * **The conditions as tiles** (issue #6, the canvas's whole *Dive detail*, 2026-11-17): each the
 * value's drawing, the value in words, and the field's name. The canvas's order: where you went in
 * and what water it was, then the day (weather, waves, visibility, current, surge), then the suit,
 * which carries its thickness on its own tile (the owner's call). Each only when the dive holds it.
 *
 * The words come from the same formatters the rows used, so a level out of range still reads as
 * the number it is (§10 keeps these columns unclamped) — with no drawing, since there is none for
 * it (`conditionIconFor`). Exported for tests.
 */
export function conditionTiles(dive: Dive): ConditionTile[] {
  const tiles: ConditionTile[] = [];
  const add = (key: IconField, value: string | null, label: string, raw: string | number | null, extra?: string) => {
    if (value === null) return;
    tiles.push({ key, icon: conditionIconFor(key, raw), value, label, ...(extra !== undefined ? { extra } : {}) });
  };
  add('entry', formatEntry(dive.entry), t('field.entry'), dive.entry);
  add('waterBody', formatWaterBody(dive.waterBody), t('field.waterBody'), dive.waterBody);
  add('weather', formatWeather(dive.weather), t('field.weather'), dive.weather);
  add('waves', formatWaves(dive.waves), t('field.waves'), dive.waves);
  add('visibility', formatVisibility(dive.visibility), t('field.visibility'), dive.visibility);
  add('current', formatCurrent(dive.current), t('field.current'), dive.current);
  add('surge', formatSurge(dive.surge), t('field.surge'), dive.surge);
  // The thickness joins the suit's tile only when there is a suit; on its own it stays a row
  // (`equipmentFields`), so it is never lost and never said twice.
  add('suit', formatSuit(dive.suit), t('field.suit'), dive.suit, formatSuitThickness(dive.suitThicknessMm) ?? undefined);
  return tiles;
}

/**
 * **What this dive included** (#63) as tiles: the known features in the vocabulary's order, each its
 * drawing and its word, no caption (the cluster's heading says what they are). A token this build
 * does not know (`cavern`) is kept on the dive and never drawn. A member is the word it holds
 * (`wordsOf`, as for a place's sets): a synced `wreck ` is the wreck. Exported for tests.
 */
export function featureTiles(dive: Dive): ConditionTile[] {
  const held = new Set<string>(wordsOf(dive.features));
  const tiles: ConditionTile[] = [];
  for (const token of DIVE_FEATURE_VALUES) {
    if (!held.has(token)) continue;
    const value = formatFeature(token);
    if (value !== null) tiles.push({ key: token, icon: conditionIconFor('feature', token), value });
  }
  return tiles;
}

/** Whether the dive was a training dive: a synced ` training` is Training (`wordsOf`). */
function isTraining(dive: Dive): boolean {
  return wordsOf(dive.features).includes('training');
}

/**
 * The Course and Instructor rows of *On this dive*: only with `training` held, as the form saves
 * them, so a course left on a dive that is no longer training is not shown. The guide is the
 * instructor here and leaves *Equipment & people* (`equipmentFields`).
 */
function trainingFields(dive: Dive): Field[] {
  if (!isTraining(dive)) return [];
  const fields: Field[] = [];
  if (dive.course !== null) fields.push({ label: t('field.course'), value: dive.course, mono: false });
  if (dive.guide !== null) fields.push({ label: t('field.instructor'), value: dive.guide, mono: false });
  return fields;
}

/**
 * **The gear the dive took** (#58) as tiles: each of the diver's own items the dive's `gear` names,
 * in `compareGear`'s order, its type's drawing and its name, no caption (the cluster's heading says
 * what they are). `resolveGear` is the reader that skips what the dive may hold from another client
 * (a number, a blank, an unknown or deleted id) and keeps a retired item, which was real on the day.
 * Exported for tests.
 */
export function gearTiles(dive: Dive, items: readonly GearItem[]): ConditionTile[] {
  return resolveGear(dive.gear, items).map((item) => ({ key: item.id, icon: gearIcon(item.type), value: gearLabel(item) }));
}

/**
 * DESIGN.md §6's "Equipment & people" fields: the rows under the gear tiles that lead the cluster.
 *
 * No row lists the dive's gear: M1h's accessory row went with its word set when #58 replaced
 * that set with the diver's own items, drawn as `gearTiles`.
 *
 * The weighting is two rows, not one — the kilos and the judgement — for the reason §10
 * gives: "6 kg" means nothing on its own, and "6 kg, and I was over" is the fact a diver
 * actually uses.
 */
function equipmentFields(dive: Dive, units: UnitSystem): Field[] {
  const fields: Field[] = [];
  // The suit is a tile since issue #6 and carries its thickness there; a thickness recorded without
  // a suit has no tile to join and stays a row (`conditionTiles`).
  const thickness = formatSuitThickness(dive.suitThicknessMm);
  if (thickness !== null && formatSuit(dive.suit) === null) {
    fields.push({ label: t('field.suitThickness'), value: thickness, mono: true });
  }
  const weights = formatWeight(dive.weightsKg, units);
  if (weights !== null) fields.push({ label: t('field.weights'), value: weights, mono: true });
  const weightsFeel = formatWeightsFeel(dive.weightsFeel);
  if (weightsFeel !== null) fields.push({ label: t('field.weighting'), value: weightsFeel, mono: false });
  if (dive.buddy !== null) fields.push({ label: t('field.buddy'), value: dive.buddy, mono: false });
  // With training the guide is the instructor and sits in *On this dive* (`trainingFields`).
  if (dive.guide !== null && !isTraining(dive)) {
    fields.push({ label: t('field.guide'), value: dive.guide, mono: false });
  }
  return fields;
}

/**
 * One cluster of the dive's gas: the cylinders that stand behind it (one back-gas cylinder or a
 * twinset, a sidemount pair, or one stage/deco/bailout cylinder) as the canvas's compact rows
 * (#44): *Cylinder*, *Gas*, N₂ and *MOD* where the mix has them, then *Pressure* start → end.
 * Replaces the per-field rows (Material, Size, O₂, He, Start, End, Used): the name, the mix and
 * the pressure pair say all of them, and *Used* was arithmetic the pair already shows.
 *
 * A sidemount pair is two stored cylinders but one cluster: one *Cylinders* row (*2 × AL80 ·
 * Sidemount*), the mix from the left one, and a pressure row per side. The cylinder row is muted
 * and carries `≈` and *assumed* when `sizeBasis` says the app filled the size in, and reads *Not
 * specified* (muted) when the diver said they would rather not.
 *
 * MOD is computed per cluster from its own `o2Pct` — never once for the dive. DESIGN.md §10:
 * "MOD is per cylinder, and there is no single 'dive MOD'." Read from derived.ts, so it carries
 * `=` (M1c task 5, §0.6). N₂ shows wherever `nitrogenPct` has an answer except on air (O₂ 21,
 * helium blank or 0), where it would only restate *Air*; it reads a blank helium as none.
 */
function cylinderFields(group: readonly Tank[], units: UnitSystem): Field[] {
  const first = group[0];
  if (first === undefined) return [];
  const fields: Field[] = [];

  const rig = formatRig(group, units);
  const cylinderLabel = group.length > 1 || first.configuration === 'twinset' ? t('field.cylinders') : t('field.cylinder');
  // Any assumed cylinder makes the row an assumption; *Not specified* only when every one is.
  const anyAssumed = group.some((tank) => tank.sizeBasis === 'assumed');
  if (rig !== null) {
    fields.push({
      label: cylinderLabel,
      value: rig,
      mono: false,
      ...(anyAssumed ? { mark: '≈' as const, caption: t('field.assumed'), muted: true } : {}),
    });
  } else if (group.every((tank) => tank.sizeBasis === 'not_specified')) {
    fields.push({ label: cylinderLabel, value: t('field.notSpecified'), mono: false, muted: true });
  }

  // One Gas, N₂ and MOD per cluster when every cylinder in it holds the same mix; otherwise one
  // of each per side, named by its role so a mixed pair never reads as one gas.
  const sameMix = group.every((tank) => tank.o2Pct === first.o2Pct && tank.hePct === first.hePct);
  const mixed = sameMix ? [first] : group;
  mixed.forEach((tank, index) => {
    const side = sameMix ? '' : `${METADATA_SEPARATOR}${formatTankRole(tank.role, index)}`;
    const mix = formatGasMix(tank.o2Pct, tank.hePct);
    if (mix !== null) fields.push({ label: `${t('field.gas')}${side}`, value: mix, mono: false });
    // N₂ where the mix makes it worth reading — nitrox, trimix, O₂ 0 % — and never on air, where
    // 79 % says nothing the *Air* beside it has not (the owner's call on #44's PR).
    const n2 =
      gasKind(tank.o2Pct, tank.hePct) === 'air' ? null : formatPercent(nitrogenPct(tank.o2Pct, tank.hePct));
    if (n2 !== null) {
      const label = `${N2_LABEL}${side}`;
      fields.push({ label, value: n2, mono: true, mark: '=', info: () => explain('n2', label, n2Working(tank)) });
    }
    const tankMod = formatDepth(mod(tank.o2Pct), units);
    if (tankMod !== null) {
      const label = `${t('field.mod')}${side}`;
      fields.push({ label, value: tankMod, mono: true, mark: '=', info: () => explain('mod', label, modWorking(tank, units)) });
    }
  });

  if (group.length > 1) {
    group.forEach((tank, index) => {
      const pressure = formatPressureRange(tank.startBar, tank.endBar, units);
      if (pressure !== null) fields.push({ label: formatTankRole(tank.role, index), value: pressure, mono: true });
    });
  } else {
    const pressure = formatPressureRange(first.startBar, first.endBar, units);
    if (pressure !== null) fields.push({ label: t('field.pressure'), value: pressure, mono: true });
  }
  return fields;
}

/**
 * The dive's cylinders as clusters, in the order the diver carries them: every back-gas cylinder
 * (`isBackGas`: back, left, right, or the first with no role) forms one group where the first of
 * them stands, and each other cylinder is a group of its own, headed by its role. The heading is
 * null when the back gas is the only group — the rows are then the whole story and a heading
 * would only repeat *Gas & cylinders*. A lone group that is not the back gas keeps its heading
 * (R13), so a dive stored with only a deco never reads as breathed on that deco alone. A group
 * with no rows to show is dropped, heading and all.
 */
function cylinderGroups(
  tanks: readonly Tank[],
  units: UnitSystem,
): { key: number; heading: string | null; fields: Field[] }[] {
  type Group = { key: number; heading: string; tanks: Tank[]; back: boolean };
  const groups: Group[] = [];
  let back: Group | null = null;
  tanks.forEach((tank, index) => {
    if (isBackGas(tank, index)) {
      if (back === null) {
        back = { key: index, heading: formatTankRole('back', 0), tanks: [], back: true };
        groups.push(back);
      }
      back.tanks.push(tank);
    } else {
      const heading = formatTankRole(tank.role, index);
      groups.push({ key: index, heading, tanks: [tank], back: false });
    }
  });
  return groups
    .map((group) => ({
      key: group.key,
      heading: groups.length > 1 || !group.back ? group.heading : null,
      fields: cylinderFields(group.tanks, units),
    }))
    .filter((group) => group.fields.length > 0);
}

/**
 * The chronologically previous dive, for `surfaceIntervalMin` — or `undefined` when there
 * isn't one (the oldest dive in the logbook). Every dive counts since issue #40: a dive written
 * ahead is an ordinary dive with fewer fields, and one with no time or duration simply yields
 * no interval.
 *
 * `useDives()` hands back every live dive newest-date-first (db/dives.ts's `toDives`), so the
 * dive that happened immediately BEFORE `dive` sits at the NEXT index, not the previous one:
 * `dives[i + 1]`, not `dives[i - 1]`. Getting this backwards would silently pair `dive` with the
 * dive that came after it instead of before it — the same reversed-order shape diveNumber.ts's
 * docblock names as the milestone's recurring mistake ("a logbook rendering dives numbered #2,
 * #1, #3").
 *
 * If the index direction above were ever wrong regardless, `surfaceIntervalMin`'s own
 * `interval >= 0` guard (derived.ts) is a second, independent line of defence: a reversed
 * index here can only ever hand it a "previous" dive that is chronologically AFTER
 * `dive`, and the guard rejects that for every pair whose date or time actually orders
 * them (see derived.test.ts's "transposed pair" case for a pinned example) — so the
 * failure mode stays a silently ABSENT surface-interval row, never a wrong-but-plausible
 * number.
 *
 * It does NOT reject a same-date, same-time pair — that is not a gap in the guard, it is
 * the guard being right. `compareDiveOrder`'s date and time tiers tie in that case, which
 * means the two dives carry no recorded chronology for any index direction to get right or
 * wrong; the 0-minute interval `surfaceIntervalMin` then returns is the truthful reading of
 * that, not a mis-pairing let through.
 */
function previousDive(dives: Dive[], dive: Dive): Dive | undefined {
  const index = dives.findIndex((d) => d.id === dive.id);
  return index === -1 ? undefined : dives[index + 1];
}

/**
 * The hero's mono sub-line, e.g. "22 Aug 2026 · 09:15 · Ponorka" — when and with whom, under the
 * site (issue #3, the owner's design canvas). The dive number used to lead this line and is a
 * line of its own above the site now, as it is in a dive row; the time in took its place, because
 * a date and a time are one fact about when the dive was.
 *
 * The time is `dive.timeIn` as the diver entered it, never `timeOut`'s computed figure: this line
 * carries no `=` mark, so it may only say what was typed.
 *
 * The centre is dropped when the heading above is ALREADY showing it: `diveSiteLabel` falls back to
 * the centre for a dive with no site name, so on that dive "Aqua" would otherwise appear twice, one
 * line apart. That case is recognised by comparing against the label itself rather than by
 * re-deriving "siteName is null" — the label's rule has one owner.
 *
 * Time and centre are independently omitted when absent — filtered out before joining, never an
 * empty segment or a stray separator. `formatDiveDate` never returns null (`date` is the one field
 * §6 never allows to be absent), so a dive with nothing else recorded still gets a one-part line.
 */
function heroSubline(dive: Dive): string {
  const centre = diveSiteLabel(dive) === dive.centerName ? null : dive.centerName;
  return [formatDiveDate(dive.date), dive.timeIn, centre]
    .filter((part): part is string => part !== null)
    .join(METADATA_SEPARATOR);
}

interface DiveDetailScreenProps {
  /** Overrides the route's own `id` param — see this file's top docblock. Absent (the real
   * `/dive/[id]` route) falls back to `useLocalSearchParams()`, exactly as before this prop
   * existed. */
  id?: string;
  /** Hides BackButton when `false`. Defaults to `true`, so the routed case is unaffected;
   * DivesScreen.tsx passes `false` for its embedded, side-by-side instance. See this file's
   * top docblock for why that instance has nothing for the control to go back to. */
  showBackButton?: boolean;
  /**
   * What happens after a successful delete (M1d task 7). Defaults to `backToDives` — the
   * routed case, where this screen sits on top of the list and the deleted dive must not be
   * left on screen.
   *
   * The wide (tablet) layout needs the other answer for the same reason `showBackButton`
   * exists: there is nothing to navigate away from, the list is already beside this pane,
   * and `router.back()` would leave the Dives screen entirely. DivesScreen.tsx passes a
   * callback that opens the next dive instead, rather than leaving the pane on "Dive not found."
   */
  onDeleted?: () => void;
  /**
   * Where *‹ Back* goes. `backToDives` for a page that was pushed; the Dives screen passes its own
   * when a window stopped being wide and the dive beside its list became the page (#143): nothing
   * was pushed then, and back is the list lying under it.
   */
  onBack?: () => void;
  /** Whether the Dives list stands beside this page and takes its width from it (#143). */
  besideList?: boolean;
}

/** The detail, and the one explanation sheet its computed rows open (#46). */
export default function DiveDetailScreen(props: DiveDetailScreenProps = {}) {
  const scheme: ColorScheme = resolveScheme(useColorScheme());
  return (
    <InfoSheetProvider scheme={scheme}>
      <DiveDetailScreenBody {...props} />
    </InfoSheetProvider>
  );
}

function DiveDetailScreenBody({
  id: idProp,
  showBackButton = true,
  onDeleted = backToDives,
  onBack = backToDives,
  besideList = false,
}: DiveDetailScreenProps) {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme: ColorScheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  // How far down this screen's content begins, read off the device (`screenTopInset`,
  // theme/styles.ts — the app's one owner of that rule) rather than baked into the sheet.
  // Read here even when embedded in the wide layout's detail pane: the same provider answers
  // both, so this root and the list column beside it land on one line.
  //
  // The back control moves down ~14 pt on an island phone as a result. That is the
  // correction, not a regression: this container used to START inside the safe area, and the
  // control's own 48 dp tap floor (§0.5) absorbed enough of the difference to disguise it.
  const insets = useSafeAreaInsets();
  const layout = useWindowLayout();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const routeId = Array.isArray(params.id) ? params.id[0] : params.id;
  const id = idProp ?? routeId;
  // `resolved` is read alongside the list because `dives` alone cannot say whether it has been
  // read yet — see the not-found branch below, and `DiveListState.resolved` for the mechanism.
  const { dives, numbers, resolved } = useDives();
  // The diver's own gear, which the dive's gear ids resolve against (#58). Only `items` is used: a
  // read that has not answered, or failed, is `[]` and draws no tiles, with the rows beside them
  // unchanged — the detail never says "none" for a field that was not recorded.
  const { items: gearItems } = useGearItems();
  // The diver's units (§3), read here rather than taken as a prop even on the wide layout,
  // where DivesScreen renders this component directly: it is a preference, not something
  // the embedding screen decides, and a prop would be a second place that could disagree
  // with the rows beside it. Its own hook, never a field on `useDives()` — see
  // db/useUnitSystem.ts for why those two reads stay apart.
  const units = useUnitSystem();
  // §0.4's series for the card below. Keyed on the ROUTE's id rather than on `dive.id`,
  // because the dive itself is not found until after the list has been searched and the
  // not-found branch has had its chance to return — and a hook may not sit after a
  // conditional return, the same constraint the two state declarations below record. The
  // empty string covers the render where neither an `id` prop nor a route param has arrived:
  // no row can match it, so the read answers `samples: null` and the card draws nothing,
  // which is exactly what that render should show anyway.
  const { samples, resolved: samplesResolved, error: samplesError } = useDiveSamples(id ?? '');
  // *Add profile from a file* is offered only once the read has said this dive has no profile:
  // `samples: null` also means "not read yet" and "the read failed" (#25, spec §1).
  const hasNoProfile = samplesResolved && samplesError === undefined && samples === null;
  // Both halves of DESIGN.md §10's in-flight guard, for the same reason DiveFormScreen's
  // save carries them: `deletingRef` is what actually turns a second confirmation away
  // (written and read synchronously), and `deleting` is only how that is SHOWN, a render
  // flag that by definition lags a render behind. Declared before the not-found return
  // below, because a hook may not sit after a conditional return.
  const deletingRef = useRef(false);
  const [deleting, setDeleting] = useState(false);
  // Non-null only while a delete has failed and not yet been retried. A failed LOCAL write
  // is shown to the diver (§10: "A local save failure is shown to the diver") — the dive is
  // still here, and silently leaving it on screen as though nothing had been asked for
  // would be indistinguishable from a dead control.
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Whether the record's actions are open (issue #3). Declared with the others above the
  // not-found return, for the same reason they are.
  // With what to run once it has finished leaving, on iOS (`useActionsSheet`).
  const sheet = useActionsSheet();
  // *Add profile from a file* in flight — picking, reading or checking (#25). A ref, written and
  // read synchronously, for the reason `deletingRef` is one: a second press must be turned away
  // before the first has rendered anything.
  const addingRef = useRef(false);

  const dive = dives.find((d) => d.id === id);
  // The dive's site, read live for its *Show on map* card (see `mapCardTarget`): a dive's place is
  // its site since #39. Above the not-found return, as every hook here is.
  const { site, resolved: siteRead } = useDiveSiteRead(dive?.siteId ?? null);
  const shown = useSitePicture(site?.pictures);
  const { fontScale } = useWindowDimensions();

  // **The dive waits for its site's row** (#267), which says whether a picture opens the page: drawn without it first,
  // the whole page would drop by the picture's height a moment later.
  if (dive === undefined || (dive.siteId !== null && !siteRead)) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        {showBackButton && (
          <View style={styles.pageColumn}>
            <BackButton styles={styles} onPress={onBack} />
          </View>
        )}
        <View style={styles.centerFill}>
          {/* **The sentence waits for an answer; the frame does not** (M1f). `useDives()` hands
              back an empty list on the renders before its query returns, which is why this
              branch is reached for a dive that exists — and "Dive not found." is then a claim
              about the database that nothing has yet asked the database. Said for a frame every
              time this screen opened, and correct only by accident: it was followed by the dive
              itself. M2 is what makes it dangerous rather than merely wrong — sync makes the
              first read slower, and §7's tombstones make "deleted on another device" a real
              answer, so the same sentence becomes plausible exactly when it is still a guess.

              What is drawn instead is this screen's frame with nothing in the middle of it,
              which is the honest render for "no answer yet": the way out above is rendered on
              BOTH branches and in both states (§0.6 — "a form with no visible way out was
              shipped once and only found by using the app"), and nothing moves when the sentence
              or the dive arrives under it. */}
          {resolved && dive === undefined && <WhyNoDive styles={styles} id={id ?? ''} />}
        </View>
      </View>
    );
  }

  // Soft, never hard (DESIGN.md §6): `softDeleteDive` writes the `deleted_at` tombstone
  // M2's sync needs to propagate the deletion, and every read already filters on it
  // (`liveDives`), so the dive disappears from the list and from numbering — every dive
  // above it renumbers, which is correct, because dive numbers are computed and never
  // stored (§2.5).
  const runDelete = async () => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    setDeleteError(null);
    try {
      await softDeleteDive(db, dive.id);
      onDeleted();
    } catch {
      setDeleteError(deleteErrorMessage());
    } finally {
      // Released on both paths, so a failed delete leaves a control the diver can press
      // again rather than one that silently stopped working.
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  // A confirmation drawn by the platform, not by this app (M1d task 7, amendment C). That
  // is what resolves the tension with §0.1: the app's own surfaces stay monochrome, and the
  // danger signal belongs to OS chrome — the same way the keyboard's colours do — so the
  // sheet's own action stays ink. Confirmation is not optional for this one: it is the only
  // action in the app that removes something.
  //
  // `platform/confirmDestructive.ts` owns *which* chrome: the platform `Alert` and its
  // `style: 'destructive'` button on a device, the browser's own dialog on web. This screen
  // states the question and what to do with the answer, and nothing about where it is drawn.
  //
  // Asked from the sheet (issue #3) and answered over it: the sheet closes on a yes, and a no
  // leaves it open, one Cancel from the dive, which is where the diver was.
  const confirmDelete = () => {
    confirmDestructive({
      title: deleteTitle(),
      body: deleteBody(),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => {
        sheet.hide();
        void runDelete();
      },
    });
  };

  // The sheet's own handshake is `useActionsSheet`'s: `closeThen` runs *Add profile*'s picker only
  // once the sheet has gone, since the system picker is presented from whatever is on top.
  const closeSheetThen = sheet.closeThen;

  // **Add profile from a file** (#25, spec §1): one file, read and checked BEFORE anything opens,
  // so every refusal is an alert over this dive that writes nothing. Backing out of the picker is
  // no refusal and says nothing. A file whose bytes fail to arrive (`pickImportFile` rejects) is
  // one this app could not read, and says so; the identity check reads only the local database,
  // and its failure lands in the same sentence, which is still true — nothing was saved.
  const formats = importerLabels().join(', ');
  const couldNotRead = () =>
    notify({ title: t('addProfile.unreadableTitle'), body: t('addProfile.unreadableBody'), okLabel: t('common.ok') });
  const addProfileFromFile = async () => {
    if (addingRef.current) return;
    addingRef.current = true;
    try {
      const picked = await pickImportFile();
      if (picked === 'cancelled') return;
      if (picked === 'unavailable') {
        notify({ title: t('detail.addProfile'), body: t('settings.importUnavailable'), okLabel: t('common.ok') });
        return;
      }
      const read = readImportFile(picked.bytes);
      if (read.kind === 'unrecognised') {
        notify({ title: t('addProfile.notExportTitle'), body: t('addProfile.notExportBody', { formats }), okLabel: t('common.ok') });
        return;
      }
      if (read.kind === 'unreadable') {
        couldNotRead();
        return;
      }
      // Read in full and well-formed, but not one dive: say so, never "damaged".
      if (read.kind === 'notOne') {
        notify(
          read.count === 0
            ? { title: t('addProfile.noDiveTitle'), body: t('addProfile.noDiveBody'), okLabel: t('common.ok') }
            : {
                title: t('addProfile.severalTitle', { count: read.count }),
                body: t('addProfile.severalBody'),
                okLabel: t('common.ok'),
              },
        );
        return;
      }
      const check = await checkIdentity(db, dive.id, read.source, read.imported.importId);
      if (!check.ok) {
        // The dive already holding the file is named from this screen's own logbook
        // (`attachRefusal.ts`, the one owner of how a refusal names and opens it).
        notifyAttachRefusalIn(check.refusal, { dives, numbers });
        return;
      }
      openAddProfile({
        diveId: dive.id,
        source: read.source,
        label: read.label,
        fileName: picked.name,
        imported: read.imported,
        same: check.same,
      });
    } catch {
      couldNotRead();
    } finally {
      addingRef.current = false;
    }
  };

  const timeOutValue = timeOut(dive.timeIn, dive.durationMin);
  const previous = previousDive(dives, dive);
  const surfaceInterval = previous === undefined ? null : formatSurfaceInterval(surfaceIntervalMin(previous, dive));

  // Hero (§0.6, M1c task 5; issue #3). `number` comes from `useDives()`'s own map — the one
  // DiveRow.tsx reads — never recomputed here: a second numbering path is a second place the
  // number shown here could disagree with the one the list showed for the same dive. Every dive
  // is numbered since #40; a dive the read has not numbered has no number line in the hero.
  const number = numbers.get(dive.id);
  const heroSub = heroSubline(dive);
  const recordTitle = t('detail.recordTitle', { number: number ?? '—' });
  // What the dive is still missing, for the card at the head of the content (#40); nothing when
  // it is finished, outside the 30-day window, or the list has not answered.
  const missing = missingBasics(dive, dives, todayCalendarDate());
  const recordMeta = [diveSiteLabel(dive), formatDiveDate(dive.date)].join(METADATA_SEPARATOR);
  // The map card's place and its two numbers — the site's (#39). See `mapCardTarget` for when the
  // card is drawn at all.
  const mapTarget = mapCardTarget(dive, dives, site);
  const coordinates = mapTarget === null ? null : formatCoordinates(mapTarget.point.latitude, mapTarget.point.longitude);

  const maxDepth = formatDepth(dive.maxDepthM, units);
  const avgDepth = formatDepth(dive.avgDepthM, units);
  const duration = formatDuration(dive.durationMin);
  const showDepthDuration = maxDepth !== null || avgDepth !== null || duration !== null;

  const where = whereFields(dive);
  const conditions = conditionsFields(dive, units);
  const tiles = conditionTiles(dive);
  const showConditions = tiles.length > 0 || conditions.length > 0;
  const included = featureTiles(dive);
  const training = trainingFields(dive);
  const showOnThisDive = included.length > 0 || training.length > 0;
  const altitudeM = site?.altitudeM;
  const altitude =
    typeof altitudeM === 'number' && altitudeM >= ALTITUDE_DIVING_FROM_M ? formatAltitude(altitudeM, units) : null;
  const siteFirst = dive.siteName !== null;
  const altitudeRow =
    altitude === null ? null : (
      <View style={styles.detailRow}>
        <View style={styles.detailLabelLed}>
          <FigureGlyph figure="altitude" scheme={scheme} />
          <Text style={styles.detailLabel}>{t('field.altitude')}</Text>
        </View>
        <Text style={styles.detailValue}>{altitude}</Text>
      </View>
    );
  const gear = gearTiles(dive, gearItems);
  const equipment = equipmentFields(dive, units);

  // Both take `units` since M3, and this screen is the reason the fix could not stop at the
  // Stats tab: these two rows sit one above the other, so converting the RMV alone would have
  // put `2382 l` directly above a `0.65 cu ft/min` — one cluster reporting the same gas in two
  // systems, which is worse than the defect it half-fixed. `format/units.ts` carries why free
  // gas converts where a cylinder's water capacity (`formatVolume`, in `cylinderFields` above)
  // does not.
  const gasUsed = formatGasUsed(gasUsedLitres(dive.tanks), units);
  const rmvValue = formatRmv(rmv(dive), units);
  // No dive-level MOD here — DESIGN.md §10: "MOD is per cylinder, and there is no single
  // 'dive MOD'." Each cylinder cluster computes its own inside cylinderFields above, from that tank's own
  // o2Pct; a multi-gas dive has as many MODs as it has distinct mixes, and picking one
  // (M1b read tanks[0] only) silently hid the rest.
  //
  // Tank rows and the two summary rows above are all formatted before this decides whether
  // the cluster shows at all. Every other cluster on this screen already gates on computed
  // presence (where.length, showDepthDuration, conditions.length, hasNotes below); this one
  // used to be the exception, gating on raw `dive.tanks.length > 0` instead — safe only
  // while every tank field rendered unconditionally. Now that non-finite fields correctly
  // disappear (Important #1), a tank whose only recorded fields were non-finite would
  // otherwise leave this heading standing over zero rows, the same "heading with nothing
  // under it" shape this screen's own "omits a cluster heading entirely..." test already
  // guards for its siblings.
  const tankGroups = cylinderGroups(dive.tanks, units);
  const showGasCluster = gasUsed !== null || rmvValue !== null || tankGroups.length > 0;
  // `≈` where any cylinder that contributed to gas used had its size assumed (#44), else `=`.
  const gasMark = usesAssumedSize(dive.tanks) ? '≈' : '=';
  // Where an assumed size came from, said as the form's caption says it (#44, #46).
  const siteCountry = countryName(site?.country ?? null);
  const assumedSource = siteCountry === null ? t('form.usualSize') : t('form.usualIn', { country: siteCountry });

  const rating = formatRating(dive.rating);
  const hasNotes = dive.title !== null || dive.notes !== null || rating !== null;

  // §7's row, and the whole of its rule: the device where the export named one, the importer's
  // own label where it did not, and nothing at all where the dive was typed in by hand or came
  // from a source this build's registry does not know. Deliberately NOT marked computed (§0.6):
  // that mark means "read from domain/derived.ts", and a device name is a stored fact, not
  // something this app worked out — writing `= Suunto D5` would claim otherwise.
  //
  // A blank `importDevice` reads as absent, exactly like a null one, so `??` alone is not
  // enough: today's only writer (the Suunto importer) normalises a blank name to null before it
  // ever reaches the database, but this column also arrives by sync — a row written by a future
  // client version, or by a second importer that forgot to normalise, lands in this same column
  // with this screen as its reader. Closed here, where the reading happens, rather than trusted
  // to every writer that will ever touch it.
  //
  // `trim()` and `||`, not a comparison against `''`: a name of nothing but spaces is as blank
  // as an empty one and would render the label over an invisible value, which is the very thing
  // this line exists to prevent. Trimmed before the test rather than only for it, so the row
  // never shows a name with the whitespace some export padded it with.
  const importDevice = dive.importDevice?.trim() || null;
  const importedFrom = importDevice ?? (dive.importSource === null ? null : importerLabelFor(dive.importSource));

  /**
   * **The page's groups, in the order one column draws them**, each with the column it stands in when
   * there is room for two (#143): what the dive was like on the left, its figures on the right. The
   * order within a column is the order here, so the two layouts cannot say different things.
   */
  const groups: readonly ClusterPlace[] = [
    // **The conditions come first since issue #6**, as the canvas's whole *Dive detail* draws them:
    // the tiles straight under the map and profile cards, then the rows the tiles do not cover (the
    // temperatures and the visibility distance).
    {
      key: 'onThisDive',
      side: 'left',
      shown: showOnThisDive,
      draw: (first) => (
        <Cluster title={t('group.onThisDive')} styles={styles} first={first}>
          <ConditionTiles tiles={included} scheme={scheme} />
          {training.map((f) => (
            <Row key={f.label} {...f} styles={styles} scheme={scheme} />
          ))}
        </Cluster>
      ),
    },
    {
      key: 'conditions',
      side: 'left',
      shown: showConditions,
      draw: (first) => (
        <Cluster title={t('group.conditions')} styles={styles} first={first}>
          <ConditionTiles tiles={tiles} scheme={scheme} />
          {conditions.map((f) => (
            <Row key={f.label} {...f} styles={styles} scheme={scheme} />
          ))}
        </Cluster>
      ),
    },
    // The one cluster that always renders (Date is never null, §6).
    {
      key: 'dateTime',
      side: 'right',
      shown: true,
      draw: (first) => (
        <Cluster title={t('group.dateTime')} styles={styles} first={first}>
          <Row label={t('field.date')} value={formatDiveDate(dive.date)} mono styles={styles} scheme={scheme} />
          {dive.timeIn !== null && <Row label={t('field.timeIn')} value={dive.timeIn} mono styles={styles} scheme={scheme} />}
          {timeOutValue !== null && (
            <Row
              label={t('field.timeOut')}
              value={timeOutValue}
              mono
              mark="="
              info={() => explain('timeOut', t('field.timeOut'), timeOutWorking(dive))}
              styles={styles}
              scheme={scheme}
            />
          )}
          {surfaceInterval !== null && (
            <Row
              label={t('field.surfaceInterval')}
              value={surfaceInterval}
              mono
              mark="="
              info={() =>
                previous === undefined
                  ? null
                  : explain(
                      'surfaceInterval',
                      t('field.surfaceInterval'),
                      surfaceIntervalWorking(previous, numbers.get(previous.id) ?? null, dive),
                    )
              }
              styles={styles}
              scheme={scheme}
            />
          )}
        </Cluster>
      ),
    },
    {
      key: 'siteCentre',
      side: 'left',
      shown: (where.length > 0 || altitudeRow !== null),
      draw: (first) => (
        <Cluster title={t('group.siteCentre')} styles={styles} first={first}>
          {where.map((f, index) => (
            <Fragment key={f.label}>
              <Row {...f} styles={styles} scheme={scheme} />
              {/* The site's altitude right after *Site*: a figure of the place, with its glyph and
                  no band colour (§0.1), and not computed, so no `=`. */}
              {index === 0 && siteFirst && altitudeRow}
            </Fragment>
          ))}
          {!siteFirst && altitudeRow}
        </Cluster>
      ),
    },
    {
      key: 'depthDuration',
      side: 'right',
      shown: showDepthDuration,
      draw: (first) => (
        <Cluster title={t('group.depthDuration')} styles={styles} first={first}>
          {/* Issue #6's figure glyphs lead the two depths, in the label's muted ink: which
              depth a coloured number is, said with a drawing as well as a word (§0.6). */}
          {maxDepth !== null && (
            <View style={styles.detailRow}>
              <View style={styles.detailLabelLed}>
                <DepthGlyph depth="max" scheme={scheme} />
                <Text style={styles.detailLabel}>{t('field.maxDepth')}</Text>
              </View>
              <DepthValue metres={dive.maxDepthM} scheme={scheme} units={units} />
            </View>
          )}
          {avgDepth !== null && (
            <View style={styles.detailRow}>
              <View style={styles.detailLabelLed}>
                <DepthGlyph depth="avg" scheme={scheme} />
                <Text style={styles.detailLabel}>{t('field.avgDepth')}</Text>
              </View>
              <DepthValue metres={dive.avgDepthM} scheme={scheme} units={units} />
            </View>
          )}
          {duration !== null && <Row label={t('field.duration')} value={duration} mono styles={styles} scheme={scheme} />}
        </Cluster>
      ),
    },
    {
      key: 'gas',
      side: 'right',
      shown: showGasCluster,
      draw: (first) => (
        <Cluster title={t('group.gas')} styles={styles} first={first}>
          {gasUsed !== null && (
            <Row
              label={t('field.gasUsed')}
              value={gasUsed}
              mono
              mark={gasMark}
              info={() => explain('gasUsed', t('field.gasUsed'), gasUsedWorking(dive.tanks, units, assumedSource))}
              styles={styles}
              scheme={scheme}
            />
          )}
          {rmvValue !== null && (
            <Row
              label={t('field.rmv')}
              value={rmvValue}
              mono
              mark={gasMark}
              info={() => explain('rmv', t('field.rmv'), rmvWorking(dive, units, assumedSource))}
              styles={styles}
              scheme={scheme}
            />
          )}
          {tankGroups.map(({ key, heading, fields }) => (
            <View key={key}>
              {heading !== null && <Text style={styles.detailTankTitle}>{heading}</Text>}
              {fields.map((f) => (
                <Row key={f.label} {...f} styles={styles} scheme={scheme} />
              ))}
            </View>
          ))}
        </Cluster>
      ),
    },
    // The gear leads the cluster as tiles (#58), then the rows; it shows with either.
    {
      key: 'people',
      side: 'right',
      shown: (gear.length > 0 || equipment.length > 0),
      draw: (first) => (
        <Cluster title={t('group.equipmentPeople')} styles={styles} first={first}>
          <ConditionTiles tiles={gear} scheme={scheme} />
          {equipment.map((f) => (
            <Row key={f.label} {...f} styles={styles} scheme={scheme} />
          ))}
        </Cluster>
      ),
    },
    {
      key: 'notes',
      side: 'left',
      shown: hasNotes,
      draw: (first) => (
        <Cluster title={t('group.notes')} styles={styles} first={first}>
          {dive.title !== null && <Row label={t('field.title')} value={dive.title} mono={false} styles={styles} scheme={scheme} />}
          {/* The rating as the drawn dots the dive list and the form already use (§0.6, issue
              #6, the owner's call), not "4 / 5". The dots say nothing to a screen reader, so the
              row announces the figure the text row used to show. */}
          {/* Only a value ON the scale is drawn: a stored 9 (§10 keeps the column unclamped)
              would otherwise be five filled dots standing in for a number that is not five,
              which `RatingDots` refuses, so it keeps its figure, as a wave level of 7 keeps
              its word. */}
          {rating !== null && dive.rating !== null && (RATING_VALUES as readonly number[]).includes(dive.rating) ? (
            <View style={styles.detailRow} accessible accessibilityLabel={t('field.labelValue', { label: t('field.rating'), value: rating })}>
              <Text style={styles.detailLabel}>{t('field.rating')}</Text>
              <RatingDots rating={dive.rating} scheme={scheme} />
            </View>
          ) : (
            rating !== null && <Row label={t('field.rating')} value={rating} mono styles={styles} scheme={scheme} />
          )}
          {dive.notes !== null && <Text style={styles.detailNotes}>{dive.notes}</Text>}
        </Cluster>
      ),
    },
  ];
  const shownGroups = groups.filter(({ shown }) => shown);
  const left = shownGroups.filter(({ side }) => side === 'left');
  const right = shownGroups.filter(({ side }) => side === 'right');
  // The right column is never empty (Date & time always draws); a left one with nothing in it is a
  // bare dive, which reads better as the one column it is.
  const two = fitsTwoColumns(layout, besideList) && left.length > 0;
  // The topmost group of a column stands flush under what is above it: a hero or a card closes on its
  // own air, the imported row does not, and a label pressed against a row's foot reads as that row's
  // caption.
  const clusters = (places: readonly ClusterPlace[]) =>
    places.map(({ key, draw }, index) => <Fragment key={key}>{draw(index === 0 && importedFrom === null)}</Fragment>);
  // The page's own measure, and wider when two columns stand in it.
  const measure = two ? styles.detailWide : undefined;
  const headWidth = Math.min(layout.pane - (besideList ? LIST_WIDTH : 0), PAGE_COLUMN);
  const under = depthUnderName({ name: diveSiteLabel(dive), depth: formatDepthParts(dive.maxDepthM, units), width: headWidth, fontScale });

  return (
    <>
      <PicturePage
        // #267: a dive shows its site's picture until divers can add their own.
        shown={shown}
        name={diveSiteLabel(dive)}
        scheme={scheme}
        // The way out and the dive's own actions, as one row above the hero. *Edit* and ⋯ are
        // rendered regardless of `showBackButton`: on the wide layout there is nothing to go
        // back TO, but editing or deleting the dive on screen is exactly as valid there.
        bar={({ scheme: barScheme, overPicture }) => (
          <DiveBar
            scheme={barScheme}
            overPicture={overPicture}
            measure={measure}
            onBack={showBackButton ? onBack : null}
            dive={dive}
            onMore={sheet.open}
            deleting={deleting}
          />
        )}
        scrollStyle={styles.detailScroll}
        contentStyle={[styles.pageColumn, measure]}
      >
        <View style={[styles.detailHero, under && styles.detailHeroStacked, shown !== null && styles.detailHeroUnderPicture]}>
          <View style={[styles.detailHeroMain, under && styles.detailHeroMainStacked]}>
            {number !== undefined && <Text style={styles.detailHeroNumber}>{`#${number}`}</Text>}
            {/* Unconditional, and `diveSiteLabel` rather than `dive.siteName`: this screen
                used to render a heading only `if (dive.siteName !== null)`, so a dive the
                list called "Unnamed site" opened on a page with no title at all. That rule
                has one owner now (format/display.ts), which always produces text — see its
                docblock for why it is not the same rule as `tripKeyOf`. */}
            <Text style={styles.detailHeroSite}>{diveSiteLabel(dive)}</Text>
            <Text style={styles.detailHeroSub}>{heroSub}</Text>
          </View>
          <DepthValue metres={dive.maxDepthM} scheme={scheme} units={units} variant="hero" />
        </View>

        <View style={styles.detailContent}>
          {/* A delete that failed, at the top of the content where the diver is looking — the
              sheet that asked closed when they said yes. */}
          {deleteError !== null && (
            <View style={styles.detailDeleteError}>
              <Text style={styles.detailDeleteErrorText}>{deleteError}</Text>
            </View>
          )}

          {/* *Fill in what's missing* (#40), first in the content: the next thing to do with an
              unfinished dive, above even *Show on map*. */}
          {missing.length > 0 && (
            <FillInCard
              styles={styles}
              scheme={scheme}
              missing={missing}
              onPress={() => router.push(fillDiveHref(dive.id))}
            />
          )}

          {/* "Show on map" (issue #3), directly under the hero where the canvas draws it. */}
          {mapTarget !== null && coordinates !== null && (
            <MapCard
              styles={styles}
              scheme={scheme}
              coordinates={coordinates}
              onPress={() => showOnMap(mapTarget.focus, mapTarget.point, diveSiteLabel(dive))}
            />
          )}

          {/* §0.4's card, in the space that rule reserved for it — between the hero and the
              first cluster, with nothing above it moved by its arriving. It is handed the series
              and draws nothing at all without one; this screen never asks whether it will (see
              this file's docblock). */}
          <DepthProfile dive={dive} samples={samples} scheme={scheme} units={units} />

          {/* §7's provenance, beneath the card and independent of it: a computer can export a
              dive it recorded no profile for, and this row is a fact about the dive either
              way. A plain value row — no chevron (§0.6), nothing to press; the canvas draws one
              and opens the source, and there is no page for a source to open. */}
          {importedFrom !== null && (
            <Row label={t('field.importedFrom')} value={importedFrom} mono={false} styles={styles} scheme={scheme} />
          )}

          {/* **The groups, in one column or two** (#143): the same ones either way, `groups` above. */}
          {two ? (
            <View style={styles.detailColumns}>
              {[left, right].map((side) => (
                <View key={side[0]?.side} style={styles.detailColumn}>
                  {clusters(side)}
                </View>
              ))}
            </View>
          ) : (
            clusters(shownGroups)
          )}
        </View>
      </PicturePage>
      <ActionsSheet
        scheme={scheme}
        visible={sheet.visible}
        title={recordTitle}
        meta={recordMeta}
        actions={[
          // **The record's actions** (issue #3; `ActionsSheet` has the sheet, `recordSheet` in
          // theme/styles.ts the canvas's geometry and why the destructive act is never coloured).
          // The canvas draws three. *Duplicate as new dive* was cut in M1e (§10 — carry-over already
          // prefills the next dive from the last) and *Export this dive · UDDF* is on §9's
          // post-release shelf, so neither is drawn: a sheet offering an act the app cannot do is
          // worse than a short sheet. *Delete dive* is always here, last: the palette cannot warn
          // you, so the one act that removes something takes two deliberate presses and the
          // platform's confirmation rather than one press at the foot of a scroll. The confirmation
          // is raised OVER the sheet and the sheet closes only once it is answered yes; *Add
          // profile* goes the other way — the sheet closes first and the picker opens once it has
          // gone (`onDismiss`; `closeSheetThen` says why).
          //
          // **Above Delete, *Add profile from a file*** (#25), only while the dive has no profile
          // (spec §1: replacing one is not in v1). Its meta line names the formats from the import
          // registry, so a second importer names itself here as it does in Settings.
          ...(hasNoProfile
            ? [
                {
                  key: 'addProfile',
                  label: t('detail.addProfile'),
                  meta: t('detail.addProfileMeta', { formats: importerLabels().join(', ') }),
                  glyph: ADD_PROFILE_GLYPH,
                  onPress: () => closeSheetThen(() => void addProfileFromFile()),
                },
              ]
            : []),
          {
            key: 'delete',
            label: t('detail.deleteLabel'),
            meta: t('detail.deleteCost'),
            glyph: DELETE_DIVE_GLYPH,
            onPress: confirmDelete,
          },
        ]}
        onClose={sheet.close}
        onDismiss={sheet.dismissed}
      />
    </>
  );
}
