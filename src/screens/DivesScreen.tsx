import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { router, useIsFocused, useNavigation } from 'expo-router';
import { Pressable, SectionList, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionCapsule, type CapsuleAction } from '../components/ActionCapsule';
import { DayStrip } from '../components/DayStrip';
import { coveredProps } from '../components/covered';
import { DiveRow } from '../components/DiveRow';
import { EmptyState } from '../components/EmptyState';
import { OutlinePill } from '../components/OutlinePill';
import { applyReorder, createReorderGate, ReorderControls, type ReorderGate } from '../components/ReorderControls';
import { TripHeader } from '../components/TripHeader';
import { syncEngine } from '../cloud/syncEngine';
import { offersAccount } from '../cloud/accountOffer';
import { keptLogbookRefused } from '../cloud/auth';
import { dismissSignInNotice, signInNoticeLines, useSignInNotice } from '../cloud/signInNotice';
import { exportAct, runExport } from '../cloud/logbookExport';
import { useAuthSession } from '../cloud/useAuthSession';
import { usePendingChanges } from '../cloud/usePendingChanges';
import { reorderDivesForDate } from '../db/dives';
import { dismissExportNotice, exportSaid, useExportReport } from '../db/exportNotice';
import { dismissImportNotice, importSaid, useImportNotice } from '../db/importNotice';
import { useLogbookAct } from '../db/logbookAct';
import { useDives } from '../db/useDives';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { logbookUnreadable } from '../domain/logbook';
import { chooseDive, keepChosen, shownDive, withoutDive, type ChosenDive } from '../domain/openDive';
import { useUnitSystem } from '../db/useUnitSystem';
import { logbookStats } from '../domain/logbookStats';
import { todayCalendarDate } from '../domain/datetime';
import { canReorder, groupIntoTrips, sameDateGroups } from '../domain/trips';
import { type Dive } from '../domain/types';
import { missingBasicsById } from '../domain/unfinished';
import {
  formatLogbookSummary,
  formatPendingChanges,
} from '../format/display';
import { useBackPress } from '../hooks/useDismiss';
import { useWindowLayout } from '../hooks/useWideLayout';
import { t, useT } from '../i18n';
import { onTabAgain } from '../navigation/tabAgain';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { makeStyles, screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import DiveDetailScreen from './DiveDetailScreen';

/**
 * One row of a section's `data`, after `toListEntries` below has decided which same-date
 * dives (`sameDateGroups`, domain/trips.ts) get a `DayStrip` (M1c task 6, DESIGN.md
 * §0.6), which of those get `ReorderControls` instead of plain `DiveRow`s, and which get
 * neither. A discriminated union rather than parallel arrays, so `renderItem` can never
 * pair a `strip` or a `reorderGroup` with the wrong group's dives.
 */
type ListEntry =
  | { kind: 'dive'; dive: Dive }
  | { kind: 'reorderGroup'; date: string; dives: Dive[] }
  | { kind: 'strip'; date: string; count: number };

/**
 * Splits `dives` (one section's worth, already in the screen's own order) into
 * `ListEntry` rows. A `sameDateGroups` run that `canReorder` (domain/trips.ts) says could
 * actually be hand-ordered gets a `strip` entry (DayStrip) ahead of its dives — §0.6:
 * "Hand-ordering lives on a day strip, not a row" — followed by either a `reorderGroup`
 * (when that run's date IS the screen's one `activeReorderDate`, so its rows show
 * arrows) or plain `dive` entries (when it is not, so the strip offers to switch modes
 * but the rows beneath still read exactly as any other day's do — depth visible, no
 * arrows). A run that fails `canReorder` gets plain `dive` entries and no strip at all:
 * `canReorder` gates the STRIP as much as the arrows, since offering a control on a day
 * that cannot actually reorder (`reorderDivesForDate` would report success while
 * changing nothing — ReorderControls.tsx's own `notAppliedMessage`) would be a control
 * that lies. This is the ONE place any of that is decided; `DayStrip`, `DiveRow` and
 * `ReorderControls` all just render whatever entry they are handed.
 */
function toListEntries(dives: Dive[], activeReorderDate: string | null): ListEntry[] {
  return sameDateGroups(dives).flatMap((group): ListEntry[] => {
    const date = group.at(0)?.date;
    // sameDateGroups never returns an empty group, and canReorder already
    // requires at least two dives to return true, so `date === undefined`
    // here is unreachable — but typed defensively (falls back to plain rows)
    // rather than asserted past, the same choice `dateRangeOf` (trips.ts)
    // makes for the same shape of "can't actually happen" gap.
    if (date === undefined || !canReorder(group)) {
      return group.map((dive): ListEntry => ({ kind: 'dive', dive }));
    }
    const strip: ListEntry = { kind: 'strip', date, count: group.length };
    const rows: ListEntry[] =
      date === activeReorderDate
        ? [{ kind: 'reorderGroup', date, dives: group }]
        : group.map((dive): ListEntry => ({ kind: 'dive', dive }));
    return [strip, ...rows];
  });
}

/** Stable across a reorder: keyed by the group's full, sorted id set rather
 * than e.g. its first dive's id, which can itself change after a move. */
function entryKey(entry: ListEntry): string {
  switch (entry.kind) {
    case 'dive':
      return entry.dive.id;
    case 'reorderGroup':
      return `reorder:${entry.date}:${[...entry.dives].map((d) => d.id).sort().join(',')}`;
    case 'strip':
      return `strip:${entry.date}`;
  }
}

/**
 * The Dives screen (DESIGN.md §3) — the app's front door. Rendered at route
 * `/` via a thin re-export in `src/app/index.tsx`; this file itself lives
 * outside expo-router's swept `src/app/` tree on purpose, so that this
 * module's colocated test isn't swept into the app bundle too.
 *
 * The read is `useDives()` and nothing else: no `db.select()` here, and no
 * re-sorting of what it returns. Task 1 split the dive read into
 * `useDives()`/`composeDives()` specifically so that no screen would ever
 * need its own query or comparator; `groupIntoTrips` and
 * `searchDives` below all operate on the order `useDives()` already hands
 * back rather than re-deriving it.
 *
 * Four states can look identical to a diver unless they're kept visibly
 * distinct, so each gets its own branch below: a failed read (`error` set)
 * is reported as a failure and must never fall through to "empty logbook";
 * a read that has not answered yet (`resolved` false, M1f) states nothing
 * at all, because an unread logbook and an empty one are the same `[]` and
 * "Log your first dive" was told to every diver on every launch;
 * a genuinely empty logbook (`dives.length === 0`) shows the "log your
 * first dive" prompt; and a non-empty logbook whose *search* matches
 * nothing says so on its own, with the search box left in place so a diver
 * who mistyped can fix it rather than being told they have no dives.
 *
 * A fourth, non-blocking state: `settingsError` (useDives.ts) means only the
 * `dives_before` *offset* — a display preference, not the dives themselves —
 * failed to load. Review task 7, Important #3: an earlier version folded this
 * into the same `error` as a failed dives read, so a diver's two perfectly
 * good logged dives rendered as nothing but the fatal failure message below —
 * "an empty logbook and a failed read must not look the same" failing again,
 * through a third door, and directly contradicting `composeDives`'s own
 * stated intent about degrading a corrupt offset gracefully rather than
 * hiding the dives over it. The dives still render; a banner in `listPane`
 * says the numbers may be off instead, so the diver is told something is
 * wrong rather than shown a plausible lie (numbering quietly restarting
 * from 1 with no signal anything failed).
 *
 * This screen's one write (M1b's hand-ordering, §2.5) still goes through the
 * same read-back-through-`useDives()` discipline: `handleReorder` calls
 * `reorderDivesForDate` but never touches its result to decide what this
 * screen shows next — the day's actual new order arrives back through
 * `useDives()`'s live query re-running, the one path everything else here
 * already uses. See `ReorderControls.tsx` for the rest of that mechanism.
 *
 * **Wide layout** (DESIGN.md §0.6, `useWideLayout.ts`): the list is a fixed-width column and the
 * open dive stands beside it (`domain/openDive.ts` says which). Both are in ONE tree for every
 * window (#143), and only their styles change, so turning an iPad keeps the list where it was
 * scrolled to and the dive as it was being read. The list (`listPane`, below) is the notices, the
 * section list with the large title at the head of its content, and the capsule floating beside
 * it, so the title is the COLUMN's and not the window's. The detail pane is `DiveDetailScreen`
 * itself, the exact component `/dive/[id]` renders, rather than a second view that redraws a
 * dive's fields a second way. `openDive` (below) is the one place that decides whether a press on
 * a row navigates or opens the dive beside the list; every caller — `DiveRow` and
 * `ReorderControls` alike — already goes through it, so neither had to learn about wide layouts.
 */

/**
 * The two glyphs the top-right capsule carries (DESIGN.md §3's note), as symbol names —
 * `symbolName` (components/symbolName.ts) owns the per-platform key each is requested by,
 * and this is only which symbol each slot shows.
 *
 * Both are **triggers that leave this screen**, and the capsule is therefore fixed: two
 * glyphs, always the same two, never showing a state of their own. Search opens
 * `/search`, which is where the field lives (SearchScreen.tsx — measured off iOS 26
 * Messages: the field belongs at the BOTTOM, on the keyboard, and only its trigger belongs
 * up here). The `+` opens the form. Neither ever swaps for an × or a Done, so the `+`
 * cannot move out from under a thumb that was reaching for it.
 */
// Exported for one reason, and it is not a screen concern: these are the app's own
// per-platform glyph names, and `symbolName.test.tsx` is where the `android` half — which is
// also the browser's half — is checked against a real Material name. Nothing under this
// screen's own suite can see it: `ActionCapsule` renders a real `SymbolView`, and
// `SymbolView.ios.tsx` overwrites `name` with `props.name.ios` before it reaches a host node,
// so a wrong or swapped Material name is green here and everywhere else. Kept as data rather
// than moved to a shared module: which glyph this screen shows is this screen's decision,
// and only the naming of it is `components/symbolName.ts`'s.
export const SEARCH_GLYPH = { ios: 'magnifyingglass', android: 'search' } as const;
export const LOG_DIVE_GLYPH = { ios: 'plus', android: 'add' } as const;

/**
 * What a diver reads when the sync **they asked for** could not run (§7.5's pull-to-refresh).
 *
 * §1 is why there is nothing like this for an automatic cycle: "sync failures never block
 * logging", and a boat losing signal is not news. A gesture is different — a diver who pulled
 * the list down and got nothing back has no way to tell a sync that found nothing from one
 * that never happened, and an app that answers a deliberate act with silence reads as broken.
 *
 * It says what is *safe* rather than what *failed*, which is the register `serverUnreachable`
 * (cloud/auth.ts) already sets for the same situation one screen over: the only thing at stake
 * is whether the account has the dives yet, and the answer is that nothing was lost. It names
 * no cause, because this screen cannot know one — the engine reports `failed` and deliberately
 * carries no server text (§9's Sentry, and `cloud/sync.ts`'s rule about error messages). Until #8
 * it still ended *try again when you're online*, which blamed the connection all the same; it now
 * says *later*.
 *
 * Exported so its test asserts the same string a diver reads. A function rather than a
 * constant since M3g, for the reason `unnamedSite` (format/display.ts) records: a constant's
 * value is fixed before any diver has chosen a language.
 */
export function syncFailedMessage(): string {
  return t('dives.syncFailed');
}

export default function DivesScreen() {
  const scheme = resolveScheme(useColorScheme());
  // §3's language. Read as a subscription rather than as a value (src/i18n): this screen's own
  // chrome and every figure `format/display.ts` hands it are worded from the active language,
  // and without this the list would keep yesterday's words after the setting changed.
  useT();
  // The diver's units (§3), read once here and threaded down exactly as `scheme` is — one
  // place per screen decides, and every component below stays a pure function of its props.
  const units = useUnitSystem();
  const styles = makeStyles(scheme);
  // `resolved` is read alongside the list because `dives` alone cannot say whether it has been
  // read yet — see the branch below the fatal one, and `DiveListState.resolved` for why the
  // signal is `updatedAt` rather than an empty `data`.
  const { dives, numbers, error, settingsError, resolved } = useDives();
  // Task 6's row sparkline map — its own hook (`useDiveSampleShapes.ts`'s own docblock says
  // why), read alongside `useDives()` exactly the way `useUnitSystem` is: `resolved`/`error`
  // are deliberately not read here, because a failed sample-series read must not blank this
  // screen the way a failed DIVES read does — a row with no entry in `shapes` renders exactly
  // as it does for the (still ordinary) case of a dive nothing was ever imported for.
  const { shapes } = useDiveSampleShapes();
  const { wide, rail } = useWindowLayout();
  /**
   * **Whether anyone is signed in, and it gates both of this screen's §7.5 additions.**
   *
   * Without it the pending line is nonsense on the app's most common device. Every local write
   * sets the dirty flag whether or not there is an account (`db/dirty.ts` — the flag is about
   * the row, not the diver), so a guest with 128 dives has 128 pending rows, for ever, and
   * would read "128 changes waiting to sync" under a title on a phone with nothing to sync
   * *to*. And pull-to-refresh is the Dives list's control, and a guest's list holds nothing a
   * cycle can bring: since #28 a signed-out cycle does run, but all it does is download the
   * community catalogue, which this screen does not show — so the gesture would spin and change
   * nothing in front of the diver. (Whether a guest should get some way to retry the catalogue
   * download — after an offline sign-out, say — is a design question, not this gate's.)
   *
   * `resolved` is deliberately not read: while the session read is still out, `session` is
   * null and both of these are simply absent, which is what they are on the far more likely
   * answer. Neither states anything, so there is nothing for a not-yet-answered branch to
   * withhold (`db/liveQuery.ts` is the owner of that distinction, and `usePendingChanges.ts`
   * records why it does not bind here either).
   */
  const authSession = useAuthSession();
  const signedIn = authSession.session !== null;
  // Issue #24: whether the empty logbook offers an account. `offersAccount` owns the rule — a
  // guest, on a build with a backend, once the session read has answered — and is asked of this
  // screen's ONE read above rather than of a second subscription of its own (§4.1; the review of
  // PR #52), so the pending line and the offer can never be answering two different reads.
  const offerAccount = offersAccount(authSession);
  // §7.5's "quiet indicator shows pending changes", live off the dirty flags
  // (cloud/usePendingChanges.ts). Read unconditionally — hooks are not optional — and turned
  // into a line, or into nothing, by `formatPendingChanges` below.
  const pending = usePendingChanges();
  // The device's own safe area, read for how far down this screen's content begins: this
  // screen's root (`root` below) and the list's own view, both through `screenTopInset` — the one
  // owner every screen in the app asks. The Dynamic Island is the whole reason — a static inset that clears a
  // notch does not clear an island, and there is no way for a scheme-only stylesheet to know
  // which one this phone has.
  const insets = useSafeAreaInsets();
  // Which dive stands open beside the list (`domain/openDive.ts`): null until a row is pressed, and
  // then the newest is. Asked against the list of every render, so a dive deleted here or on another
  // device gives way to its neighbour; a read that failed or has not answered is no list to ask.
  const [kept, setChosen] = useState<ChosenDive | null>(null);
  const order = useMemo(() => dives.map(({ id }) => id), [dives]);
  const chosen = resolved && error === undefined ? keepChosen(order, kept) : kept;
  // React's own pattern for state derived from a changed input, as `EmptyState`'s level is.
  if (chosen !== kept) setChosen(chosen);
  const openId = shownDive(order, chosen);
  // Set only when a reorder request could not fully take effect
  // (`applyReorder`'s ApplyReorderResult) — canReorder is meant to keep that
  // unreachable, but it is still handled: see ReorderControls.tsx's
  // notAppliedMessage docblock for why an unreachable branch that fails
  // silently is worth guarding anyway.
  const [reorderMessage, setReorderMessage] = useState<string | null>(null);
  // M1c task 6, DESIGN.md §0.6: which day (if any) is currently in hand-ordering mode —
  // a single date, not a Set, since only one `DayStrip` can be "on" at a time (toggling
  // a different day's strip just moves this to that day's date instead of adding a
  // second active one; toggling the active day's own strip sets this back to `null`).
  // `toListEntries` reads this to decide which qualifying date (if any) gets
  // `reorderGroup` rows instead of plain ones; `renderItem` below reads it a second time
  // to dim every row that is not part of that one active date.
  const [activeReorderDate, setActiveReorderDate] = useState<string | null>(null);
  // §7.5's fourth trigger. `refreshing` is the platform control's own spinner; `syncMessage`
  // is set only when a sync the diver ASKED for could not run (`syncFailedMessage` above) —
  // never by an automatic cycle, which reports itself through the pending line and nothing
  // else.
  const [refreshing, setRefreshing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  // What a sign-in from the account page did (#152, `cloud/signInNotice.ts`): the page closed at once,
  // so it is said here, the first time this list is in front of the diver, until it is pressed away.
  const signInNotice = useSignInNotice();
  const signInLines = signInNotice === null ? [] : signInNoticeLines(signInNotice);
  // What an import said when *Account & data* had been left before it answered (#163, the owner's
  // call of 15 Dec, `db/importNotice.ts`): the page's own sentences, here until pressed away.
  const importNotice = useImportNotice();
  // And what an export said once that page was no longer in front (#216, `db/exportNotice.ts`): a file
  // that is ready has a button here, which is off while any act on the logbook runs.
  const exportSaidLast = useExportReport();
  const runningAct = useLogbookAct();

  /**
   * Pull-to-refresh (§7.5). One cycle, through the app's one engine, so a pull made while a
   * foreground or save-triggered cycle is already running queues behind it rather than
   * racing it (`cloud/syncEngine.ts`).
   *
   * **Undefined when signed out**, which is what removes the control rather than disabling it:
   * a spinner that appears and then reports nothing is worse than a gesture the list does not
   * answer at all, and there is genuinely nothing for it to do.
   *
   * The spinner is cleared in a `finally` for the reason every busy flag in this app is: a
   * control that silently stopped working is the failure, not the failure it was reporting.
   * `engine.request()` does not reject — §1 — so the `finally` is belt to the engine's braces.
   */
  const refresh = async () => {
    setRefreshing(true);
    setSyncMessage(null);
    try {
      const outcome = await syncEngine.request();
      // `skipped` is deliberately silent and is unreachable from here anyway: this control does
      // not exist unless a session does. `stopped` is too: the download gave way to a sign-out or
      // a start over (#76). `synced` says nothing either — the list itself is the answer, redrawn
      // by `useDives`'s live query as rows land.
      if (outcome.kind === 'failed') setSyncMessage(syncFailedMessage());
      // #115: the session was another account's, and this phone keeps a logbook with changes the
      // first one has not sent, so the cycle ended it. A pull that signs the diver out must say
      // why; the account screen says it too, with the way out.
      if (outcome.kind === 'refused') setSyncMessage(keptLogbookRefused(outcome.previous, outcome.pending));
    } finally {
      setRefreshing(false);
    }
  };

  // Wide: stay on this screen and just show the pick in the detail pane — there is no
  // route to push to that would put both list and detail on screen at once. Narrow:
  // unchanged, a real push to /dive/[id]. Both DiveRow and ReorderControls call this
  // same function for a tap, so neither needed to learn about `wide` itself.
  const openDive = (id: string) => {
    if (wide) {
      setChosen(chooseDive(order, id));
    } else {
      // Absolute for the same reason `logDive` below is: `/dive/[id]` is a real typed
      // route, and the template form is what expo-router's typed routes actually checks.
      router.push(`/dive/${id}`);
    }
  };
  // `src/app/dive/new.tsx` (M1d task 6) is a thin route onto DiveFormScreen.tsx's
  // `mode="create"`, the same relationship `openDive` above has with `/dive/[id]`.
  // ABSOLUTE, and that is the whole point: expo-router's typed routes
  // (app.config.ts's experiments.typedRoutes) validates an absolute path against the routes
  // that actually exist on disk, where a relative one is resolved at runtime and so is
  // deliberately not checked against anything. The relative form was correct only while
  // `/dive/new` did not exist and an absolute reference could not compile; the route is real
  // now, so the relative spelling buys nothing and costs the check. Measured, not assumed:
  // `router.push('/dives/new')` — a route that does not exist — is a TS2345 here, while
  // `router.push('./dives/new')` compiles perfectly happily, because `RelativePathString` is
  // `` `.${string}` `` and accepts any string at all. One limit worth knowing: `[id].tsx` next
  // door makes `/dive/<anything>` a valid href, so this catches a misspelt or moved SEGMENT
  // but not this file alone being renamed — that would silently resolve to the detail route.
  const logDive = () => router.push('/dive/new');
  // `/search` (SearchScreen.tsx) is a thin route the same way `/dive/new` is, and absolute
  // for the same reason `logDive` above records: expo-router's typed routes check an
  // absolute path against the files that actually exist.
  const openSearch = () => router.push('/search');

  /**
   * What the capsule carries, in order. §3 expects a third glyph eventually (Calendar's
   * view-toggle); adding one is adding an entry here.
   *
   * Both are plain triggers with fixed labels — neither reports a state, because neither has
   * one to report: this screen is never "in search", it only opens the screen that is.
   */
  const capsuleActions: readonly CapsuleAction[] = [
    { key: 'search', symbol: SEARCH_GLYPH, label: t('dives.search'), onPress: openSearch },
    // Unchanged label from the 60 dp circle this replaces: it is the same action, said the
    // same way, and DivesScreen.test.tsx finds it by exactly this string. **Not beside the rail**
    // (#143), whose *New dive* is always on screen: one way to a new dive at a time.
    ...(rail === 'none' ? [{ key: 'log-dive', symbol: LOG_DIVE_GLYPH, label: t('dives.logDive'), onPress: logDive }] : []),
  ];

  // One `ReorderGate` (ReorderControls.tsx) for the screen's lifetime — a
  // lazily-initialised ref, not a bare `useRef(createReorderGate())`, so a
  // fresh (and immediately discarded) gate isn't constructed on every
  // render; only the very first one is ever kept or used. `run` is what
  // actually decides whether a write may start; `pendingReorderDates`
  // (state) below exists only so a render can SEE which dates are pending,
  // to compute `disabled` — it never itself decides anything.
  const reorderGateRef = useRef<ReorderGate | null>(null);
  if (reorderGateRef.current === null) reorderGateRef.current = createReorderGate();
  const [pendingReorderDates, setPendingReorderDates] = useState<Set<string>>(new Set());

  // Bound per date-group at the JSX call site below (`handleReorder(entry.date)`),
  // since `ReorderControls`'s `onReorder` is `(orderedIds: string[]) => void` and
  // has no other way to say which day it's for. Never awaited by the caller —
  // the day's actual resulting order comes back through `useDives()`'s own
  // live query, not through this promise.
  //
  // The write itself is routed through `reorderGateRef` — see that
  // function's own docblock for why a second overlapping call for the same
  // day is ignored outright rather than raced. `setReorderMessage(null)`
  // sits INSIDE the guarded callback on purpose: a request the gate ignores
  // never ran, so it has nothing to say and must not clear a message a
  // still-in-flight or just-finished call is showing.
  const handleReorder = (date: string) => (orderedIds: string[]) => {
    const started = reorderGateRef.current!.run(date, () => {
      setReorderMessage(null);
      return applyReorder(date, orderedIds, reorderDivesForDate)
        .then((result) => setReorderMessage(result.message))
        .catch(() => setReorderMessage(t('dives.reorderFailed')));
    });
    if (started === null) return; // this day already has a write in flight
    setPendingReorderDates((prev) => new Set(prev).add(date));
    started.finally(() => {
      setPendingReorderDates((prev) => {
        const next = new Set(prev);
        next.delete(date);
        return next;
      });
    });
  };

  /**
   * **This screen's root, composing the one top clearance every other screen's root composes**
   * (`screenTopInset`, theme/styles.ts — §4.1's owner). Written once here rather than at each
   * of the four branch returns below, so no branch can be the one that forgets it.
   *
   * **It is what puts the title where every other screen's title is** (M1k, the owner's call,
   * DESIGN.md §0.6/§10). Until now this screen composed nothing here and a pinned bar below it
   * spent the inset instead — which cost the large title the bar's whole height, 56 pt lower
   * than "Settings" on the same phone. The bar is gone; the inset is the root's, exactly as on
   * Settings, and `divesTitle`'s `SCREEN_HEADING_TOP` is the only thing between it and the
   * first line of the page.
   *
   * **It is also what keeps the list out of the status bar**, which was the pinned bar's
   * second job (it painted an opaque ground for it). Padding on the root means the
   * SectionList's frame BEGINS below the safe area, so a row scrolling up is clipped at that
   * line rather than passing behind a translucent nothing — the arrangement Settings and the
   * form have always had. An overlay bar with the list full-bleed underneath would have needed
   * that opaque ground back; this needs no chrome at all.
   */
  const root = [styles.screen, { paddingTop: screenTopInset(insets.top) }];

  /**
   * The large title on its own — what a screen with nothing to say about its logbook draws.
   *
   * Every branch below begins with this, either directly (a failed read, a read that has not
   * answered) or inside `heading` (the empty logbook, and the list, where `heading` is handed
   * to the SectionList as its `ListHeaderComponent` — content, not chrome, which is what makes
   * it scroll away). What matters is that the screen names itself in the same words, the same
   * treatment and the same place in all four states. It lands in the same place by
   * construction rather than by a bar reserving the height: it is the first child of the root
   * on three branches and the first content of the list on the fourth, and the list's content
   * has no top padding (`listContent`).
   */
  // It starts where the content under it starts (§0.6's one left edge), and in a wide window that is
  // not one place (#143): an empty logbook stands in its own measure, and a logbook with dives, or
  // one not read yet, keeps to the list's column on the left.
  const edge = !wide ? undefined : resolved && error === undefined && dives.length === 0 ? styles.divesTitleWide : styles.divesTitleList;
  const title = <Text style={[styles.divesTitle, edge]}>{t('dives.title')}</Text>;

  /**
   * **§7.5's quiet indicator, or nothing** — `3 changes waiting to sync`, under the summary
   * line (`heading`, below).
   *
   * **Here, on the front door, and in one place only.** §7 asks for one indicator and §4.1 for
   * one owner of any rule; the candidates were this screen, Settings' account row, and the
   * account screen itself. The last two are behind a tap and a tap, and a diver who has to go
   * looking for a status has not been shown one — the whole point of *quiet* is that it is
   * seen without being sought, and the list is the screen a diver is already on. It also sits
   * directly under a line about the same logbook, in the same ink and face, which is what keeps
   * it from reading as an alert.
   *
   * **Only when signed in** (`signedIn`, above — a guest's rows are all flagged and none of
   * them is waiting for anything), and **only when there is something to say**
   * (`formatPendingChanges` returns null at zero, format/display.ts). A device that is up to
   * date draws no line at all, so the title block is its §0.6 self on every ordinary screen.
   *
   * **It is also the whole of what this app tells a diver about a failed sync**, and that is a
   * decision rather than an omission — see `syncFailedMessage` above for the one exception.
   * A cycle that fails leaves the flags exactly where they were, so this line simply stays,
   * saying the true thing (the account has not got these yet) instead of the alarming one (a
   * request did not complete). §1 makes that the rule: sync failures never block logging, and a
   * banner that fired every time a boat lost signal would be a failure notice a diver would
   * learn to ignore — which is worse than none, because the day it matters it is furniture.
   */
  const pendingLine = signedIn ? formatPendingChanges(pending) : null;

  /**
   * **The title with §3's three figures under it** (§0.6, M1l — the owner's sheet): `128 dives
   * · 96 h 12 min · deepest 41.2 m`, in muted mono, summarising the logbook the screen is
   * about to draw.
   *
   * **Neither the numbers nor the words are decided here.** `logbookStats`
   * (domain/logbookStats.ts) owns the three figures — including that every dive counts (§2.4,
   * #40) and that the count is this logbook's, never
   * `dives_before` — and `formatLogbookSummary` (format/display.ts) owns the sentence and the
   * diver's units. M3's Stats screen renders the same three numbers and imports the same
   * function; a `useMemo` here would be the second computation §4.1's table exists to name.
   *
   * **Only the branches that have an answer render it.** The failed read and the not-yet-read
   * branches below get `title` alone: `logbookStats([])` reads "0 dives", which is a statement
   * about a logbook neither of those screens has managed to look at (§10 — "a screen with no
   * answer must not state one"). On the empty branch it is exactly the "0 dives" M1h put
   * there, produced by the one formatter instead of by a second call site.
   *
   * An ELEMENT rather than a `() => JSX` component, which is what the list branch requires:
   * `ListHeaderComponent` treats a function as a component TYPE, and an inline arrow is a new
   * type on every render, which remounts the header each time. As an element it simply
   * re-renders, like any other child.
   */
  const heading = (
    <>
      {title}
      <Text style={[styles.divesSummary, edge]}>{formatLogbookSummary(logbookStats(dives), units)}</Text>
      {pendingLine !== null && <Text style={[styles.divesPending, edge]}>{pendingLine}</Text>}
    </>
  );

  /**
   * **What each dive is missing, asked once for the whole list** (#40, §2.4), not once per row:
   * `missingBasicsById` (domain/unfinished.ts, the one owner of what "unfinished" means) sorts
   * the logbook newest-first a single time and answers for every dive from that. "Today" is the
   * device's own calendar day (`todayCalendarDate`), the day the diver is living in.
   *
   * **Memoised on the logbook and the day**, so a render for anything else — the pending line
   * moving, a day's reorder opening — neither sorts the logbook again nor hands every tagged row
   * a new `missing` array, which would defeat `DiveRow`'s memo. `today` is a string, so the memo
   * holds through a calendar day and lets go on the first render after midnight. Above the
   * branches below, as every hook here is.
   */
  const today = todayCalendarDate();
  const missingById = useMemo(() => missingBasicsById(dives, today), [dives, today]);

  // **What a sign-in did, pinned above the list as a pull's notice is** (#152, the owner's pick A on the
  // board b152): what was said on the account page, which a sign-in now closes. Pressable and
  // dismissible like `syncMessage`, because it reports one sign-in, not a standing condition. On the
  // empty logbook too, where a sign-in that removed another account's logbook may land.
  const signInNoticeCard =
    signInLines.length > 0 ? (
      <PinnedNotice
        styles={styles}
        lines={signInLines}
        onPress={dismissSignInNotice}
        kind="sync"
      />
    ) : null;
  // **What an import said, pinned the same way** (#163, the owner's call of 15 Dec): only when the page
  // it was started on had gone before it answered, in that page's words, as one paragraph as the page
  // has them. **Under the sign-in's when both stand**, in that order whichever came last: the sign-in's
  // says whose logbook this is now and what of this phone's went into it, which is what an import's
  // counts are read against, and a fixed order keeps either from jumping when the other is put away.
  const importNoticeCard =
    importNotice !== null ? (
      <PinnedNotice
        styles={styles}
        lines={[importSaid(importNotice)]}
        onPress={dismissImportNotice}
        kind="sync"
      />
    ) : null;
  // **What an export said, pinned last** (#216, the owner's picks on the board b216): it is about a file
  // the diver asked for, and the two above are about what the logbook holds. A file that is ready waits
  // for *Share the file*, which makes it again from the logbook as it is now; everything else is only said.
  const exported = exportSaidLast?.onList === true ? exportSaidLast.report : null;
  const readyAct = exported?.kind === 'ready' ? exportAct(exported.file, exported.part) : null;
  const exportNoticeCard =
    exported !== null ? (
      <PinnedNotice
        styles={styles}
        lines={[exportSaid(exported, signedIn)]}
        onPress={dismissExportNotice}
        kind="sync"
        act={
          exported.kind === 'ready' ? (
            <OutlinePill
              label={t('settings.exportShare')}
              onPress={() =>
                runExport({ file: exported.file, part: exported.part, from: 'list', signedIn, units })
              }
              scheme={scheme}
              disabled={runningAct !== null}
              running={runningAct === readyAct}
            />
          ) : undefined
        }
      />
    ) : null;

  if (error) {
    return (
      <View style={root}>
        {title}
        <View style={styles.centerFill}>
          {/* One sentence, one owner (`logbookUnreadable`, domain/logbook.ts) — four screens
              dispatch on this hook's `error` and each carried its own copy of it until M3b. */}
          <Text style={styles.messageText}>{logbookUnreadable()}</Text>
        </View>
      </View>
    );
  }

  // **"Your logbook is empty" is an answer, so it waits for one** (M1f). `useDives()` hands back
  // an empty list on the renders before its query returns, and this branch could not tell that
  // from a diver's genuine first run — so `EmptyState` filled the whole screen to tell a diver
  // with eleven logged dives that they had none, every time the app opened. The loudest of the
  // five false statements `resolved` closes, and the one that degrades worst under §7's sync: a
  // slow first read stretches the frame, and a diver whose logbook appears to have vanished is
  // the one who goes hunting for a restore button.
  //
  // What is drawn instead is the same frame the two branches around it draw — the large title
  // at the top of the root, this screen naming itself in every state — with nothing under it.
  // So the title does not move when the logbook, or the prompt, lands beneath it. No capsule
  // here, for the reason the branches either side of it carry none: there is nothing yet to
  // search, and a search run against a list that has not been read would answer "No dives
  // match your search", which is the same lie one screen further in.
  //
  // Below the fatal `error` branch rather than above it, and it makes no difference which:
  // a failed read counts as resolved (`isResolved`, db/liveQuery.ts) precisely so that the two
  // orderings are equivalent instead of one of them silently never reporting the failure.
  if (!resolved) {
    return (
      <View style={root}>
        {title}
      </View>
    );
  }

  // **"0 dives" is what makes this branch distinguishable from the one above it** (M1h, the
  // owner's design), and it arrives through `heading` now (M1l) rather than through a
  // `formatDiveCount` call of its own. The waiting branch draws the title and nothing else,
  // deliberately — §10's "a screen with no answer must not state one" — and until M1h the empty
  // branch's only extra was a sentence at the bottom of the screen, a whole thumb's reach from
  // the title it belongs to. The line says, right under the heading, that the logbook HAS been
  // read and holds nothing.
  //
  // The summary formatter produces exactly "0 dives" here without this branch asking it to: an
  // empty logbook has no duration and no depth behind it, and a figure with nothing behind it
  // is omitted (`formatLogbookSummary`). So the one owner covers both branches and there is no
  // second sentence to keep in step with this condition.
  if (dives.length === 0) {
    return (
      <View style={root}>
        {(signInNoticeCard !== null || importNoticeCard !== null || exportNoticeCard !== null) && (
          <View style={styles.pageColumn}>
            {signInNoticeCard}
            {importNoticeCard}
            {exportNoticeCard}
          </View>
        )}
        {heading}
        {/* The offer opens the account screen, absolute for `logDive`'s own reason: typed routes
            check an absolute path against the routes that exist. */}
        <EmptyState
          scheme={scheme}
          system={units}
          onPress={logDive}
          onAccount={offerAccount ? () => router.push('/account') : undefined}
        />
      </View>
    );
  }

  // **Every dive is in a trip, by date, with its number** (#40, §2.4): there is no "Up next"
  // above them and no second kind of row. A dive that is missing its basics carries a tag on
  // its own row (`missing` below, from `missingById` above) — in a day open for reordering too,
  // where `ReorderControls` draws the rows (the PR review) — and sits exactly where its date puts
  // it.
  const sections = groupIntoTrips(dives).map((trip) => ({
    key: trip.key,
    title: trip.title,
    trailing: trip.dateRange,
    data: toListEntries(trip.dives, activeReorderDate),
  }));

  // Renders one row of the SectionList's flat `data`, dispatching on `ListEntry`'s own
  // discriminant — `toListEntries`'s own docblock explains what put each kind there.
  // Pulled out of the JSX below as its own function only because a three-way dispatch
  // reads better than nested ternaries; it still closes over this render's own
  // `activeReorderDate`/`numbers`/etc. exactly as inline JSX would.
  const renderListEntry = (item: ListEntry) => {
    if (item.kind === 'strip') {
      return (
        <DayStrip
          date={item.date}
          count={item.count}
          active={item.date === activeReorderDate}
          scheme={scheme}
          onToggle={() => setActiveReorderDate((current) => (current === item.date ? null : item.date))}
        />
      );
    }
    if (item.kind === 'reorderGroup') {
      return (
        <ReorderControls
          dives={item.dives}
          numbers={numbers}
          shapes={shapes}
          missing={missingById}
          selectedId={wide ? openId : undefined}
          scheme={scheme}
          units={units}
          onPress={openDive}
          onReorder={handleReorder(item.date)}
          disabled={pendingReorderDates.has(item.date)}
        />
      );
    }
    // `item.kind === 'dive'`: every row that is not part of the one active reorder
    // day's own `reorderGroup` — every row of every OTHER day, whether or not that day
    // qualifies for its own strip — dims to 32% opacity while any day is active (§0.6:
    // "Entering the mode dims the rest ... so row heights do not change" — opacity,
    // like the arrows moving into `depthSlot`, never touches layout). The common case,
    // `activeReorderDate === null`, skips the wrapper's style entirely rather than
    // applying an explicit `opacity: 1`, so an ordinary day's rows stay exactly as
    // unaffected as they were before this task.
    return (
      <View style={activeReorderDate !== null ? styles.reorderDimmed : undefined}>
        {/* **`datedByContext` is this screen's own fact about itself** (M3n). A `TripHeader`
            states the day for every row beneath it — "DIVING CENTER KRK · 20–21 Aug 2026" — so
            a date on each row would be that fact twice, two lines apart. `DiveRow` defaults to
            stating its date precisely because no other caller can say this: the map's site
            sheet, search, and the site and centre pages all render it with no header above it.
            Every row on this screen sits under one now, so it is simply `datedByContext`.

            **`missing` is this screen's too** (#40): the Dives list is the one place the rule is
            drawn as a tag on a row; search, the map sheet and the site and centre pages show a
            dive as a dive and pass nothing. */}
        <DiveRow
          dive={item.dive}
          number={numbers.get(item.dive.id)}
          points={shapes.get(item.dive.id)}
          scheme={scheme}
          units={units}
          onPress={openDive}
          datedByContext
          missing={missingById.get(item.dive.id)}
          selected={wide ? item.dive.id === openId : undefined}
        />
      </View>
    );
  };

  // Everything the narrow layout renders inside the root — written once and reused by both
  // branches below, rather than kept as two copies of the same list that could quietly drift
  // apart (this file's own top docblock). It carries the title inside its list and the capsule
  // floating beside that title, so on the wide layout BOTH belong to the LIST COLUMN rather
  // than to the window: `wideListColumn` renders this same fragment, and the detail pane beside
  // it gets its own heading from `DiveDetailScreen` exactly as it does full-screen.
  //
  // **The two notices stay pinned above the list** rather than joining the title in the
  // scrolling content. Both are things a diver has to actually see: a reorder is started from
  // deep in a long logbook, so a message about one that failed would be reported somewhere
  // already scrolled past, and `settingsError` is a standing condition rather than a moment.
  // With neither showing — the ordinary case — the root's inset is followed directly by the
  // list and its title, which is what puts the title at Settings' own height. **When one IS
  // showing it pushes the title down, and that is accepted rather than solved**: the capsule
  // goes down with it (it floats inside `divesListArea`, not against the screen), so nothing
  // lands on the banner, and a screen carrying a failure notice is not the state the owner
  // measured the title against.
  const listPane = (
    <>
      <View style={styles.pageColumn}>
        {reorderMessage !== null && (
          <PinnedNotice
            styles={styles}
            lines={[reorderMessage]}
            onPress={() => setReorderMessage(null)}
            kind="reorder"
          />
        )}
        {settingsError !== undefined && (
          // Not a Pressable, unlike reorderMessage above: this tracks useDives()'s live
          // settingsError, not a one-off action outcome, so there is no single attempt to
          // dismiss. See this file's own top docblock (Important #3) for why a failed settings
          // read must not blank the dives below, and must not fail silently either.
          //
          // **It does clear itself once the settings read recovers, and that took a mechanism**
          // (M1g). `useLiveQuery` calls `setError` only in its two failure paths and never clears
          // it (db/useLiveQuery.ts), so this banner used to stand for the life of
          // the component: a later successful re-run set `data` and `updatedAt` and left the
          // notice over numbers that were correct again. That is the same plausible lie the
          // banner exists to prevent, told from the other end — the numbers are right and the
          // screen says they may not be. `useCurrentError` (db/liveQuery.ts) is where the rule
          // lives now, and `useDives` applies it to both of its error fields; nothing on this
          // screen decides it, which is why there is no timer, no dismiss and no comparison here.
          <View style={styles.settingsNotice}>
            <Text style={styles.settingsNoticeText}>{t('dives.settingsUnreadable')}</Text>
          </View>
        )}
        {/* The one thing this screen says about sync in words, and only ever about a pull the
            diver made themselves (`refresh` above). Pressable and dismissible like
            `reorderMessage` and unlike `settingsNotice`, because it reports one attempt rather
            than a standing condition — and pinned above the list with the other two, because a
            diver who has just pulled the list down is looking at the top of it. */}
        {signInNoticeCard}
        {importNoticeCard}
        {exportNoticeCard}
        {syncMessage !== null && (
          <PinnedNotice
            styles={styles}
            lines={[syncMessage]}
            onPress={() => setSyncMessage(null)}
            kind="sync"
          />
        )}
      </View>
      {/* **The region the capsule floats in**, and it is a wrapper with one job: its top edge
          is the title's top edge, so `capsuleLayer` can position against it and land
          beside the title rather than at a measured distance from the display. Both branches
          below are inside it, because both draw the title. See theme/styles.ts. */}
      <View style={styles.divesListArea}>
        {sections.length === 0 ? (
          // No list to put the title in, so it is a block here, exactly as on the two branches
          // above that return early.
          //
          // **`title`, not `heading`, and that is the rule rather than an omission**: the
          // summary describes the whole logbook, and what is beneath it here is a filtered
          // subset of it. A count of every dive over a list of the ones that matched would be
          // the two-populations-in-one-line defect `LogbookStats.dives` records, arriving
          // through the other door. (A logbook with dives always yields at least one section,
          // so this branch is unreachable today — see the "No dives match your search" message
          // it was written for, from when search filtered this screen's own list.)
          <>
            {title}
            <View style={styles.centerFill}>
              <Text style={styles.messageText}>{t('dives.noMatches')}</Text>
            </View>
          </>
        ) : (
          // Order, grouping and filtering all already happened above
          // (searchDives/groupIntoTrips/toListEntries); renderListEntry above
          // just renders whatever ListEntry each section ended up with — a DayStrip, a
          // plain DiveRow (dimmed while another day is active), or a ReorderControls block
          // for the one active hand-orderable day.
          <SectionList
            sections={sections}
            keyExtractor={entryKey}
            renderItem={({ item }) => renderListEntry(item)}
            renderSectionHeader={({ section }) => (
              <TripHeader
                title={section.title}
                trailing={section.trailing}
                scheme={scheme}
              />
            )}
            // **Trip headers scroll like everything else** (§0.6 and §10, owner's call, M1k).
            // The capsule floats over this list beside the title, and the owner's argument for
            // that is about a ROW: one passes under the capsule while scrolling and you scroll
            // on. It is not true of a STICKY header, which parks under the capsule for a whole
            // trip's scroll extent — §0.6's type table puts a trip's date range in exactly the
            // trailing slot the capsule occupies, and that is how `UNNAMED SITE`'s range came
            // to read `…16` on the simulator, twice. So stickiness is what gave way.
            //
            // **`={false}`, not deleted**, and the difference is the whole guarantee: RN's
            // SectionList defaults this to `Platform.OS === 'ios'` (SectionList.js:244), so
            // dropping the prop turns stickiness back ON for every diver on the platform this
            // was observed breaking on. The section list itself stays — §4 chose it for
            // sections, grouping and section headers, and stickiness was one line of that
            // reasoning rather than all of it.
            stickySectionHeadersEnabled={false}
            // The large title and the summary line under it, as CONTENT — the whole of the
            // native arrangement (`heading` above). It scrolls away with the logbook, and
            // nothing sticks in its place.
            ListHeaderComponent={heading}
            // **§7.5's fourth trigger** — the platform's own pull-to-refresh, which §0.6
            // allows for exactly this ("the platform control is fine"): it is chrome the app
            // does not draw, the same reasoning §10 already applies to a destructive
            // confirmation, so it carries no colour of ours and cannot compete with the depth
            // palette (§0.1).
            //
            // **`undefined` when signed out, which removes the control rather than disabling
            // it.** A guest has nowhere to sync to, and a spinner that spins and reports
            // nothing is a worse answer than a list that simply does not pull.
            onRefresh={signedIn ? () => void refresh() : undefined}
            refreshing={refreshing}
            // **The last row's clearance is the device's, not a number** (M1h) —
            // `screenBottomInset(insets.bottom)`, the same owner the empty state below asks and
            // the bottom-edge sibling of the `screenTopInset` this screen's root spends above.
            // Under expo-router's native tabs that inset already contains the tab bar: 83 pt on an
            // iPhone 17 Pro, against the flat 24 this carried, so the last dive scrolled to sat
            // 59 pt under the Liquid Glass with its site name cut mid-word. No gap is added on
            // top, unlike the empty state's button: a row's own `paddingVertical` already keeps
            // its text 10 pt off its bottom edge, and a scrolling list whose content ends exactly
            // at the bar is what iOS itself does — extra air here would read as a hole under the
            // last dive at rest rather than as breathing room.
            contentContainerStyle={[styles.listContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
          />
        )}
        {/* **The capsule, floating at the title's trailing side** (§0.6, §10 — the owner's
            call, M1k). Rendered AFTER the list so it paints over it, and last inside this
            region so nothing it overlaps can cover it back.
            `styles.capsuleLayer` is the whole of its position; there is no inset
            arithmetic here, because the region's own top edge is where it belongs. The layer is
            the list's whole width and lets every touch through, and the capsule stands at the
            edge of the list's COLUMN in it (#143), which on a phone is the same edge. */}
        <View style={styles.capsuleLayer} pointerEvents="box-none">
          <View style={styles.capsuleColumn} pointerEvents="box-none">
            <ActionCapsule scheme={scheme} actions={capsuleActions} />
          </View>
        </View>
      </View>
    </>
  );

  // **One tree for every window** (#143): the list and the dive beside it keep their places in it and
  // only their styles change, so an iPad turned upright, or a browser window dragged narrower, keeps
  // the list where it was scrolled to and the dive as it was being read. A second tree for the wide
  // window would mount both again.
  //
  // In a window that is not wide a row opens a page of its own (`openDive`), so the one dive this
  // can still hold is one that was pressed while the window was wide. It stays, as the page, over
  // the list, with *‹ Back* to it; one that only opened by itself gives way to the list.
  const covered = !wide && chosen?.pressed === true;
  return (
    <View style={wide ? styles.wideScreen : styles.screen}>
      {/* The list composes the top inset itself, exactly as `root` does above and as the dive beside
          it does — one per column, so the two line up by construction and neither stacks under the
          other (theme/styles.ts, `wideListColumn`). Under a dive it is laid out as ever and reachable
          by nobody (`coveredProps`). */}
      <View
        key="list"
        testID="dives-list"
        style={[wide ? styles.wideListColumn : styles.listAlone, { paddingTop: screenTopInset(insets.top) }]}
        {...coveredProps(covered)}
      >
        {listPane}
      </View>
      {covered && <BackToList setChosen={setChosen} />}
      {openId !== null && (wide || covered) && (
        <View key="dive" style={wide ? styles.wideDetailColumn : styles.diveOverList}>
          {/* Nothing here navigates: the list is on screen, or lying underneath. `onDeleted` (M1d task
              7) moves to the next dive at once, or this pane would sit on "Dive not found." until the
              list is read again. */}
          {/* **Keyed by the dive**: its page, its ⋯ sheet and where it was scrolled to are that dive's, so the
              next one opens at its top, and one that arrives from a sync cannot slide under an open sheet
              and take its *Delete dive*. A turn keeps the dive, and so everything in it. */}
          <DiveDetailScreen
            key={openId}
            id={openId}
            showBackButton={!wide}
            besideList={wide}
            onBack={() => setChosen(null)}
            onDeleted={() => setChosen(wide ? withoutDive(order, chosen, openId) : null)}
          />
        </View>
      )}
    </View>
  );
}

/** The tab navigator as this screen hears it: both bars, the native and the browser's, say `tabPress`. */
interface TabPresses {
  isFocused: () => boolean;
  addListener: (event: 'tabPress', heard: () => void) => () => void;
}

/**
 * **The ways back from a dive that covers the list, besides *‹ Back*** (#143). The dive is this screen's
 * own state and not a page, so nobody else knows of it: the router would answer Android's Back by
 * leaving for the tab before, or leaving Ponor, and a press on the tab that is open by doing nothing,
 * in the rail as in the navigator's own bar, which a window dragged down to a phone's width has again.
 *
 * Back only while Dives is the page on screen: the tab stays mounted under the others and under every
 * page opened over it, and a Back pressed there belongs to them. Esc is not a way out here: the dive is
 * the page, and the ⋯ sheet over it takes Esc for itself.
 *
 * A component and not two hooks in the screen, so the list is not drawn again each time the tab gains or
 * loses focus. It takes the setter and not a function made for it, which would be new on every draw and
 * would overtake the rail's drawer among those who hear Back.
 */
function BackToList({ setChosen }: { setChosen: (chosen: null) => void }) {
  const back = useCallback(() => setChosen(null), [setChosen]);
  useBackPress(useIsFocused(), back);
  useEffect(
    () =>
      onTabAgain((tab) => {
        if (tab === 'index') back();
      }),
    [back],
  );
  const navigation = useNavigation<TabPresses>();
  useEffect(
    () =>
      // Said before the navigator moves, so a press that only brings this tab from another finds it away.
      navigation.addListener('tabPress', () => {
        if (navigation.isFocused()) back();
      }),
    [navigation, back],
  );
  return null;
}

/**
 * **A notice pinned above the list that a press puts away**: a reorder that could not take effect, a pull
 * that could not run, what a sign-in did (#152), what an import said after its page had gone (#163), and an
 * export (#216). A
 * screen reader hears what it says, and putting it away after it, as the hint. Labelled *Dismiss message*
 * alone, as the first three were, it said nothing else: since #152 that was the only place a sign-in's
 * sentences are said (review of PR #195), and an import's are said only here once its page has gone.
 *
 * **With an act of its own (`act`, #216) the words and the act are two controls side by side**, never one
 * inside the other, which a screen reader would hear as one and lose the act. The press that puts the
 * notice away still takes the whole card: it lies under the words, which let presses through to it, and
 * the act stands over it.
 */
function PinnedNotice({
  styles,
  lines,
  onPress,
  kind,
  act,
}: {
  styles: Styles;
  lines: readonly string[];
  onPress: () => void;
  /** Which of the two looks: the reorder's, or the sync's, which a sign-in's and an import's share. */
  kind: 'reorder' | 'sync';
  /** The act the notice is there for, under its words. */
  act?: ReactNode;
}) {
  const textStyle = kind === 'reorder' ? styles.reorderNoticeText : styles.syncNoticeText;
  if (act !== undefined) {
    return (
      <View style={styles.syncNoticeWithAct}>
        <Pressable
          style={pressedStyle(styles, 'card', styles.noticePress)}
          onPress={onPress}
          // VoiceOver's double tap, answered here. Unanswered, iOS taps the middle of the card instead, where
          // the act can stand once large text has widened it (review of PR #217).
          onAccessibilityTap={onPress}
          accessibilityRole="button"
          accessibilityLabel={lines.join(' ')}
          accessibilityHint={t('dives.dismiss')}
        />
        {/* Said by the press under it, so a screen reader does not hear it twice. */}
        <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {lines.map((line) => (
            <Text key={line} style={textStyle}>
              {line}
            </Text>
          ))}
        </View>
        <View style={styles.noticeAct}>{act}</View>
      </View>
    );
  }
  return (
    <Pressable
      // Named here rather than passed in, so the sweep of every control (styles.test.ts) can read it.
      style={pressedStyle(styles, 'card', kind === 'reorder' ? styles.reorderNotice : styles.syncNotice)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={lines.join(' ')}
      accessibilityHint={t('dives.dismiss')}
    >
      {lines.map((line) => (
        <Text key={line} style={textStyle}>
          {line}
        </Text>
      ))}
    </Pressable>
  );
}
