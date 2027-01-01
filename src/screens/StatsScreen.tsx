import { Fragment, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DepthBandChart } from '../components/DepthBandChart';
import { RmvSparkline } from '../components/RmvSparkline';
import { useDives } from '../db/useDives';
import { logbookUnreadable } from '../domain/logbook';
import { fitsTwoColumns, useWindowLayout } from '../hooks/useWideLayout';
import { t, useT } from '../i18n';
import { useDiveSites } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { todayCalendarDate } from '../domain/datetime';
import {
  averageDepth,
  countryRows,
  currency,
  depthBandCounts,
  diveYears,
  divesIn,
  firstDiveDate,
  logbookStats,
  rmvTrend,
  sitesVisited,
  type CountryRow,
  type StatsPeriod,
} from '../domain/logbookStats';
import {
  countryName,
  formatCountryRest,
  formatDepthParts,
  formatNoCountry,
  formatNoMaxDepth,
  formatRmv,
  formatRmvTrend,
  formatRmvWindow,
  formatStatsLine,
  formatTimeUnderwaterParts,
  NO_FIGURE,
  NON_BREAKING_SPACE,
} from '../format/display';
import { type UnitSystem } from '../format/units';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { useLargeText, useStyles } from '../theme/useStyles';

/* **Why this screen draws an em dash where the rest of the app omits.**
 *
 * §0.6 draws the line: *"A figure with nothing behind it is omitted, not drawn as an em dash —
 * the dash belongs to a labelled row that is drawn whether or not it holds a value."* The Dives
 * header line omits, because it has no labels; the dive detail omits too, and correctly,
 * because **its** row set varies per dive — a dive that recorded no water temperature is a dive
 * with nothing to say about water temperature, and a dangling "Max depth" label with nothing
 * beside it has shipped here once already.
 *
 * This screen is the other kind. It has exactly one subject — the logbook, or one year of it —
 * and a fixed inventory of figures about it: six tiles and the Gas rows, each a label that is
 * drawn whether or not it holds a value. A tile that vanished would be indistinguishable from
 * the app having dropped it: a diver looking for "Avg depth" would find the label missing and
 * have no way to tell "nothing recorded" from "this screen forgot". The dash says which, in the
 * one place §0.6 sanctions it, and the tiles stay in the same grid at the same size however
 * empty a logbook or a year is.
 *
 * One tile can state *nothing at all* for a moment, which is not the same as a dash: Countries,
 * until the catalogue has answered (§10, M1f — see the screen's own docblock).
 *
 * The mark itself is `NO_FIGURE` (format/display.ts) since M3's profile scrub gave it a second
 * caller — see its docblock there for why a screen stopped being the right home for it. */

/**
 * **What this screen says when the logbook has no dives in it.**
 *
 * §0.6 takes the first-run screen seriously enough to make the empty logbook the place the
 * depth palette is taught, and §1 forbids blocking; this screen is the second thing a new diver
 * meets and it has nothing to count. It could draw its whole inventory as dashes, and that was
 * rejected: a grid of dashes is a reproach, and the honest thing to say is not "nothing" but
 * "log a dive and this fills itself in". So the sentence stands alone — no line under the
 * title, no chips (a choice between two empty views), no tiles. Every dive counts (#40), so
 * there is one way to have nothing: no dives at all.
 *
 * It does not name the `+`, deliberately: it is on the Dives tab and this screen has no capsule of
 * its own (see the screen's own docblock), so a sentence pointing at a control that is not on
 * screen would be worse than one that simply says what is missing.
 */
export function nothingLoggedMessage(): string {
  return t('stats.nothingLogged');
}

/**
 * **Why no country is listed**, said in the country section in place of the list rather than
 * left as a mystery that never resolves.
 *
 * Every other empty figure on this screen is a diver's own omission — they did not write down a
 * duration — and needs no explanation. This one is **structural**: §2.3 gives a country exactly
 * one path onto a dive (`site_id` → the catalogue row's own `country`, derived from that row's
 * pin and from nothing else), sites are new as of M2o, and a site created out of signal has
 * `null` by design. So the ordinary state of this section for a while is nothing to list on a
 * logbook full of real dives in real countries, and a diver has no way to guess why.
 *
 * It says where the figure comes from and how one gets there, and stops: it does not scold, and
 * the act it names is the diver's to take or not. Once at least one country is known the list
 * is drawn instead, and the dives it leaves out are counted under it (`formatNoCountry`).
 */
export function countriesUnknownNote(): string {
  return t('stats.countriesUnknown');
}

/**
 * **§3's refresher nudge** — *"currency (days since your last dive, refresher nudge after 6
 * months)"*. `REFRESHER_AFTER_DAYS` (domain/logbookStats.ts) decides when; this is what it says.
 *
 * A suggestion, not a warning. §1's never-shame-the-form stance is about a diver's data and
 * this is about their diving, where the temptation to scold is stronger and the app has even
 * less standing: a diver out of the water for six months may have been ill, pregnant, or broke.
 * So it states the fact, offers the thing most agencies would offer, and does not say "you
 * should" — and it is a caption under the line that counts the days rather than a banner,
 * because §0.6 gives a sentence about a figure the slot under that figure.
 */
export function refresherMessage(): string {
  return t('stats.refresher');
}

/* What a failed logbook read says is `logbookUnreadable` (db/useDives.ts) now, and this is
 * the note M3a left here being discharged. It read: "the same sentence the Dives list, the
 * search screen and the Map tab each say for the same failure — and therefore a **fourth
 * literal copy** of it, which §4.1 would rather see given one owner… the four are one sentence
 * and are now four edits away from disagreeing." They had already disagreed: this copy spelled
 * the apostrophe `’` and the other three `'`, so the four were not one sentence when the note
 * was written. The owner is the hook whose `error` all four dispatch on. */

/**
 * One Gas counter: a label at the leading edge, its figure trailing, and §0.6's hairline on the
 * row's top edge.
 *
 * **The row is `formField`/`formFieldRow`/`formFieldLabel` — the form's own, read directly**,
 * exactly as Settings reads them and for the reason Settings records: §0.6 already has one
 * definition of "a field is a row, not a box", and the Gas group is a column of that same
 * object with a figure where an input would be. The board kept these rows as they were when the
 * logbook's figures above them became tiles (#4): a tile is one figure about the period, a Gas row
 * is one figure about the last dives with gas, and the two shapes say so.
 *
 * `value` is `string | null` because every formatter in `format/display.ts` answers null for a
 * figure with nothing behind it, and this is the one place that decides what null looks like
 * (`NO_FIGURE`) — so no caller has to remember, and no two rows can disagree.
 *
 * **`shape` is the row's optional middle**, and it is a slot rather than a second component
 * (M3d): the RMV sparkline is *a shape beside a number*, so it goes in the row that already
 * carries the label and the figure — between them, so the figure keeps the trailing slot every
 * other row's does and the column still lines up. One row carries one today.
 */
function Counter({
  label,
  value,
  shape = null,
  styles,
}: {
  label: string;
  value: string | null;
  shape?: ReactNode;
  styles: Styles;
}) {
  return (
    <View style={styles.formField}>
      <View style={styles.formFieldRow}>
        <Text style={styles.formFieldLabel}>{label}</Text>
        {shape}
        <Text style={styles.statsValue}>{value ?? NO_FIGURE}</Text>
      </View>
    </View>
  );
}

/** A named group of counters — §0.6's cluster label over its rows, the same object *Conditions*
 * and *Certifications* are on the screens that already draw one. The first row's own
 * top hairline is what separates the heading from it, which is why the heading carries only its
 * bottom padding (`statsSectionTitle`, theme/styles.ts). Gas is the one group left (#4). */
function Group({ title, styles, children }: { title: string; styles: Styles; children: ReactNode }) {
  return (
    <View>
      <Text style={styles.statsSectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

/** A sentence under a figure, or nothing — §0.6's "a field speaks next to the control it belongs
 * to", one level up, since these sentences are about a figure rather than about an input. Every
 * sentence on this screen is one of these, at one size (`statsCaption`), whichever figure it is
 * under: the refresher, the dives with no max depth, the countries, the RMV's window. */
function Note({ message, styles }: { message: string | null; styles: Styles }) {
  if (message === null) return null;
  return (
    <View style={styles.statsCaption}>
      <Text style={styles.statsCaptionText}>{message}</Text>
    </View>
  );
}

/** A tile's figure in the pieces it is set in: each value large, its unit — if it has one —
 * small and muted beside it (`96` `h` `12` `min`, `41.2` `m`). A count is one piece, no unit. */
type FigureParts = readonly { value: string; unit?: string }[];

/**
 * What a tile states: its figure; `null` for a figure with nothing behind it, which is the dash
 * (see the top of this file); or `'unanswered'` while what the figure is read from has not
 * answered yet, which draws the label alone (§10, M1f — a screen with no answer states none).
 */
type TileFigure = FigureParts | null | 'unanswered';

/** A count as a tile's figure — a bare number, as the board sets it. `0` is a figure (Sites). */
function countFigure(count: number): FigureParts {
  return [{ value: String(count) }];
}

/** One value and its unit (a depth) as a tile's figure, or the dash when the formatter has none. */
function oneFigure(parts: { value: string; unit: string } | null): FigureParts | null {
  return parts === null ? null : [parts];
}

/**
 * **One tile**: a label over a figure, on `surface` (board b4, the canvas's screen 13).
 *
 * **Ink, whatever the figure is** — the Deepest and Avg depth tiles included, though both are
 * real depths and §0.1 makes colour encode depth. Each is an aggregate over the dives of a
 * period, and §10 has ruled twice that no single band is true of a set (M1l's summary line,
 * which states the same three figures the first tiles do, and M2n's map pins). The canvas colours
 * them; this is a recorded departure (§10, #4).
 *
 * The figure is one `Text` with its units nested in it, so it reads, wraps and is spoken as one
 * figure; the tile is one accessibility element, so a screen reader hears the label and the
 * figure together rather than as two stops.
 */
function Tile({ label, figure, styles }: { label: string; figure: TileFigure; styles: Styles }) {
  const largeText = useLargeText();
  return (
    <View style={styles.statsTile} accessible>
      <Text style={styles.statsTileLabel}>{label}</Text>
      {figure === 'unanswered' ? null : (
        <Text style={styles.statsTileFigure}>
          {figure === null
            ? NO_FIGURE
            : figure.map((part, index) => {
                // The space between two parts (`96 h · 12 min`) is set in the unit's own small
                // face, closing the unit before it: in the figure's mono 20 it reads as a gap
                // twice the board's. Non-breaking either way, so a figure never splits; at a large
                // text size `127 h` and `12 min` may part, or one of them would break (#261).
                const last = index === figure.length - 1;
                const afterUnit = index > 0 && figure[index - 1]?.unit !== undefined;
                return (
                  <Fragment key={index}>
                    {index === 0 || afterUnit ? part.value : `${NON_BREAKING_SPACE}${part.value}`}
                    {part.unit === undefined ? null : (
                      <Text style={styles.statsTileUnit}>
                        {`${NON_BREAKING_SPACE}${part.unit}${last ? '' : largeText ? ' ' : NON_BREAKING_SPACE}`}
                      </Text>
                    )}
                  </Fragment>
                );
              })}
        </Text>
      )}
    </View>
  );
}

/**
 * **The period chips** — *All time*, then a chip for every year with a dive, newest first
 * (`diveYears`).
 *
 * **All time stays put; only the years scroll** (board b4, strip 3: *"All time never scrolls
 * away"*). It is the chip the screen opens on and the one way back from any year, so it sits at
 * the leading edge of the content column and the years run beside it in a row of their own that
 * scrolls sideways when there are more than the width holds — a diver thirty years into the
 * logbook never has to swipe back to find it.
 *
 * A chip is §0.5's 48 dp target around a 36 pill (`statsChip` / `statsChipPill`), the day
 * strip's and the picker's split; the chosen one is inverted ink, the rest `surface` with muted
 * words — monochrome, because §0.1 spends no colour on a control. Each is a button that says
 * whether it is the chosen one, so a screen reader hears the choice as well as the words.
 *
 * Years are plain digits. A year never has a chip without a dive in it, so no chip opens an
 * empty view.
 */
function PeriodChips({
  years,
  period,
  onChoose,
  styles,
}: {
  years: readonly number[];
  period: StatsPeriod;
  onChoose: (period: StatsPeriod) => void;
  styles: Styles;
}) {
  const chip = (option: StatsPeriod) => {
    const chosen = option === period;
    return (
      <Pressable
        key={String(option)}
        style={styles.statsChip}
        onPress={() => onChoose(option)}
        accessibilityRole="button"
        accessibilityState={{ selected: chosen }}
      >
        {/* The pill inside the 48 pt box answers the finger (#5): a chosen chip is the inverted
            thing and dims; an unchosen one is `surface` itself, so it fills `border` as a card does. */}
        {(state) => (
          <View style={pressedStyle(styles, chosen ? 'dim' : 'card', [styles.statsChipPill, chosen && styles.statsChipPillChosen])(state)}>
            <Text style={[styles.statsChipLabel, chosen && styles.statsChipLabelChosen]}>
              {option === 'all' ? t('stats.allTime') : String(option)}
            </Text>
          </View>
        )}
      </Pressable>
    );
  };
  return (
    <View style={styles.statsChipRow}>
      {chip('all')}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.statsChipYears}
        contentContainerStyle={styles.statsChipYearsContent}
      >
        {years.map(chip)}
      </ScrollView>
    </View>
  );
}

/**
 * **Dives by country** — a row per country, most dives first (`countryRows`' own order), each
 * the app's name for the country, its count in ink and `dives · deepest 41.2 m` muted beside it.
 *
 * **The rows open nothing** (the owner's call, #4): this is a read of where the logbook has been,
 * and there is no country page for a row to lead to. So a row is a `View`, not a control.
 *
 * With no country known the list is replaced by `countriesUnknownNote` — the section stays,
 * because the label is what says the screen looked; with some known, the dives the list leaves
 * out are counted under its last row (`formatNoCountry`), after a closing hairline, as the board
 * draws it. A name the table does not hold falls back to the code itself rather than to nothing.
 */
function CountryList({
  rows,
  unknown,
  system,
  styles,
}: {
  rows: readonly CountryRow[];
  unknown: number;
  system: UnitSystem;
  styles: Styles;
}) {
  return (
    <View>
      <Text style={styles.statsSectionLabelCountries}>{t('stats.byCountry')}</Text>
      {rows.length === 0 ? (
        <Note message={countriesUnknownNote()} styles={styles} />
      ) : (
        <>
          {rows.map((row) => (
            <View key={row.code} style={styles.statsCountryRow} accessible>
              <Text style={styles.statsCountryName}>{countryName(row.code) ?? row.code}</Text>
              <Text style={styles.statsCountryCount}>
                {String(row.dives)}
                <Text style={styles.statsCountryRest}>{` ${formatCountryRest(row, system)}`}</Text>
              </Text>
            </View>
          ))}
          {unknown > 0 ? (
            <>
              <View style={styles.statsCountryRule} />
              <Note message={formatNoCountry(unknown)} styles={styles} />
            </>
          ) : null}
        </>
      )}
    </View>
  );
}

/**
 * **The Stats tab** (DESIGN.md §3): *"total dives, hours underwater, deepest dive; countries and
 * sites visited; RMV trend; currency (days since your last dive, refresher nudge after 6
 * months); charts later, counters first"* — drawn since #4 as the canvas's screen 13 (board b4):
 * a line under the title, the period chips, six tiles, a count per depth band, the countries,
 * and Gas at the end.
 *
 * Lives outside `src/app/` like every other screen, because expo-router sweeps that tree as
 * routes and a test file in it would ship to a diver's phone; `src/app/(tabs)/stats.tsx` is the
 * one-line re-export that puts it in the bar.
 *
 * ── What this screen owns, and what it hands over ─────────────────────────────────────────
 *
 * It owns the branches, the order of the sections and which period is shown, and nothing else.
 * Every number is `domain/logbookStats.ts`'s — the same module the Dives header asks for its
 * three figures, so "how many dives have I done" cannot mean two things on two screens (§4.1,
 * and the module's own docblock names that as the defect it exists to prevent). Every sentence
 * with a figure in it is `format/display.ts`'s. There is no `db.select()` here, no second
 * reading of anything, and no arithmetic: the expressions that look like decisions are about
 * what to *say* — which period is shown, whether the Countries tile is a figure, a dash or not
 * yet anything, and whether the country section is drawn — and each is stated where it is made.
 *
 * ── The period ────────────────────────────────────────────────────────────────────────────
 *
 * A year is a **filter over the dives** (`divesIn`), applied once, and every figure that
 * follows the chip reads that one list — so no tile can describe a different span from the tile
 * beside it, and *All time*'s first three tiles are the Dives header's three figures by
 * construction. Two things ignore the chip, and both are about recency rather than a span: the
 * line under the title (since when, and how long since the last dive) and Gas (the last dives
 * with gas, whenever they were).
 *
 * The choice lives while the screen does and is not stored (the owner's call, #4). **The shown
 * period is computed, not kept in step by an effect**: a chosen year that no longer has a dive
 * (its last one deleted while the screen is open) has no chip, and the very render that loses it
 * reads *All time*. An effect would reset it one render late, after a frame of tiles for a year
 * holding nothing.
 *
 * ── Counters, bars, and one shape ─────────────────────────────────────────────────────────
 *
 * §3 says *"charts later, counters first"*, and every figure here is still a counter: a tile is
 * a label and a number, and the depth bands are **counts** — each band's count stands at the end
 * of its row, and the bar beside it only shows that count against the busiest band's
 * (`DepthBandChart`). Nothing is plotted against time and nothing has an axis.
 *
 * The RMV row keeps M3d's sparkline — *a shape beside a number*, in the row that already holds
 * the label and the figure. A trend drawn as counters is a direction and a recent average, so it
 * is two rows plus a caption saying what "recent" covers; `rmvTrend` computes the pair and
 * `formatRmvTrend` says the direction. `RmvSparkline` (components/) owns the drawing and the
 * argument for it.
 *
 * ── The mark that is deliberately absent ──────────────────────────────────────────────────
 *
 * §0.6 marks a derived value with a muted `=`, "with no exception for arithmetic simple enough
 * to do in your head", and by the letter of it the RMV rows qualify — `rmv` is in
 * `domain/derived.ts`, which is the rule's own test. **No figure on this screen carries the
 * mark**, and that is a reading of the rule rather than a lapse from it. The mark exists so that
 * "a diver should never have to wonder which numbers came off their computer and which the app
 * worked out" — a distinction between the rows of *one screen*, where some values were typed and
 * others were not. On this screen nothing was typed: every figure is worked out, so the
 * distinction has no work to do, and marking the two gas rows would say the opposite of the
 * truth about every figure above them. Recorded here rather than decided quietly, because it is
 * §0.6's sentence being read against a screen it did not have when it was written.
 *
 * **Nor does `≈`** (#44). An RMV averaged over dives whose cylinder size the app assumed is an
 * estimate, and each of those dives says so on its own detail; this screen stays unmarked all
 * the same — the owner's call on #44's pull request, keeping Stats a read with no marks at all.
 *
 * ── No capsule, and colour only on the bars ───────────────────────────────────────────────
 *
 * The Dives and Map tabs float an `ActionCapsule` beside their titles because each has
 * something to do to its data — search it, add to it, switch its layer. This screen has
 * nothing: it is a read of a logbook that is written elsewhere, and choosing a period is a way of
 * reading it. So there is no capsule, the title takes the full content column with no trailing
 * cap, and §3's own note about the `+` moving into the capsule is untouched by that.
 *
 * **The depth bands are the one coloured thing**, each bar in its band's colour, because every
 * dive in a bar *is* in that band: §0.1 spends colour on depth, and here the colour is true of
 * the whole of what it paints. **Everything else is ink** — the tiles' Deepest and Avg depth
 * included (see `Tile`): an aggregate over a set of dives has no one band to be, as §10 has
 * ruled for M1l's summary line and M2n's map pins. The chips and the country rows are controls
 * and words, and take none.
 */
export default function StatsScreen() {
  // The subscription that repaints this screen when the diver changes the language (src/i18n).
  // A screen root is one of the two places that needs it: `LanguageSync` is a sibling in the
  // root layout, so nothing above this re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  // The diver's units (§3), read once here and passed into the formatters — depths follow the
  // diver, hours do not (`format/units.ts` is §4.1's owner of which quantities have a system at
  // all, and time is not one of them).
  const units = useUnitSystem();
  const insets = useSafeAreaInsets();
  const layout = useWindowLayout();
  // `resolved` alongside the list for the reason every screen in this app reads it: `dives`
  // alone cannot say whether the read has answered, and an unread logbook and an empty one are
  // the same `[]` (db/liveQuery.ts).
  const { dives, resolved, error } = useDives();
  // **The catalogue, and only for the countries.** A dive carries a `site_id`; the country lives
  // on the catalogue row that id names (§2.3, §6), so this is the only way to the figure at all.
  // Its own hook rather than a field on `useDives()`, exactly as the Map tab reads it: a failed
  // catalogue read must not take the diver's own totals off this screen. Its `resolved` gates
  // the country figures (§10, M1f); a failed read has answered, and reads as no country known.
  const catalogue = useDiveSites();
  // The chip the diver pressed. Not the period shown — see "The period" above, and `period`
  // below. Called before the branches, as a hook must be.
  const [chosen, setChosen] = useState<StatsPeriod>('all');
  // Every year with a dive — the chips, and the test of whether the chosen year still has one.
  const years = diveYears(dives);
  // **A year that lost its last dive stops being chosen for good**, not just for this render —
  // otherwise a dive landing in it again would silently switch the screen back to it. Reset
  // during render (as `useCurrentError` does, db/liveQuery.ts), and **before the branches**:
  // when that dive was the logbook's last, the empty branch below returns first, and a reset
  // placed after it would never run — the next dive logged in that year would reopen on it
  // (PR #137's review). Only once the read has answered: an unread logbook is not one that
  // lost its years.
  if (resolved && !error && chosen !== 'all' && !years.includes(chosen)) setChosen('all');

  const root = [styles.screen, { paddingTop: screenTopInset(insets.top) }];

  /**
   * The large title, drawn on every branch — this screen names itself in the same words, the
   * same treatment and the same place whether it is showing figures, a message or nothing yet,
   * exactly as `DivesScreen`'s and `MapScreen`'s do. It carries its own top clearance
   * (`statsHeading`), so it lands in the same place on the branches that draw no scroll.
   */
  // Asked before the branches: the title starts where the columns under it start, on the branches that
  // have none too, or it would move when the figures land (#143).
  const two = fitsTwoColumns(layout);
  const title = <Text style={[styles.statsHeading, two && styles.statsWide]}>{t('stats.title')}</Text>;

  if (error) {
    return (
      <View style={root}>
        {title}
        <View style={styles.centerFill}>
          <Text style={styles.messageText}>{logbookUnreadable()}</Text>
        </View>
      </View>
    );
  }

  // **A screen with no answer must not state one** (§10, M1f). `useDives()` hands back an empty
  // list on the renders before its query returns, and every figure below would read `0` or a
  // dash for those frames — a whole screen of confident falsehoods about a logbook nothing has
  // looked at yet, and the exact defect that rule was written for. The title alone, so nothing
  // moves when the figures land under it.
  if (!resolved) {
    return <View style={root}>{title}</View>;
  }

  // **Nothing to count** — see `nothingLoggedMessage`. Every dive counts (#40), so this is the
  // empty logbook.
  if (logbookStats(dives).dives === 0) {
    return (
      <View style={root}>
        {title}
        <View style={styles.centerFill}>
          <Text style={styles.messageText}>
            {nothingLoggedMessage()}
          </Text>
        </View>
      </View>
    );
  }

  // `todayCalendarDate()` reads the device's LOCAL calendar day (domain/datetime.ts, §4.1's
  // owner) — never `toISOString().slice(0, 10)`, which is the UTC day and told a diver in
  // Prague logging a night dive at 00:30 that it was yesterday. Read once per render and passed
  // in, so every function below stays a pure function of its arguments.
  const today = todayCalendarDate();

  // The period shown: the chosen year while it still has a dive, else All time. Computed, not
  // synced — see "The period" in the docblock above — so the render that resets `chosen` (at the
  // top) already shows All time.
  const period: StatsPeriod = chosen !== 'all' && years.includes(chosen) ? chosen : 'all';
  // The one filter. Everything from here to the country list reads `shown`.
  const shown = divesIn(dives, period);
  const figures = logbookStats(shown);
  const bands = depthBandCounts(shown);
  const countries = countryRows(shown, catalogue.sites, today);

  // **The country figures wait for the catalogue** (§10, M1f): until it has answered, the tile
  // states its label and nothing else, and the section is not drawn. After that a count is a
  // figure, and none known is a dash rather than `0` — `0` countries would read as "you have
  // dived in no countries", which is false of anyone with a dive; what the figure reports is
  // how many the app KNOWS (`countryRows`' own docblock carries the reasoning).
  const countriesTile: TileFigure = !catalogue.resolved
    ? 'unanswered'
    : countries.rows.length > 0
      ? countFigure(countries.rows.length)
      : null;
  // **A period in which no dive has happened yet** — a year holding only dives written ahead
  // (#40) — draws no country section at all: there is nowhere the diver has been for a list to
  // name, and the countries sentence would tell them to add sites their planned dives may
  // already have. Sites reads `0` and Countries a dash, as their tiles say of any such period.
  const countrySection = catalogue.resolved && (countries.rows.length > 0 || countries.unknown > 0);

  // Neither of these follows the chip (see "The period" above): both read every dive.
  const lastDive = currency(dives, today);
  const line = formatStatsLine(firstDiveDate(dives), lastDive === null ? null : lastDive.days);
  const trend = rmvTrend(dives, today);

  // **The sections, in one column or two** (#143): the tiles and the bands, then the countries and the
  // gas, beside them where the pane has room. The same elements either way.

  // §3's figures for the period, two to a row. The first three are the Dives header's
  // three — one owner, rendered twice, never computed twice (§4.1). A count is a figure
  // even at `0` (Sites, as `formatDiveCount` keeps `0 dives`): a period whose dives
  // name no place has been read, and nought is what it says.
  const tiles = (
    <View style={styles.statsTiles}>
      <View style={styles.statsTileRow}>
        <Tile label={t('stats.dives')} figure={countFigure(figures.dives)} styles={styles} />
        <Tile label={t('stats.underwater')} figure={formatTimeUnderwaterParts(figures.minutes)} styles={styles} />
      </View>
      <View style={styles.statsTileRow}>
        <Tile label={t('stats.deepest')} figure={oneFigure(formatDepthParts(figures.deepestM, units))} styles={styles} />
        <Tile
          label={t('stats.avgDepth')}
          figure={oneFigure(formatDepthParts(averageDepth(shown), units))}
          styles={styles}
        />
      </View>
      <View style={styles.statsTileRow}>
        <Tile label={t('stats.sites')} figure={countFigure(sitesVisited(shown, today))} styles={styles} />
        <Tile label={t('stats.countries')} figure={countriesTile} styles={styles} />
      </View>
    </View>
  );
  // Every dive in the period counts in a band, as it does in Deepest; the ones with no
  // max depth to place are said under the chart rather than drawn as a seventh bar.
  const bandChart = (
    <View>
      <Text style={styles.statsSectionLabel}>{t('stats.byBand')}</Text>
      <DepthBandChart counts={bands.counts} scheme={scheme} system={units} />
      <Note message={bands.unknown > 0 ? formatNoMaxDepth(bands.unknown) : null} styles={styles} />
    </View>
  );
  const countryList = countrySection ? (
    <CountryList rows={countries.rows} unknown={countries.unknown} system={units} styles={styles} />
  ) : null;
  // §3's "RMV trend", as counters: where it is now, and which way it moved. Both rows are
  // drawn whether or not there is a figure — an RMV needs an average depth, a duration
  // and a cylinder size together (§2.2 asks for none of them), so a dash here is the
  // ordinary state of a perfectly good logbook rather than a fault. It reads every dive
  // whatever the chip: it is the last dives with gas, not a span.
  //
  // Both figures take `units`, exactly as the depth tiles do — §3's promise that units
  // follow the diver had one hole in it and this was it, an RMV reading `l/min` on a
  // screen where every other figure had already converted (M3). The sparkline does not:
  // its bars are proportions of the tallest, and a proportion is the same number in both
  // systems.
  const gas = (
    <Group title={t('stats.groupGas')} styles={styles}>
      <Counter
        label={t('stats.rmv')}
        value={trend === null ? null : formatRmv(trend.recent, units)}
        // The dives it draws are the dives the number beside it is averaged over —
        // `rmvTrend`'s own window, handed over whole rather than re-selected here. A window
        // of its own would have been a drawing and a figure computed from two populations
        // under one caption, which is §4.1's defining defect with a picture attached;
        // `RmvSparkline` carries the rest of the reasoning, including why a dive with no RMV
        // is not a bar of no height.
        shape={
          trend === null ? null : <RmvSparkline values={trend.recentValues} scheme={scheme} system={units} />
        }
        styles={styles}
      />
      <Counter
        label={t('stats.trend')}
        value={trend === null ? null : formatRmvTrend(trend, units)}
        styles={styles}
      />
      {/* Only when there is a figure to qualify. An unstated window makes an RMV
          unreadable — five dives and fifty answer different questions — and a caption
          explaining the window of a dash would be explaining nothing. It counts the same
          array the bars are drawn from, so the sentence and the shape cannot disagree
          about how many dives this is. */}
      <Note
        message={trend === null ? null : formatRmvWindow(trend.recentValues.length)}
        styles={styles}
      />
    </Group>
  );
  return (
    <View style={root}>
      <ScrollView
        style={styles.statsScroll}
        // The last row's clearance is the device's, not a constant (`screenBottomInset`,
        // theme/styles.ts). This ScrollView is its root's only child, so it runs to the bottom
        // of the display and what it reports on a screen inside `(tabs)` already contains the
        // Liquid Glass bar — without it the last counter scrolls under the glass, which is the
        // defect that owner was written for, arriving on a third screen.
        contentContainerStyle={[styles.statsContent, two && styles.statsWide, { paddingBottom: screenBottomInset(insets.bottom) }]}
      >
        {/* The title, the period and its figures, set as one column with no gap of its own:
            the board's clearances between them live on their own styles (the line's, the chip
            row's, the tiles', the section labels'). */}
        <View>
          {title}

          {/* The whole logbook whatever the chip: since when, and how long since the last dive
              that has happened (§3's currency, moved here by the owner's pick 3 B on #4). Either
              half stands alone when the other is unknown — every dive dated ahead leaves no last
              dive, which `currency` refuses to read as "you dived in the future" (§10). */}
          {line === null ? null : <Text style={styles.statsLine}>{line}</Text>}
          <Note message={lastDive !== null && lastDive.refresher ? refresherMessage() : null} styles={styles} />

          <PeriodChips years={years} period={period} onChoose={setChosen} styles={styles} />

          {two ? (
            <View style={styles.statsColumns}>
              <View style={styles.statsLeft}>
                {tiles}
                {bandChart}
              </View>
              <View style={styles.statsRight}>
                {countryList}
                <View style={countryList === null ? styles.statsGasAlone : undefined}>{gas}</View>
              </View>
            </View>
          ) : (
            <>
              {tiles}
              {bandChart}
              {countryList}
            </>
          )}
        </View>

        {!two && gas}
      </ScrollView>
    </View>
  );
}
