import { isBackGas } from './cylinders';
import { daysBetweenCalendarDates } from './datetime';
import { compareDiveOrder, type DiveOrdering } from './diveNumber';
import type { Dive } from './types';

/**
 * What a dive is missing (#40, DESIGN.md §2.4 as rewritten for #40; the spec's "The rule"
 * section is the binding definition). This module is the **one owner** of that rule (§4.1): the
 * Dives list's tag, the dive page's card and the *Fill in* page all ask here, so the three can
 * never disagree about whether a dive is unfinished. It is pure — dives and today's date in,
 * answers out — and never reads `status`: a dive is unfinished by what it holds, not by a flag
 * (planned dives are being removed).
 *
 * **The basics**, in the order the screens list them: where, how deep, how long, and the two
 * pressures. Site and max depth are *always* asked — a log without where and how deep is close
 * to worthless — so they take no habit test. That also keeps a trip of site-less dives from
 * teaching the rule that sites are not "usual" and wiping every mark before the diver gets home.
 * Duration and pressures are asked only when the diver usually fills them, so a diver who stops
 * recording them stops being asked.
 */
export type Basic = 'site' | 'maxDepth' | 'duration' | 'startPressure' | 'endPressure';

/** The basics, in the order they are listed everywhere. */
export const BASICS: readonly Basic[] = ['site', 'maxDepth', 'duration', 'startPressure', 'endPressure'];

/**
 * The fresh-every-dive fields that are not basics, which *Fill in*'s second cluster asks when
 * the diver usually fills them. In the form's `FORM_FIELD_ORDER`. Carried fields are not here
 * (already filled, or deliberately cleared), nor `features` (preset from the site, #63).
 */
export type UsualExtra =
  | 'avgDepthM' | 'timeIn' | 'weather' | 'waterTempC' | 'airTempC' | 'visibility' | 'visibilityM'
  | 'waves' | 'current' | 'surge' | 'weightsFeel' | 'title' | 'notes' | 'rating';

export const USUAL_EXTRAS: readonly UsualExtra[] = [
  'avgDepthM', 'timeIn', 'weather', 'waterTempC', 'airTempC', 'visibility', 'visibilityM',
  'waves', 'current', 'surge', 'weightsFeel', 'title', 'notes', 'rating',
];

/** Only what the rule reads, so a screen may hand in a row, a summary or a fixture alike. */
export type UnfinishedDive = DiveOrdering &
  Pick<Dive, 'siteId' | 'siteName' | 'maxDepthM' | 'durationMin' | 'tanks' | UsualExtra>;

/** How far back a dive can be and still be asked about, in days (inclusive). */
const WINDOW_DAYS = 30;
/** How many recent dives define what the diver "usually" fills. */
const REFERENCE_SIZE = 10;

/** Filled: not null or undefined, and a string must hold more than whitespace. Exported for the
 * *Fill in* page (DiveFormScreen.tsx), which asks it which cylinder lacks a missing pressure. */
export function isFilled(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return typeof value === 'string' ? value.trim() !== '' : true;
}

/** A readable `date` on or before today. */
function isDatedUpToToday(dive: UnfinishedDive, today: string): boolean {
  const days = daysBetweenCalendarDates(dive.date, today);
  return days !== null && days >= 0;
}

/**
 * Inside the window: no earlier than today minus 30 days, local calendar dates, inclusive.
 * Dates ahead are inside. An unreadable date (or today) is outside — nothing is missing — so a
 * row the rule cannot place is never nagged about. Outside, nothing is asked, site and max
 * depth included, or an imported history would mark every old dive at once.
 */
function inWindow(dive: UnfinishedDive, today: string): boolean {
  const days = daysBetweenCalendarDates(dive.date, today);
  return days !== null && days <= WINDOW_DAYS;
}

/** The back-gas cylinders, tolerating a stored row that is not shaped like a cylinder. */
function backGasTanks(dive: UnfinishedDive): readonly Dive['tanks'][number][] {
  const tanks: unknown = dive.tanks;
  if (!Array.isArray(tanks)) return [];
  return tanks.filter(
    (tank, index) => typeof tank === 'object' && tank !== null && isBackGas(tank, index),
  );
}

/**
 * A pressure counts as filled only when there is back gas and **every** back-gas cylinder has
 * it. A sidemount pair is two back-gas cylinders, so a diver who records one side only is never
 * asked; the same test says a pressure is missing when any cylinder lacks it, or there is none.
 */
function pressureFilled(dive: UnfinishedDive, key: 'startBar' | 'endBar'): boolean {
  const back = backGasTanks(dive);
  return back.length > 0 && back.every((tank) => isFilled(tank[key]));
}

/** Is this basic filled on the dive? */
function basicFilled(dive: UnfinishedDive, basic: Basic): boolean {
  switch (basic) {
    case 'site':
      // A name without a paired id is a site: it was typed, or came from another device.
      return isFilled(dive.siteId) || isFilled(dive.siteName);
    case 'maxDepth':
      return isFilled(dive.maxDepthM);
    case 'duration':
      return isFilled(dive.durationMin);
    case 'startPressure':
      return pressureFilled(dive, 'startBar');
    case 'endPressure':
      return pressureFilled(dive, 'endBar');
  }
}

/** Newest first, in the logbook's one order (`compareDiveOrder`), dated on or before today. */
function recentFirst(dives: readonly UnfinishedDive[], today: string): UnfinishedDive[] {
  return dives
    .filter((d) => isDatedUpToToday(d, today))
    .sort((a, b) => compareDiveOrder(b, a));
}

/**
 * The reference set: the 10 most recent dives dated on or before today, other than the one
 * judged. Future-dated dives stay out because a dive written ahead is mostly empty and would
 * teach the rule that nothing is usual.
 */
function referenceSet(recent: readonly UnfinishedDive[], judgedId: string): UnfinishedDive[] {
  return recent.filter((d) => d.id !== judgedId).slice(0, REFERENCE_SIZE);
}

/** Usual: filled on at least half the reference set; an empty set counts as usual — the basics'
 * rule. `usualExtras` answers an empty set itself, with nothing (ruling R6). */
function isUsual(reference: readonly UnfinishedDive[], filled: (d: UnfinishedDive) => boolean): boolean {
  if (reference.length === 0) return true;
  return reference.filter(filled).length * 2 >= reference.length;
}

function missingFrom(dive: UnfinishedDive, recent: readonly UnfinishedDive[], today: string): Basic[] {
  if (!inWindow(dive, today)) return [];
  const reference = referenceSet(recent, dive.id);
  return BASICS.filter((basic) => {
    if (basicFilled(dive, basic)) return false;
    // Site and max depth are asked whatever the habit; the rest only when usual.
    if (basic === 'site' || basic === 'maxDepth') return true;
    return isUsual(reference, (d) => basicFilled(d, basic));
  });
}

/** The basics this dive is missing, in order — site and max depth always, the rest when usual. */
export function missingBasics(dive: UnfinishedDive, dives: readonly UnfinishedDive[], today: string): Basic[] {
  return missingFrom(dive, recentFirst(dives, today), today);
}

/**
 * Extras empty on the dive that the diver usually fills (*Fill in*'s second cluster), in
 * `USUAL_EXTRAS` order. Ignores the window: the page asks them only once it is opened.
 *
 * **No history, no usual extras** (the final review's ruling R6), unlike the basics, where an
 * empty reference set counts every one (`isUsual`). The cluster is headed *You usually add*, which
 * is untrue of a diver with no other dive dated today or earlier, and counting all fourteen would
 * put about nineteen rows on a first dive's page. The full form is one tap away.
 */
export function usualExtras(dive: UnfinishedDive, dives: readonly UnfinishedDive[], today: string): UsualExtra[] {
  const reference = referenceSet(recentFirst(dives, today), dive.id);
  if (reference.length === 0) return [];
  return USUAL_EXTRAS.filter(
    (extra) => !isFilled(dive[extra]) && isUsual(reference, (d) => isFilled(d[extra])),
  );
}

/**
 * Every unfinished dive's missing basics, keyed by id, in one pass for the Dives list: the
 * newest-first ordering is computed once and each dive only filters and slices it. Dives with
 * nothing missing are left out.
 */
export function missingBasicsById(
  dives: readonly UnfinishedDive[],
  today: string,
): ReadonlyMap<string, readonly Basic[]> {
  const recent = recentFirst(dives, today);
  const result = new Map<string, readonly Basic[]>();
  for (const dive of dives) {
    const missing = missingFrom(dive, recent, today);
    if (missing.length > 0) result.set(dive.id, missing);
  }
  return result;
}
