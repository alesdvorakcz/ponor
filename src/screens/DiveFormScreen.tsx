import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  Controller,
  useForm,
  useWatch,
  type Control,
  type FieldPath,
} from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Pressable,
  ScrollView,
  Text,
  View,
  useColorScheme,
  type ColorValue,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useDiscardGuard } from '../hooks/useDiscardGuard';

import { ActionButton } from '../components/ActionButton';
import { DateTimeField } from '../components/DateTimeField';
import { FieldNote } from '../components/FieldNote';
import { InfoSheetProvider, type FieldInfoKey } from '../components/InfoSheet';
import { CarriedMark, CarriedValue, clearedAnnouncement, clearedTag } from '../components/CarriedMark';
import { DepthGlyph, drawnIcon } from '../components/ConditionIcon';
import { FormPage } from '../components/FormPage';
import { FormGroup } from '../components/FormGroup';
import { OptionChips } from '../components/OptionChips';
import { RowMark } from '../components/RowMark';
import { RatingDot, filledDotCount } from '../components/RatingDots';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { useAuthSession } from '../cloud/useAuthSession';
import { getDiveSite } from '../db/catalogue';
import { db } from '../db/client';
import { createDive, updateDive } from '../db/dives';
import { useDiveCenter } from '../db/useDiveCenter';
import { useDives } from '../db/useDives';
import { useDiveSite } from '../db/useDiveSite';
import { useGearItems } from '../db/useGearItems';
import { setOpenFormGroups } from '../db/settings';
import { useOpenFormGroups } from '../db/useOpenFormGroups';
import { usePlaceToLog } from '../db/usePlaceToLog';
import { useUnitSystem } from '../db/useUnitSystem';
import { CARRIED_FIELDS, carryOverFrom, shiftTankPaths, type TankMove } from '../domain/carryOver';
import { blankBackGas, withBackGas } from '../domain/cylinders';
import { daysBetweenCalendarDates, todayCalendarDate } from '../domain/datetime';
import { offeredGearIds, resolveGear } from '../domain/gear';
import { type PlaceToLog } from '../domain/logFromPlace';
import { siteWaysIn, waterFold } from '../domain/onThisDive';
import { type PlaceKind } from '../domain/placePicker';
import {
  diveFormSchema,
  siteFactsFrom,
  toDisplayUnits,
  toDivePatch,
  toNewDiveInput,
  toInputString,
  isRecordedTank,
  optionNote,
  toFormNumber,
  type DiveFormInput,
  type DiveFormValues,
  type TankFormInput,
  withCourseOnlyForTraining,
} from '../domain/diveFormSchema';
import {
  isOcean, salinityFor, SITE_DEFAULT_FIELDS, siteDefaultFills, stated,
  type InheritedValues, type SiteDefaultField, type SiteDefaultFill, type SiteDefaults,
} from '../domain/siteDefaults';
import { nightAt } from '../domain/sun';
import { pairedIdField, type SuggestedField } from '../domain/suggest';
import { isFilled, missingBasics, usualExtras, type Basic, type UsualExtra } from '../domain/unfinished';
import {
  CONDITION_SCALE_VALUES,
  ENTRY_VALUES,
  RATING_MAX,
  RATING_VALUES,
  SALINITY_VALUES,
  SUIT_VALUES,
  VISIBILITY_VALUES,
  WATER_BODY_VALUES,
  WEATHER_VALUES,
  WEIGHTS_FEEL_VALUES,
  type Dive,
  type GearItem,
  type Tank,
} from '../domain/types';
import { wordsOf } from '../domain/words';
import {
  METADATA_SEPARATOR,
  formatCurrent,
  formatDepth,
  formatDiveDate,
  formatEntry,
  formatHeldPlace,
  formatSalinity,
  formatSurge,
  formatSuit,
  formatVisibility,
  formatWaterBody,
  formatWaves,
  formatWeather,
  formatWeightsFeel,
  unnamedCenter,
  unnamedSite,
} from '../format/display';
import { unitLabel, type UnitSystem } from '../format/units';
import { t, useT, type TranslationKey } from '../i18n';
import { openNewGearItem } from '../navigation/gearPick';
import { backToDives, backToPlace } from '../navigation/leaveScreen';
import type { PressedPlace } from '../navigation/logDiveLink';
import { openPlacePicker, type DiveContext, type PlacePick } from '../navigation/placePick';
import { resolveScheme } from '../theme/resolve';
import { pressedStyle } from '../theme/pressed';
import { screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import {
  BackGasCylinderRow,
  BackGasPressureRows,
  GasGroupBody,
  assumptionWrites,
  backIndices,
  cylinderRowStartsOpen,
  tankFieldOrder,
} from './DiveFormGas';
import { GearSection } from './DiveFormGear';
import { featuresHeld, OnThisDiveSection, withFeature } from './DiveFormOnThisDive';
import { ControlledTextField } from './DiveFormTextField';

/**
 * The cylinder an untouched form shows (#44): the back gas, on air, with nothing else said. Air
 * is the default and records nothing on its own (`isRecordedTank`) — only beside another cylinder
 * that does (`finalizeTanks`, R13) — and with no size and no answer the back gas is what the live
 * assumption fills (`assumptionWrites`, DiveFormGas.tsx).
 */
const EMPTY_TANK: TankFormInput = blankBackGas('create');

/**
 * `values` with the back gas the *Gas & cylinders* group is drawn from (#44, R13): its cylinders
 * as they are when one of them is back gas, else `blankBackGas(mode)` put first — air on a new
 * dive, nothing at all on an edit whose dive holds other cylinders (a dive with none opens on
 * air, `diveToFormValues`), so an untouched edit writes nothing the dive did not hold
 * (`toDivePatch` pairs against the same seed). Without it a previous dive that recorded no
 * cylinders, or a dive stored with only a deco, opens a group with no gas, no cylinder row, no
 * setups and no *+ Add cylinder*.
 */
function withBackGasSeeded(values: DiveFormInput, mode: 'create' | 'edit'): DiveFormInput {
  return { ...values, tanks: withBackGas(values.tanks ?? [], blankBackGas(mode) as TankFormInput) };
}

/**
 * The form's own baseline, independent of carry-over. `carryOverFrom(null)` (Task 3)
 * deliberately returns `{}` for a diver's very first dive — "so a first-ever entry does
 * not overwrite whatever default the form already holds for every field" (its own
 * docblock) — and this is that default: every field `null` except `date` (today; the one
 * field §2.2 requires) and `tanks` (one blank back-gas cylinder on air, `EMPTY_TANK` — the
 * back gas the *Gas & cylinders* group always shows, #44). `initialFormValues` below
 * layers `carryOverFrom(mostRecentLoggedDive)` on top of this for a real diver's second
 * dive onward (Task 6).
 *
 * `date` comes from `todayCalendarDate`, the same owner `carryOverDate` calls, and not
 * from a local `new Date().toISOString().slice(0, 10)` — that is the UTC day, and it
 * opened a night dive logged at 00:30 in Prague on *yesterday's* date (DESIGN.md §10).
 *
 * **Exported for `DiveFormScreen.test.tsx` alone**, which sweeps `defaultOpenGroups` over every
 * field the schema declares and needs the baseline those values are a departure from. Building
 * a blank in the test instead would be a second statement of what an untouched form holds — and
 * the rule under test is precisely "is there anything in this group", so a baseline that
 * disagreed with the screen's would sweep a different form than the one that ships.
 *
 * There is no `status` here: the form has no Logged/Planned control any more (issue #40), so
 * a save never names one and a new row takes the db's `'logged'` default.
 */
export function blankFormValues(): DiveFormInput {
  return {
    date: todayCalendarDate(),
    siteId: null,
    siteName: null,
    centerId: null,
    centerName: null,
    maxDepthM: null,
    durationMin: null,
    timeIn: null,
    avgDepthM: null,
    waterTempC: null,
    airTempC: null,
    visibility: null,
    visibilityM: null,
    waves: null,
    current: null,
    surge: null,
    weather: null,
    entry: null,
    salinity: null,
    waterBody: null,
    tanks: [EMPTY_TANK],
    suit: null,
    suitThicknessMm: null,
    // `[]`, never `null`: `gear` is one of the array fields §6 makes non-nullable, and an
    // empty list already means "no gear recorded" (#58).
    gear: [],
    weightsKg: null,
    weightsFeel: null,
    buddy: null,
    guide: null,
    features: [],
    course: null,
    title: null,
    notes: null,
    rating: null,
  };
}

/**
 * Every field this form has, read off `diveFormSchema` itself rather than typed out here a
 * second time — the same rule `carryOver.ts`'s `FRESH_FIELDS` follows, so a field added to
 * the schema is seeded into edit mode automatically instead of silently opening blank on a
 * dive that records it.
 */
const FORM_FIELDS = Object.keys(diveFormSchema.shape) as (keyof DiveFormValues)[];

/*
 * `diveToFormValues` below copies a dive's values across by name, which is sound only
 * because every field this form has is also a field a `Dive` has. That proof is
 * `FormFieldsExistOnDive` and it lives in `diveFormSchema.ts` now — the module that
 * declares both types, and whose own unit conversion rests on the identical fact. It used
 * to be declared here, guarding one of the two casts that stand on it.
 */

/**
 * A stored dive's own values, as this form's starting point in `mode="edit"` (Task 7).
 *
 * The counterpart of `initialFormValues` below, and deliberately NOT built on top of
 * carry-over: editing shows the dive's own data (`carryOverSource` returns `null` for edit
 * mode, once, so the rule lives in one place). Every field is copied straight across by
 * name — `FORM_FIELDS` above, never a hand-written list — because `DiveFormValues` and
 * `Dive` name the same fields the same way, which the assertion above pins.
 *
 * `tanks` always holds a back gas, because the gas group draws its rows from it
 * (DiveFormGas.tsx) and with none it would offer nothing to fill in. A dive that recorded **no
 * cylinders** gets `blankFormValues()`'s blank on Air, as a new dive does (R14): air alone records
 * nothing, so an untouched save still writes none, and filling in an unfinished dive keeps Air as the
 * default. A dive whose cylinders hold **no back gas** — only a deco — gets one put first that
 * says nothing, not even air (`withBackGasSeeded`, R13): air there would be kept beside the deco
 * (`finalizeTanks`) and turn an untouched save into a write. `toDivePatch` (diveFormSchema.ts)
 * finalizes both sides and pairs the figures against the stored cylinders with that same back
 * gas put first.
 */
function diveToFormValues(dive: Dive): DiveFormInput {
  const blank = blankFormValues();
  const values = { ...blank } as Record<string, unknown>;
  for (const field of FORM_FIELDS) {
    values[field] = (dive as unknown as Record<string, unknown>)[field];
  }
  const seeded = values as DiveFormInput;
  if ((seeded.tanks ?? []).length === 0) return { ...seeded, tanks: blank.tanks };
  return withBackGasSeeded(seeded, 'edit');
}

/**
 * The one dive this form carries values forward from, or `null` when there is none.
 *
 * `dives` is `useDives()`'s own list — "the one read every screen uses" (useDives.ts's own
 * docblock) — passed in rather than read here, so this stays a plain function. The source is
 * the first dive in it dated **on or before today**: `useDives()` already hands back every live
 * dive newest-first (db/dives.ts's `toDives`), and a dive dated ahead of today — a date typed
 * wrongly, or a plan an older build stored — sorts ahead of every real one in that order, so
 * the first entry alone would carry values from a dive that has not happened. No second sort:
 * reusing the one order `useDives()` already establishes is the whole point (this screen's own
 * "Consumes" line, and the brief's own "do not add a second read path").
 *
 * "On or before" is `daysBetweenCalendarDates` (domain/datetime.ts), never a comparison of the
 * raw strings: that function is the one reader of a `YYYY-MM-DD` value (§4.1), it counts whole
 * days in a fixed frame, and it answers `null` for a date it cannot read — which is not a
 * source either, rather than a guess about which side of today it falls on. `today` is
 * `todayCalendarDate()`, the same owner `blankFormValues` asks for the new dive's own date.
 *
 * `null` in `mode="edit"`, which shows a dive's OWN stored data (Task 7) and never
 * carry-over — so "edit mode carries nothing" is decided here, once, rather than re-checked
 * at every later site that would otherwise need to know it.
 */
function carryOverSource(mode: 'create' | 'edit', dives: Dive[]): Dive | null {
  if (mode !== 'create') return null;
  const today = todayCalendarDate();
  return (
    dives.find((d) => {
      const daysAgo = daysBetweenCalendarDates(d.date, today);
      return daysAgo !== null && daysAgo >= 0;
    }) ?? null
  );
}

/**
 * A fresh entry's starting values (Task 6): `blankFormValues()` — see its own docblock —
 * merged with whatever `carryOverFrom` (domain/carryOver.ts) carries forward from `source`.
 * `carryOverFrom(null)` returns `{}`, so a `null` source (a first-ever dive, or edit mode)
 * leaves the blank baseline exactly as it is.
 *
 * `tanks` is taken from the spread as carried — `[]`, or a deco with no back gas, included —
 * and the back gas is put in front of it afterwards (`withBackGasSeeded`, in `seedStateFor`),
 * once the carried marks are known, so the marks stay on what was carried and the back gas put
 * first wears none. `[]` is a legitimate value on the previous dive — "an empty array already
 * means no cylinders recorded" (DESIGN.md §6) — but the gas group, which draws its rows from the
 * back-gas cylinder the form holds, would offer no gas, no cylinder and no pressures to fill in;
 * two divers who both left the group untouched would also see different forms purely because of
 * what their previous dives happened to record. What the previous dive recorded is a fact about
 * that dive, not about this one.
 *
 * `offeredGear` is the ids of the diver's gear items the form offers (`offeredGearIds`,
 * domain/gear.ts — the rule the *My gear* tiles draw by too, so the seed never chooses an item
 * the grid does not offer): only those carry into `gear` (#58), so a retired item, a deleted
 * one and an id this device has never seen stay on the previous dive.
 *
 * Callers must not treat this as a one-shot read: `useDives()` starts empty and resolves
 * asynchronously (`useLiveQuery`'s own initial state, well after this screen's first
 * render), so `source` — and therefore this function's result — can change after mount. The
 * same holds for `offeredGear`, which `useGearItems()` answers on its own schedule, before or
 * after the dives: until it has, nothing is offered and nothing carries into `gear`. See the
 * render body below for how both reach the live form via `useForm`'s `values` option rather
 * than `defaultValues` alone.
 */
function initialFormValues(source: Dive | null, offeredGear: ReadonlySet<string>): DiveFormInput {
  return { ...blankFormValues(), ...carryOverFrom(source, undefined, offeredGear) };
}

/**
 * The one **scalar** a reseed compares for the gear half of the seed (`SeedState.offeredKey`):
 * the offered ids in a fixed order, in create mode, where carry-over reads them; `''` in edit
 * mode, whose seed is the dive's own list and reads none.
 */
function offeredKeyOf(mode: 'create' | 'edit', offeredGear: ReadonlySet<string>): string {
  return mode === 'edit' ? '' : JSON.stringify([...offeredGear].sort());
}

/**
 * Whether a starting value counts as something DESIGN.md §0.6's return mark
 * should mark, as opposed to a field that merely was not touched. `0` and `false` are
 * real, meaningful carried values (a diver who dove with zero weight still had that as
 * their last dive's actual answer) and must count — only
 * `null`/`undefined`/a whitespace-only string mean "carry-over had nothing to say
 * here," the same "empty means absent, not a value" line `diveFormSchema.ts`'s own
 * `optionalNumber`/`optionalText` already draw for the opposite direction (a value
 * reaching the schema, not leaving it).
 *
 * An **empty array** is deliberately not on that list, and `gear` and `features` are the
 * fields it matters for: `[]` is a real recorded value meaning "none" (§6), so a previous dive
 * that recorded none genuinely carried that answer forward. Neither list has one row for a
 * mark and a clear to sit on — their marks are on tiles, per member (`MARKED_WITH_TRAINING`,
 * `carriedGearMarks`) — so this is stated rather than special-cased.
 */
function hasCarriedValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
}

/**
 * Every `FieldPath<DiveFormInput>` this form's starting values actually carried
 * something into, so `ControlledTextField` below can show DESIGN.md §0.6's chip
 * without either this screen or `FormField.tsx` guessing at WHY a field is carried.
 *
 * Built from `CARRIED_FIELDS` (Task 3, `domain/carryOver.ts`) alone, never a second
 * hand-typed field list — the exact defect that module's own docblock already warns
 * against for `FRESH_FIELDS`. `tanks` is the one entry that is an array rather than a
 * leaf value ("tanks is named here, but carries only *most* of itself," per
 * `CARRIED_FIELDS`'s own docblock); its own keys are read off whatever tank object is
 * actually there rather than a hand-typed second copy of `tankFormSchema`'s shape, so
 * a cylinder field added later is covered automatically. Every other `CARRIED_FIELDS`
 * entry without a `ControlledTextField` anywhere on this screen (`siteId`/`centerId`,
 * which have no input of their own yet; `entry`/`salinity`/`waterBody`/`suit`/tank
 * `material` and `configuration`, which render as `OptionChips`; `gear`, whose marks are its
 * tiles' (`carriedGearMarks`)) still gets a correct entry in the returned set — one a chip or a
 * tile reads, or simply one nothing currently reads — rather than being silently skipped here
 * and needing this function revisited the day one of those fields grows a chip of its own.
 */
function computeCarriedPaths(values: DiveFormInput): Set<string> {
  const paths = new Set<string>();
  for (const field of CARRIED_FIELDS) {
    if (field === 'tanks') {
      // Read before the back gas is put in front of the carried cylinders (`seedStateFor`): it
      // holds the form's own defaults (the back role, air since #44), and a default is not
      // something the last dive said.
      values.tanks?.forEach((tank, index) => {
        for (const key of Object.keys(tank)) {
          if (hasCarriedValue((tank as Record<string, unknown>)[key])) {
            paths.add(`tanks.${index}.${key}`);
          }
        }
      });
    } else if (hasCarriedValue(values[field])) {
      paths.add(field);
    }
  }
  return paths;
}

/** §6's id and name of one place, as a gesture left them: a pick's own two, or neither after *Clear*
 * — `null` rather than `''`, which is how a seed spells an absent name. */
interface PlacePair {
  id: string | null;
  name: string | null;
}

/**
 * Everything this screen derives from the one dive it was seeded by — the dive carry-over
 * came from in create mode, the dive being edited in edit mode — kept together so the three
 * pieces can never disagree about which dive they describe.
 */
interface SeedState {
  /**
   * The seed dive's own id, or `null` when there is none (a first-ever dive; an edit whose
   * dive has not arrived from `useDives()` yet) — the one **stable scalar** the render
   * body's re-derivation gate compares. Deliberately the id and not the dive, nor the
   * values derived from it: `useDives()` rebuilds every object it hands back on every
   * render, so any object here would compare unequal forever and the gate would never
   * close. See the render body for what that cost.
   */
  sourceId: string | null;
  /**
   * The unit system these `values` are expressed in — the second scalar the render body's
   * gate compares, alongside `sourceId`.
   *
   * It has to be compared, because `useUnitSystem()` resolves asynchronously exactly as
   * `useDives()` does: the first render of this screen always sees the metric default, and
   * an imperial diver's real preference arrives a moment later. Without this the form would
   * seed a dive's metre figures under `ft` labels and never correct itself — the mislabelled
   * form this whole task exists to prevent, arrived at through a race rather than a missing
   * conversion. A string, so it compares by value and the gate closes on the next render.
   */
  units: UnitSystem;
  /**
   * The gear items these `values` were seeded with as offered (`offeredKeyOf`) — the third
   * scalar the render body's gate compares, for the same reason as `units`: `useGearItems()`
   * resolves on its own schedule, before or after `useDives()`, and a seed taken before it had
   * answered offered nothing, so it carried no gear (#58). Without this a diver whose gear list
   * arrived after their last dive would open every new dive holding none of it. A string, so it
   * compares by value and the gate closes on the next render.
   */
  offeredKey: string;
  /**
   * **The place this new dive was opened from, as these `values` hold it** (#157, `placeKeyOf`) — the
   * fourth scalar the gate compares, `''` for a dive opened from *+*. `null` is a seed taken before the
   * place had been read: it is replaced once the read is in, whatever it says. `awaited site` while that
   * place is still on its way (#181).
   */
  placeKey: string | null;
  /**
   * That place, or `null` without one. **Once in, it stays in the seed for good** (`usePlaceToLog`
   * goes on answering it), whatever the diver then does to its row: their own pick or clear is kept over
   * it as any gesture is, and a seed that let go of it would move the rows they left alone. A place that
   * lands after they had already chosen another never gets in.
   */
  place: PlaceToLog | null;
  /** This form's starting values, in the diver's own units (`toDisplayUnits`), held rather
   * than recomputed so `useForm`'s `values` option has a reference that changes only when
   * the seed dive or the unit system really does. */
  values: DiveFormInput;
  /**
   * **The `values` the form was last reset to whole**: these, unless only the place has moved since. A
   * place is laid in field by field (`landedOn`), because a reset does not know a cylinder the diver
   * added, split or took away, and takes the field they are typing in from under them.
   */
  resetTo: DiveFormInput;
  /** DESIGN.md §0.6's carried-mark paths for `values`, minus whatever the diver has since
   * typed over or cleared (`noteTouched`, render body). Always empty in edit mode — see
   * below. */
  paths: ReadonlySet<string>;
  /**
   * Every field whose carried value the diver **threw away** — a group of chips with its clear
   * control, a place with *Clear* in its picker — which is the third state §0.6 asks this form to
   * show: *Not set · cleared*, where a field carry-over never filled reads *Not set* alone.
   *
   * **It is not the complement of `paths`, and that is the whole point.** A field can be
   * unmarked for three different reasons — nothing was carried into it, the diver typed over
   * what was, or the diver threw what was away — and until M1h the first and the third were
   * the same empty row. The app knew which was which and never said, so a diver who
   * deliberately discarded a carried site could not tell that from the form simply not having
   * one.
   *
   * **It survives a reseed, exactly as `typed` below does and for the same reason**: the seed
   * decides the values and the marks, and a gesture the diver made is not the seed's to
   * re-decide. It has one extra reason of its own, which is that `resetOptions.keepDirtyValues`
   * keeps the emptied VALUE across that reseed — so without this the row would keep the blank
   * and lose the sentence explaining it, which is precisely the state this set exists to end.
   *
   * Every gesture that puts a value into a field takes the field back out of here (typing, a
   * picked suggestion or place, a chosen chip), because the tag is a claim about
   * what the row holds and a claim about a row holding a value is false. `OptionChips` and
   * `PlaceField` refuse to draw the tag over a non-empty value regardless — see either's own
   * render body — so the two halves of that guarantee sit on both sides of the boundary.
   */
  cleared: ReadonlySet<string>;
  /**
   * Every field the diver has typed into or cleared on this form, ever — and the one part of
   * this state that **survives a reseed**.
   *
   * **It does not protect what the diver typed, and must not be read as though it did.**
   * `resetOptions.keepDirtyValues` (below) is what does that; this set feeds one thing only —
   * `paths`, and therefore §0.6's return marks. A screen elsewhere once cited it as the
   * sibling of a value-protecting flag, which is exactly the misreading this paragraph exists
   * to prevent.
   *
   * **Three screens hold a draft over an asynchronous read and protect it three different
   * ways** (§4.1's "a deliberate near-duplicate names its siblings"), because each has a
   * different thing available to compare: here, the form library already tracks which fields
   * the diver moved, so `keepDirtyValues` needs no flag; `countTyped`
   * (SettingsScreen.tsx) has neither a form library nor an identity — the stored count IS the
   * value — so it has to remember the gesture explicitly. Unifying them would be its own bug.
   *
   * The chip means "this came from your last dive" and must mean nothing else. `useDives()`
   * resolves after the first render, so a diver who taps `+` and starts typing immediately is
   * typing into a form whose carry-over has not landed yet; when it does, `keepDirtyValues`
   * correctly keeps what they typed — and `computeCarriedPaths` was then run over the
   * carry-over values and marked that field `carried` anyway, offering an `×` that would
   * clear a value the diver had entered themselves. Filtering the recomputed set by this one
   * is what stops that: a field the diver has touched can never be re-marked, whatever
   * arrives afterwards.
   *
   * Kept here rather than read from react-hook-form's `dirtyFields` because `dropCarried`
   * already runs on exactly these two gestures for exactly these fields, and one path is
   * cheaper to keep honest than two. It is also strictly the more conservative signal:
   * `dirtyFields` compares against the CURRENT defaults, so a value re-synced from carry-over
   * can stop being dirty, where having been typed is a fact that does not expire.
   */
  typed: ReadonlySet<string>;
  /**
   * **Every field the dive's paired SITE is currently answering for, rather than carry-over**
   * — §2.1's site defaults (`domain/siteDefaults.ts`), and the third thing that **survives a
   * reseed**.
   *
   * Drawn as *from the site* at the row's end on the *Fill in* page. Only a row where the site said
   * something the last dive did not: where the two agree, the value is still the last dive's, and
   * wears §0.6's return mark. `seedStateFor` asks the site again on every reseed (`answering`), so the
   * two are never said of one row.
   *
   * **It is not a member of `typed` and must never become one**, which is the distinction the
   * whole rule turns on. `typed` is permanent — having been typed is a fact that does not
   * expire — and this is *revisable*: switching sites recomputes it wholesale, and unpairing
   * empties it. A site fill recorded as "typed" would make the second site pick refuse to
   * overwrite the first site's answer, which is §2.1's rule failing at exactly the moment it
   * is named for. The two can never overlap either: a pick that answers for a typed field
   * releases it (`SiteDefaultAnswer.released`, #53) and the form takes it out of `typed` in the
   * same update, and `noteTouched` takes a field back out of here the moment the diver touches it.
   *
   * In edit mode it fills only when the diver moves the dive to another site (#53): opening a
   * stored dive asks the catalogue nothing — see `applySiteDefaults`.
   */
  fromSite: ReadonlySet<string>;
  /**
   * **Each place the diver answered, as the pair their gesture left** — DESIGN.md §6's id and name,
   * or neither of them after *Clear* — and the fourth thing that **survives a reseed**.
   *
   * This one protects a VALUE, which none of the three above does, and
   * `resetOptions.keepDirtyValues` cannot do it: that keeps a field react-hook-form has RECORDED as
   * dirty, and a write whose value equals the current seed's records nothing at all. So whichever
   * half the seed happened to hold already was re-synced alone, and the dive was saved holding one
   * place's id under another's name — §10's own autocomplete defect, arriving through a race instead
   * of through a keystroke. A pick of the name carry-over had put in the row without an id lost the
   * name; a pick of the last dive's own place, or a *Clear* over a row that opened empty, lost the
   * id. §6's snapshot is a pair or it is nothing, so the two halves cross a reseed together.
   *
   * **Substituted into the seed rather than written over the form**, which is what makes it a
   * member of this state and not an effect: `seedStateFor` puts the pair into the values
   * react-hook-form resets to, so no repair has to race the reset that caused the problem. The
   * price is that the form no longer differs from its seed there, which `pairsOverrule` answers for.
   * §0.6's mark needs nothing from it: the gesture that set the pair dropped the mark and recorded
   * the field in `typed`, which no reseed re-marks.
   *
   * **Revisable, like `fromSite` and unlike `typed`**: every pick and every *Clear* rewrites it.
   * `buddy` and `guide` never appear — they have no id column to pair with (`pairedIdField`).
   */
  pairs: ReadonlyMap<SuggestedField, PlacePair>;
  /**
   * Whether `pairs` changed what this seed holds. After a pick the form then equals its seed in both
   * halves, so `formState.isDirty` cannot see the diver's place, and the question before a half-written
   * dive is thrown away reads this beside it.
   */
  pairsOverrule: boolean;
  /**
   * **What the dive inherited for the three rows a site speaks for** — the previous dive's values
   * in create mode (never those of the site the dive was opened from, #157, so clearing that site falls
   * back to them), the stored dive's in edit mode — exactly as the source said them, before the
   * water body's rule (#53) wrote anything. `siteDefaultFills` and `salinityFor` read this as
   * their `inherited`, never `values`: a salinity the rule filled in would otherwise come back as
   * one the last dive carried, and earn a carried mark it has no right to.
   */
  inherited: InheritedValues;
  /**
   * The rows whose value the **water body** supplied (#53): only ever `salinity`, drawn with
   * *from the water body* at the row's end rather than a carried mark. Revisable like `fromSite`:
   * every gesture that decides the salinity again rewrites it, and a diver's own tap removes it.
   */
  fromWaterBody: ReadonlySet<string>;
  /**
   * **The site whose water the last gesture brought** (#53), or `null` while no gesture has said:
   * then it is the site the dive was opened from (`place`), if any. `site` is `null` after a *Clear*,
   * and when the catalogue had nothing to read. `siteAnswering` reads the two together.
   *
   * With `held` this is everything the three rows a site speaks for are made of beside the last dive,
   * so they are worked out again over every seed (`answersOver`) instead of trusting the form to have
   * kept them.
   */
  answering: { readonly site: SiteDefaults | null } | null;
  /**
   * **What the diver's own taps put in those three rows**, `null` for one they emptied. A tapped water
   * body holds the salinity it brought as well, since the two are one answer, unless that is the site's
   * (`holdBrought`). A site that knows a row takes it out of here (#53).
   */
  held: ReadonlyMap<SiteDefaultField, string | null>;
  /**
   * **The *My gear* tiles the diver has pressed on this form, either way** (#58) — the per-tile
   * half of what `typed` is for a row, and like it **permanent and carried through every reseed**.
   *
   * A pressed tile never wears the return mark again on this form, even chosen again
   * (`carriedGearMarks`): the owner's call on ruling R8 (2026-12-01), so a carried tile behaves as
   * #63's Training does and as every carried row does once the diver touches it. `gear` is one
   * field with a mark per member, so `typed` — which takes a whole field's mark — cannot hold this
   * without dropping every other carried tile's mark too. Ids, not paths; an id the seed did not
   * carry is recorded as well, so a newer seed that carries it later cannot mark a tile the diver
   * already chose themselves.
   */
  pressedGear: ReadonlySet<string>;
}

/** The three rows a site speaks for, as the form holds them. */
type SiteAnswers = Pick<DiveFormInput, SiteDefaultField>;

/** The site that answers for the dive's water and entry now: the one the last gesture brought, or until
 * there is one, the site the dive was opened from (#157). */
function siteAnswering({ answering, place }: Pick<SeedState, 'answering' | 'place'>): SiteDefaults | null {
  if (answering !== null) return answering.site;
  return place?.kind === 'site' ? place.place : null;
}

/**
 * What the site and the last dive say of the rows the diver did not tap. `held` is what they tapped
 * since, so it is passed as kept and the site overrides none of it. In edit mode, nothing until the
 * diver brings another site: a stored dive's water is its own record until then.
 */
function fillsBeside(
  mode: 'create' | 'edit',
  { answering, place, held, inherited }: Pick<SeedState, 'answering' | 'place' | 'held' | 'inherited'>,
): readonly SiteDefaultFill[] {
  if (mode === 'edit' && answering === null) return [];
  const tapped = new Set<string>(held.keys());
  return siteDefaultFills(siteAnswering({ answering, place }), inherited, tapped, Object.fromEntries(held), tapped).fills;
}

/** `values`' three rows with the answers laid over them. */
function answersOver(values: DiveFormInput, held: SeedState['held'], fills: readonly SiteDefaultFill[]): SiteAnswers {
  const said = new Map([...held, ...fills.map((fill) => [fill.field, fill.value] as const)]);
  const row = (field: SiteDefaultField) => (said.has(field) ? said.get(field) : values[field]);
  return { entry: row('entry'), salinity: row('salinity'), waterBody: row('waterBody') };
}

/**
 * **Holds a salinity with the water body the diver tapped, where that water brings it by itself.** One
 * only the site gives it is the site's, and goes when the site does.
 */
function holdBrought(held: Map<SiteDefaultField, string | null>, salinity: string | null, inherited: InheritedValues): void {
  const own = salinityFor({ waterBody: held.get('waterBody'), typed: undefined, site: null, inherited });
  if (own.value === salinity) held.set('salinity', salinity);
  else held.delete('salinity');
}

/**
 * **The places the diver answered, put back into the seed the form is about to be reset to** — the
 * `SeedState.pairs` half of a reseed, and the only place a seed is overruled by
 * something the diver did rather than by something the seed said.
 *
 * Values only, and §0.6's mark has nothing to ask of it: every pair is set by a pick or a *Clear*,
 * which has already dropped the mark and recorded the field in `typed`, which no reseed re-marks.
 *
 * `values` itself is returned when there is nothing to put back.
 */
function withPairs(
  values: DiveFormInput,
  pairs: ReadonlyMap<SuggestedField, PlacePair>,
): { values: DiveFormInput; pairsOverrule: boolean } {
  // A keyed-write `Record`, because these fields are
  // named by a value rather than written literally, and `DiveFormInput` has no index signature
  // to write them through.
  const kept = { ...values } as Record<string, unknown>;
  let pairsOverrule = false;
  for (const [field, { id, name }] of pairs) {
    const idField = pairedIdField(field);
    if (idField === null) continue;
    if (kept[idField] === id && kept[field] === name) continue;
    kept[idField] = id;
    kept[field] = name;
    pairsOverrule = true;
  }
  return { values: pairsOverrule ? (kept as DiveFormInput) : values, pairsOverrule };
}

/**
 * **An ocean dive is saved salt** (#53), whatever the hidden Salinity row holds — the one place a
 * gesture could not reach it: a salinity chosen by hand before carry-over landed an ocean
 * underneath it (the final review's third finding). New dives only: a stored dive is saved as the
 * diver left it, so one stored before the rule with *fresh* keeps it until its water is changed.
 */
function oceanIsSalt(values: DiveFormValues): DiveFormValues {
  return isOcean(values.waterBody) ? { ...values, salinity: 'salt' } : values;
}

/** The three rows a site speaks for, as a form holds them — what `inherited` keeps. */
function placeColumns(values: DiveFormInput): InheritedValues {
  return { entry: values.entry, salinity: values.salinity, waterBody: values.waterBody };
}

/** What `usePlaceToLog` answers: the place a new dive was opened from, and whether the last dive's
 * other place comes along. */
type OpenedAt = ReturnType<typeof usePlaceToLog>;

/** The one **scalar** a reseed compares for the place (`SeedState.placeKey`): what the seed takes from
 * it, spelled as a string. */
function placeKeyOf({ ready, pressed, awaited, carriesOther }: OpenedAt): string | null {
  if (!ready) return null;
  if (pressed === null) return awaited === null ? '' : `awaited ${awaited}`;
  const { id, name } = pressed.place;
  const water = pressed.kind === 'site' ? [pressed.place.entry, pressed.place.salinity, pressed.place.waterBody] : [];
  return JSON.stringify([pressed.kind, id, name, carriesOther, water]);
}

/** Each kind of place as the form holds it: §6's pair of an id and the name it had. */
const PLACE_FIELDS = {
  site: { id: 'siteId', name: 'siteName' },
  center: { id: 'centerId', name: 'centerName' },
} as const;

/** The seed's values with one kind of place set, or emptied. */
function withPlace(values: DiveFormInput, kind: PlaceKind, place: { id: string; name: string | null } | null): DiveFormInput {
  const { id, name } = PLACE_FIELDS[kind];
  return { ...values, [id]: place?.id ?? null, [name]: place?.name ?? null };
}

/** Every field a place has a say in: its own pair, the other place's, and the water and entry of a site. */
const PLACE_SEEDED_FIELDS = ['siteId', 'siteName', 'centerId', 'centerName', ...SITE_DEFAULT_FIELDS] as const;
type PlaceSeededField = (typeof PLACE_SEEDED_FIELDS)[number];
const PLACE_SEEDED: ReadonlySet<string> = new Set(PLACE_SEEDED_FIELDS);

/**
 * **A seed in which only the place is new** (#181): it lands seconds after the form opened, and over
 * whatever the diver has done by then. So the form is not reset to it, and the marks outside the place's
 * own fields stay as they are, since a cylinder's follow it through every split and removal.
 */
function landedOn(before: SeedState, next: SeedState): SeedState {
  const paths = new Set([...before.paths].filter((path) => !PLACE_SEEDED.has(path)));
  for (const path of next.paths) if (PLACE_SEEDED.has(path)) paths.add(path);
  return { ...next, resetTo: before.resetTo, paths };
}

/**
 * **A salinity that only came with the water body the diver tapped gives way to the site's**, when the
 * site lands after the tap (#181): as it would have, had the site been there first (`onWaterBodyPicked`).
 */
function heldAt(place: PlaceToLog, { held, typed, inherited }: Pick<SeedState, 'held' | 'typed' | 'inherited'>): SeedState['held'] {
  // One the diver chose themselves is in `typed`; a tap on the water body takes it out of there.
  if (place.kind !== 'site' || !held.has('waterBody') || !held.has('salinity') || typed.has('salinity')) return held;
  const { value } = salinityFor({ waterBody: held.get('waterBody'), typed: undefined, site: place.place, inherited });
  const now = new Map(held);
  holdBrought(now, value, inherited);
  return now;
}

/**
 * This form's starting values, and DESIGN.md §0.6's carried-mark paths for them.
 *
 * The mark means "this came from your LAST DIVE", so edit mode marks nothing at all: it
 * shows the dive's OWN stored data (`diveToFormValues`), and a field holding what it has
 * always held is not carried from anywhere. Create mode marks whatever carry-over actually
 * filled in, and a `null` source — a diver's first-ever dive — marks nothing either.
 *
 * `mode` is read here rather than only through `carryOverSource`, because the two modes now
 * seed from different dives entirely (the previous dive versus this one); the ONE thing
 * that is not re-decided here is which dive create mode carries from, which stays
 * `carryOverSource`'s alone.
 *
 * `typed`, `cleared` and `pressedGear` (#58) are carried in and back out untouched; `typed` is
 * subtracted from the marks on the way, and `pressedGear` from
 * the gear tiles' marks at render (`carriedGearMarks`): see `SeedState.typed` for the race that closes,
 * and `SeedState.cleared` for why the third state has to outlive a reseed too. A reseed re-derives
 * everything the SEED decides and nothing the DIVER or a site they PICKED decided.
 *
 * **The water, the salinity and the entry are worked out here by the rule a pick follows**
 * (`siteDefaultFills`), against THIS seed: once with only the place the dive was opened from, which is
 * the seed's own `values`, and once with what the diver's gestures left (`answering`, `held`), which the
 * form writes over them. So a row the site says nothing of follows a newer dive, a row it answers does
 * not, and the values, the marks, `fromSite` and `fromWaterBody` come out of one answer.
 *
 * `pairs` changes a VALUE of the seed rather than a mark: §6's snapshot pair, since the place a diver's
 * own gesture set or cleared is not the seed's to re-decide. `withPairs` above owns what it does; see
 * `SeedState.pairs` for why it cannot be a `shouldDirty` flag like everything else the
 * diver moves.
 *
 * **`at` is the place the dive was opened from** (#157), laid over carry-over: its own pair, unmarked
 * even where the last dive was there too; the last dive's other place only when `carriesOther`; and
 * from a site, what it knows of its water and way in, by the rule a pick follows
 * (`siteDefaultFills`). Being in the seed, none of it is the diver's work, so leaving asks nothing.
 * `placed` is the place the previous seed held (`SeedState.place`), which tells a place that lands only
 * after the diver chose their own from one that was in already.
 *
 * **A place that is still on its way leaves its row empty** (#181): the last dive's own there would
 * name a place this dive is not at, until the right one took over.
 */
function seedStateFor(
  mode: 'create' | 'edit',
  seed: Dive | null,
  units: UnitSystem,
  offeredGear: ReadonlySet<string>,
  at: OpenedAt,
  placed: PlaceToLog | null = null,
  typed: ReadonlySet<string> = new Set<string>(),
  cleared: ReadonlySet<string> = new Set<string>(),
  fromSite: ReadonlySet<string> = new Set<string>(),
  pairs: ReadonlyMap<SuggestedField, PlacePair> = new Map<SuggestedField, PlacePair>(),
  fromWaterBody: ReadonlySet<string> = new Set<string>(),
  answering: SeedState['answering'] = null,
  tapped: SeedState['held'] = new Map<SiteDefaultField, string | null>(),
  pressedGear: ReadonlySet<string> = new Set<string>(),
): SeedState {
  const sourceId = seed?.id ?? null;
  const offeredKey = offeredKeyOf(mode, offeredGear);
  const placeKey = placeKeyOf(at);
  // Every seed goes through `toDisplayUnits` (diveFormSchema.ts) on its way in, and only
  // here: from this point down the form holds the figures the diver reads and types, and
  // SI reappears on the far side in `toNewDiveInput`/`toDivePatch`. One function applied at
  // the two call sites below, so neither branch can forget it — a create-mode form seeded in
  // metres under `ft` labels and an edit-mode one are the same bug.
  const seedValues = (values: DiveFormInput): DiveFormInput => toDisplayUnits(values, units);
  const siteAnswered = new Set(fromSite);
  // Not of a salinity the diver tapped, which an ocean dive may have hidden behind its own for a while.
  const waterAnswered = new Set([...fromWaterBody].filter((field) => !typed.has(field)));
  const noteSource = ({ field, fromSite: site, fromWaterBody: water }: SiteDefaultFill) => {
    if (site) siteAnswered.add(field);
    else siteAnswered.delete(field);
    if (water) waterAnswered.add(field);
    else waterAnswered.delete(field);
  };
  if (mode === 'edit') {
    const values = seedValues(seed === null ? blankFormValues() : diveToFormValues(seed));
    const inherited = placeColumns(seed === null ? blankFormValues() : diveToFormValues(seed));
    fillsBeside('edit', { answering, place: null, held: tapped, inherited }).forEach(noteSource);
    const paired = withPairs(values, pairs);
    return {
      sourceId,
      units,
      offeredKey,
      placeKey,
      place: null,
      // A `null` seed in edit mode means the id names no live dive at all, and the blank form
      // is what shows for it; `onValid` below refuses to write anything without a real dive,
      // so a form that opened blank can never save its blanks over a dive it never loaded.
      //
      // It used to mean one more thing — "the dive has not arrived yet" — and those two were
      // indistinguishable here, so the blank form was also what a diver saw over their own
      // real dive for the renders before `useDives()` answered. That case no longer reaches
      // this branch: the screen holds a frame instead until `resolved` (M1f, see the render
      // body), so a blank form is now only ever the answer to a dive that is genuinely gone.
      // Pinned here too, and it is not a formality: edit mode reseeds when the unit preference
      // arrives, from the stored dive as it is by then, so a diver who pairs a stored name to a
      // catalogue row can have that pair split by a sync that moved the dive meanwhile.
      ...paired,
      resetTo: paired.values,
      paths: new Set<string>(),
      // **Both diver-side sets pass straight through here, and `cleared` is empty in edit mode
      // by consequence rather than by decree.** It could only gain a member by emptying a carried
      // value — a marked group's ring, *Clear* over a marked place — and `paths` above is empty, so
      // there is nothing to blank and blanking it would be a second statement of a rule the line above
      // already makes. (It was written as an explicit `new Set()` first; deleting that line changed no
      // test, which is what an unreachable branch looks like, and §10's remedy for one is to remove it
      // rather than to defend it.)
      cleared,
      typed,
      fromSite: siteAnswered,
      pairs,
      inherited,
      fromWaterBody: waterAnswered,
      answering,
      held: tapped,
      pressedGear,
    };
  }
  // One the diver chose while the place was still being read is the later gesture: theirs stands, and
  // the form goes on as *+*'s.
  const refused = placed === null && at.pressed !== null && typed.has(PLACE_FIELDS[at.pressed.kind].id);
  const place = refused ? null : at.pressed;
  const lastSeed = seedValues(initialFormValues(seed, offeredGear));
  const inherited = at.awaited === null ? lastSeed : withPlace(lastSeed, at.awaited, null);
  const carried =
    place === null || at.carriesOther ? inherited : withPlace(inherited, place.kind === 'site' ? 'center' : 'site', null);
  const seeded = withBackGasSeeded(carried, 'create');
  // The carried cylinders' marks move one place on when the back gas went in front of them.
  const inserted = (seeded.tanks?.length ?? 0) > (carried.tanks?.length ?? 0) ? [0] : [];
  const marked =
    seed === null ? new Set<string>() : shiftTankPaths(computeCarriedPaths(carried), { inserted });
  for (const field of typed) marked.delete(field);
  let values = seeded;
  if (place !== null) {
    values = withPlace(values, place.kind, place.place);
    marked.delete(PLACE_FIELDS[place.kind].id);
    marked.delete(PLACE_FIELDS[place.kind].name);
  }
  // **The water body sets the salinity** (#53): a last dive that named a lake and no salinity
  // seeds fresh, *from the water body*, and one in the ocean seeds salt behind a hidden row, even
  // over a fresh stored before the rule existed. The site the dive was opened from answers here too.
  const last = placeColumns(seeded);
  const held = placed === null && place !== null && answering === null ? heldAt(place, { held: tapped, typed, inherited: last }) : tapped;
  const opened = { answering: null, place, held: new Map<SiteDefaultField, string | null>(), inherited: last };
  values = { ...values, ...answersOver(values, opened.held, fillsBeside('create', opened)) };
  // §6's pair outranks carry-over's, and the place the dive was opened from. Its row is already
  // unmarked: the gesture that set it is in `typed`.
  const paired = withPairs(values, pairs);
  values = paired.values;
  const fills = fillsBeside('create', { answering, place, held, inherited: last });
  fills.forEach(noteSource);
  const rows = answersOver(values, held, fills);
  // **A mark says the value is THIS last dive's**, so it is asked of the rows as they stand, against
  // this seed: a site's row that a newer dive agrees with takes the mark a form opened after it would
  // have, and one it does not agree with loses it (#157).
  for (const field of SITE_DEFAULT_FIELDS) {
    if (waterAnswered.has(field) || stated(rows[field]) !== stated(seeded[field])) marked.delete(field);
  }
  return {
    sourceId,
    units,
    offeredKey,
    placeKey,
    place,
    values,
    resetTo: values,
    paths: marked,
    cleared,
    typed,
    fromSite: siteAnswered,
    pairs,
    pairsOverrule: paired.pairsOverrule,
    inherited: last,
    fromWaterBody: waterAnswered,
    answering,
    held,
    pressedGear,
  };
}

/**
 * The chips each fixed-choice field offers, taken straight from `domain/types.ts`'s own
 * `*_VALUES` arrays — the same arrays `Entry`, `Salinity`, `WaterBody`, `Suit` and
 * `TankMaterial` are derived from, and the same ones `diveFormSchema.ts` builds its
 * `optionalPicked` fields out of.
 *
 * This screen used to hold a second copy of all five (`ENTRY_OPTIONS = ['shore', 'boat',
 * 'other']`, and so on), typed as `readonly Entry[]` — which type-checks a list that is
 * MISSING a member perfectly happily. Adding one to the domain therefore produced a chip
 * the diver never saw, and no build error to say so. There is one list now.
 */

/**
 * **Where every field on this form lives, as data — and the checklist a new field joins.**
 *
 * §2.2 divides the form into an always-visible core strip and seven collapsible groups, and
 * until M1h that division existed only as the shape of the JSX below. That was enough while
 * nothing had to ASK the question; §2.2's "a group opens when this dive already has a value in
 * it" is a rule about which fields belong to which group, and a rule needs something to read.
 *
 * **The JSX is still written out by hand and this does not generate it**, deliberately: every
 * row has its own props — a unit, a keyboard, an icon, an autocomplete source — and a generic
 * renderer driven by this table would trade a visible list of thirty fields for a table plus a
 * dispatcher, without removing the per-field decisions. What this buys instead is a question
 * that can be asked and an invariant that can be checked: `DiveFormScreen.test.tsx` asserts
 * that these three lists together name **every** field `diveFormSchema` declares, exactly once,
 * so a field added to the schema and rendered into a group cannot be silently absent from the
 * rule that opens that group. That assertion is the checklist; the last row of the table is
 * where a new field goes.
 *
 * `tanks` is named whole since #44: the group is a field array of cylinders, each with its own
 * rows (DiveFormGas.tsx), and "does it hold a value" is asked of the cylinders together.
 *
 * **The order of this list is §2.2's table, and the screen renders in it.** The JSX below is
 * hand-written, so nothing about a `const` array *makes* it agree — what ties the two together
 * is a test reading the headers off the screen (`draws its groups in the order the layout
 * declares`), and a second one comparing that order against §2.2 written out by hand rather
 * than read back off this line. Both are needed: the first would stay green if this list and
 * the JSX were reordered together into an order §2.2 does not name.
 */
export const FORM_GROUP_IDS = ['times', 'gas', 'conditions', 'water', 'equipment', 'people', 'notes'] as const;

export type FormGroupId = (typeof FORM_GROUP_IDS)[number];

export interface FormGroupSpec {
  /**
   * What the header reads, as a KEY rather than as a word (M3h). Here rather than at the call
   * site so the persisted id and the visible word cannot drift — and a key rather than a
   * string because this `Record` is built when the module is first imported, which is before
   * the diver's language is known and for ever afterwards: a title resolved here would say
   * "Conditions" over a Czech form until the app was killed. `groupProps` resolves it per
   * render, and `useT()` on this screen is what makes that render happen.
   */
  titleKey: TranslationKey;
  /** Every field rendered inside this group. What §2.2's "already has a value in it" is asked
   * of, and nothing else — the group's contents are still the JSX below. */
  fields: readonly FieldPath<DiveFormInput>[];
  /**
   * Whether this group starts open for a diver who has never decided about it (§2.2, M1i:
   * "the groups that a diver fills on most dives open by default").
   *
   * **A starting state, not a special case** — which is the whole reason it is a field on the
   * layout rather than a branch anywhere. It is the LAST thing `defaultOpenGroups` consults:
   * the diver's own memory outranks it in both directions, so a group they collapsed stays
   * collapsed and one they opened stays open, and this answers only the case where the memory
   * says nothing at all.
   *
   * **Required rather than optional**, on §4.1's "derive, or tie at compile time": an eighth
   * group has to state its answer instead of inheriting a default nobody chose for it, and the
   * two groups that carry `true` are then visible as two deliberate calls rather than as the
   * absence of a flag.
   */
  startsOpen: boolean;
}

/**
 * A `Record` keyed by `FormGroupId` rather than an array, so TypeScript requires an entry for
 * every id and an eighth group cannot be added to the list above without one — the same
 * "derive, or tie at compile time" shape `CYLINDERS_PER_CONFIGURATION` (domain/types.ts) uses.
 *
 * **The ids are what gets persisted** (`db/settings.ts`'s `form_groups_open`), which is why
 * they are short opaque words and not the titles: a group renamed for a diver, or translated,
 * must not lose the memory of having been opened.
 */
export const FORM_GROUPS: Record<FormGroupId, FormGroupSpec> = {
  // §2.2's four measurements, and the group M1i gave them back. The strip held max depth,
  // duration and time in until this milestone; they are here with the average depth they belong
  // beside, and the group opens by default because these are what a diver fills on most dives.
  times: { titleKey: 'group.timesDepth', fields: ['maxDepthM', 'avgDepthM', 'durationMin', 'timeIn'], startsOpen: true },
  gas: {
    titleKey: 'group.gas',
    // Open by default for the same reason *Times & depth* is, and holding the two pressures
    // M1i moved back out of the strip: they are read off the cylinder they belong to, which is
    // the thing this group is about.
    //
    // **Second, above *Conditions*** (M1i, the owner's call after using the form): §2.2 records
    // why the pressures could not go back into the core strip — a *Start pressure* row there
    // describes `tanks.0` and says nothing about a second cylinder — so the group moved instead
    // of the fields, and the pressures are two rows further down the screen rather than behind
    // a tap.
    startsOpen: true,
    fields: ['tanks'],
  },
  conditions: {
    titleKey: 'group.conditions',
    startsOpen: false,
    // **Weather leads** (M1i): it is the first thing anyone notices about a dive day. What is
    // left here is what the day was like and nothing else — *entry*, *salinity* and *water body*
    // sit in `water` below, because where you are is a different question from what the day was
    // like.
    fields: ['weather', 'waterTempC', 'airTempC', 'visibility', 'visibilityM', 'waves', 'current', 'surge'],
  },
  // **Where you are, which *Conditions* was answering by accident** (M1i, the owner's call).
  // §2.1 gives all three away by prefilling them from the site's own defaults: they are
  // properties of the place, they carry over, and they are touched about once a trip — so they
  // sit below the group a diver actually fills, rather than above six rows of it.
  //
  // **A group id the stored memory has never heard of, and that needs no special case.** M1i
  // gave `readOpenFormGroups` a third state, and an absent id already means *never decided* —
  // so an M1i-era row saying `{"times": false, "conditions": true}` leaves this group to
  // `startsOpen` below, which is what a new group should get.
  //
  // **No GPS row since #39** (the owner's call of 2026-11-16): a dive's place is its site, and the
  // position is set on the site — on the map page its create page opens (#30; the one way since #162).
  // M2l had put a pin here as "a property of the place"; the site is that place.
  water: {
    titleKey: 'group.waterEntry',
    fields: ['entry', 'waterBody', 'salinity'],
    startsOpen: false,
  },
  equipment: {
    titleKey: 'group.equipment',
    startsOpen: false,
    fields: ['suit', 'suitThicknessMm', 'gear', 'weightsKg', 'weightsFeel'],
  },
  people: { titleKey: 'group.people', fields: ['buddy', 'guide'], startsOpen: false },
  notes: { titleKey: 'group.notesRating', fields: ['title', 'notes', 'rating'], startsOpen: false },
};

/**
 * §2.2's core strip, as M1i shrank it — always visible, so no rule ever has to ask whether one
 * of these is worth opening something for. Listed here only so the invariant above can be
 * checked; the strip's own order is the JSX's.
 *
 * **What identifies a dive, rather than what measures it.** The strip guessed twice before this
 * (§2.2 records both): five fields, which hid *time in* and the two pressures behind a collapse,
 * and then eight, which fixed the hiding by flattening structure that was doing work. Three is
 * the answer that needed the group memory to exist first — nothing is hidden, because the groups
 * that hold the measurements start open, and a diver can now collapse the ones they never fill.
 */
export const CORE_STRIP_FIELDS: readonly FieldPath<DiveFormInput>[] = ['date', 'siteName', 'centerName'];

/**
 * **#63's *On this dive* section**, under the core strip and outside it: what one dive included,
 * always in view, and a training dive's course. Not a group — nothing in it ever folds away — and
 * not in the strip, which says which dive this is rather than what it was. `guide` keeps *People*
 * as its home here; while Training is held it is drawn beside the course as *Instructor*, and only
 * there (`OnThisDiveSection`).
 */
export const ON_THIS_DIVE_FIELDS: readonly FieldPath<DiveFormInput>[] = ['features', 'course'];

/**
 * **Every field on the form, top to bottom** — the core strip, #63's *On this dive* under it, then
 * each group's fields in the order `FORM_GROUP_IDS` renders the groups (2026-11-14). It is what the return key walks
 * (components/FocusChain.tsx): read off the two lists that already state the order rather than
 * written out a third time, so the walk cannot disagree with the screen. It names pickers and
 * chip rows too; only text fields on screen ever register, so those are stepped over.
 */
export const FORM_FIELD_ORDER: readonly FieldPath<DiveFormInput>[] = [
  ...CORE_STRIP_FIELDS,
  ...ON_THIS_DIVE_FIELDS,
  ...FORM_GROUP_IDS.flatMap((id) => FORM_GROUPS[id].fields),
];

/**
 * The fields this form holds but does not put in a row of its own, named so that "every field
 * is somewhere" stays a checkable claim rather than one with a silent exception.
 *
 * `siteId` and `centerId` are §6's half of the site
 * snapshot, written by the pick the *Site* and *Centre* rows hand back (`setPairedId`) and
 * shown as the name on those rows, so there is nothing for a diver to open.
 *
 * **`latitude` and `longitude` were here for two milestones** (M1i–M2l), then on the *GPS* row
 * until #39 took the pair off the dive altogether: a dive's place is its site, and the position is
 * the site's.
 */
export const OFF_FORM_FIELDS: readonly FieldPath<DiveFormInput>[] = ['siteId', 'centerId'];

/**
 * Whether a field holds something a diver would expect to find behind a closed group.
 *
 * **A deliberate near-duplicate of `hasCarriedValue` above, and they differ on exactly one
 * input** (§4.1 asks for the note): an empty array. That function answers "did carry-over say
 * something here", where `[]` is a real recorded answer — a previous dive that genuinely
 * recorded no gear carried that forward. This one answers "is there anything in this group for
 * the diver to see", and an empty gear list selects nothing, which is what an untouched form
 * shows too. Opening the Equipment group for it would open that group on every dive ever
 * logged, which is the same as not having the rule.
 *
 * `0` and `false` count, for the reason `hasCarriedValue` gives: a diver who dove with zero
 * weight recorded that.
 *
 * **A gear list holds something when it names an item this device holds** (#58) — live, retired
 * ones included, since the form draws those first (`resolveGear`). Readers skip the rest: a
 * number, a blank, an id never seen or a deleted item's draw no tile, so they open nothing. `gear`
 * is the diver's items as `useGearItems()` holds them, `[]` until that read has answered.
 */
function holdsValue(value: unknown, path: string, gear: readonly GearItem[]): boolean {
  // The cylinders hold a value when one of them records something: the blank back gas an
  // untouched form shows, on air, is the form's default rather than anything to open a group for.
  if (path === 'tanks') return Array.isArray(value) && value.some((tank) => isRecordedTank(tank as Tank));
  if (path === 'gear') return resolveGear(value, gear).length > 0;
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/**
 * One field's value out of the form's own values, by the path `FORM_GROUPS` names it with.
 * Every path there is a top-level field since #44 named the cylinders whole (`tanks`); the
 * dotted walk stays for a group that names a leaf.
 *
 * Deliberately tiny and deliberately not a dependency: the paths it walks are the ones declared
 * above, so it has to handle a numeric array index and nothing else. It returns `undefined` for
 * a path that leads nowhere, which `holdsValue` above reads as "nothing here".
 */
function valueAtPath(values: DiveFormInput, path: string): unknown {
  let current: unknown = values;
  for (const step of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[step];
  }
  return current;
}

/**
 * Whether a field is drawn in its group on this dive. Every one is except `guide` on a training dive
 * (#63), which is drawn up beside the course as *Instructor* instead — so its value must not open
 * *People* over a group that does not show it, the "group that opens for a value no row shows"
 * this file's placement test is written against.
 */
function drawnInItsGroup(values: DiveFormInput, field: FieldPath<DiveFormInput>): boolean {
  return field !== 'guide' || !hasTraining(values.features);
}

/** A token set as the form holds it — `unknown` until the schema has read it (`tokenSet`). */
function asTokens(value: unknown): string[] {
  return Array.isArray(value) ? (value as string[]) : [];
}

/** Whether a set holds Training — what moves the guide up and shows the course (#63). A member is
 * the word it holds (`wordsOf`): a synced ` training` is Training. */
function hasTraining(features: unknown): boolean {
  return wordsOf(features).includes('training');
}

/**
 * Which of §2.2's groups should be open, before the diver touches anything: **"a group opens
 * when the diver opened it last time, or when this dive already has a value in it"** — and,
 * where they have said neither, when the group starts open (`FormGroupSpec.startsOpen`, M1i).
 *
 * The value half is not a nicety and §2.2 says why: carry-over fills groups nobody touched, so a
 * group holding a carried value the diver cannot see is a hidden field one layer down. It is
 * computed from the form's values and never persisted — it is a fact about THIS dive.
 *
 * The remembered half arrives from `db/settings.ts` through `useOpenFormGroups`, asynchronously,
 * and now carries three states rather than two: open, collapsed, and *nothing said*. Only the
 * third defers to `startsOpen`, which is what makes "open by default" a starting state rather
 * than a rule competing with the diver's own gesture.
 *
 * **Where the two halves meet, open still wins, and that is deliberately unchanged.** A group
 * the diver collapsed opens again if this dive has a value in it — §2.2's second half is about
 * not hiding a value nobody has seen, and M1i did not relitigate it. The consequence is worth
 * knowing rather than discovering: cylinders carry over (§2.1), so on every dive after the first
 * *Gas & cylinders* holds a value and a collapse of that group will not survive to the next
 * dive. *Times & depth* is unaffected — all four of its fields are fresh every dive — which is
 * the case §10's own example is about. If that trade is ever revisited, this line is the whole
 * of it, and the alternative that costs nothing (a collapsed group saying on its header that it
 * holds carried values) is a design job rather than an inversion.
 *
 * **An empty logbook opens every group** (§2.2, M1i), and it is an addition to the *starting
 * state* rather than a change to any of the above. With no dives at all nothing carries and
 * nothing has been remembered, so the two rules that answer for an ordinary dive would leave a
 * first-time diver looking at five closed groups on the one occasion nobody knows what they
 * hold. It sits inside the same `remembered[id] === undefined` guard `startsOpen` does, which is
 * what keeps the precedence untouched: a diver who collapses a group on their very first dive
 * has decided something, and reopening it would be exactly the defect M1i's third state exists
 * to close. The condition decays on its own — it can never be true again once one dive is saved.
 *
 * `logbookEmpty` is asked of the caller rather than inferred from `values`, and the difference is
 * the point: **"the logbook is empty" is not "this form holds nothing".** A new dive on a
 * populated logbook whose previous dive recorded nothing at all holds nothing either, and it must
 * follow the ordinary rule; so must an edit of the only dive there is. The screen answers it from
 * `useDives()`, which it already reads for carry-over — see the call site for why it is gated on
 * that read having resolved. Required rather than optional for `startsOpen`'s own reason: a
 * caller has to state which world it is in instead of inheriting a default nobody chose.
 *
 * **An id in `remembered` that names no group is kept in the returned set and simply matches
 * nothing.** It is a newer build's group (§10's "kept, not refused" — see `readOpenFormGroups`),
 * and the form writes it back untouched rather than deleting a memory it does not understand.
 *
 * `gear` is the diver's items (`useGearItems()`), which the value half needs for one field: a gear
 * list opens *Equipment* only when it names an item the form will draw (`holdsValue`). Required for
 * `logbookEmpty`'s reason.
 *
 * A pure function, so the rule can be swept over every field in the schema without a renderer;
 * the screen's own test then proves each `FormGroup` is actually wired to its own entry, which
 * is the half a pure test cannot see.
 */
export function defaultOpenGroups(
  values: DiveFormInput,
  remembered: Readonly<Record<string, boolean>>,
  logbookEmpty: boolean,
  gear: readonly GearItem[],
): Set<string> {
  const open = new Set<string>(Object.keys(remembered).filter((id) => remembered[id] === true));
  for (const id of FORM_GROUP_IDS) {
    if (remembered[id] === undefined && (logbookEmpty || FORM_GROUPS[id].startsOpen)) open.add(id);
    const shown = FORM_GROUPS[id].fields.filter((field) => drawnInItsGroup(values, field));
    if (shown.some((field) => holdsValue(valueAtPath(values, field), field, gear))) open.add(id);
  }
  return open;
}

export type FormControl = Control<DiveFormInput, unknown, DiveFormValues>;

/**
 * **DESIGN.md §0.6's carried treatment, as one prop rather than four.**
 *
 * A group of chips and a place row need all four pieces — which paths are marked, which were
 * cleared, and the two gestures that move a field between those states — and one given three of them
 * is broken in a way nothing on screen shows: a field that marks but never unmarks keeps saying a
 * value the diver chose was carried, and one that clears but does not record it loses the cleared tag
 * on the next reseed. A typed row takes two, `paths` and `onDrop`: it is emptied on the keyboard,
 * which leaves no tag (#156). Separate optional props are as many chances to pass too few; one is not.
 *
 * That is not hypothetical here. `suitThicknessMm` shipped in M1h with `carriedPaths` and
 * without `onDropCarried`, so its mark could be shown and never dropped, and the suite was
 * green — the same "per-call-site prop hole" the screen's own tests now name.
 *
 * **Handed to every `ControlledTextField`, `ControlledOptionField` and `ControlledPlaceField`,
 * not only the carried ones.** Which fields carry is `CARRIED_FIELDS`' answer
 * (domain/carryOver.ts, §2.1) and `computeCarriedPaths` is what asks it; a row is marked exactly
 * when its own `name` is in `paths`, so a fresh field passed this renders precisely what it
 * rendered before the prop existed. Opting in per call site would be a second, hand-written copy of §2.1's split — the
 * "hand-maintained second list" `carryOver.ts`'s own docblock warns against, one call site
 * over from the file that draws the line — and it is the copy that goes stale the day a field
 * moves from fresh to carried.
 *
 * `onDrop`/`onClear` take the field's own `name` and are given it internally (below), rather
 * than each call site repeating its field name a second time as a plain string beside the
 * `name` prop it already has.
 */
export interface CarryOverControls {
  /** Every path carry-over filled that the diver has not since touched — `SeedState.paths`. */
  paths: ReadonlySet<string>;
  /** Every path whose carried value the diver threw away — `SeedState.cleared`. */
  cleared: ReadonlySet<string>;
  /** The diver put a value here (typed, picked, applied, chose), pressed a chosen chip off, or emptied
   * a typed value on the keyboard, carried or not. */
  onDrop: (name: FieldPath<DiveFormInput>) => void;
  /** The diver pressed a clear: the control on a carried group of chips, or *Clear* in the picker
   * over any place. It leaves *Not set · cleared* only where the value was carried; emptying one of
   * the diver's own is an edit. Whether it was carried is asked when the press lands, never by the
   * caller (#156). */
  onClear: (name: FieldPath<DiveFormInput>) => void;
  /** Cylinders were taken out of or put into the `tanks` array: the later ones' marks move with
   * them and a removed one's marks go (`shiftTankPaths`). */
  onTanksMoved: (move: TankMove) => void;
}

/**
 * **The catalogue row a dive is paired to, or `null` for every way of not having one** — the
 * read behind §2.1's site defaults (`applySiteDefaults`).
 *
 * `getDiveSite` (db/catalogue.ts) owns the read and applies `pickable`, so a row that is
 * tombstoned, merged away or hidden answers `null` exactly as one that has never been pulled
 * does. That is the right collapse rather than a loss of detail: all four mean *the catalogue
 * has nothing to tell this dive*, and §6's `site_name` snapshot is why the dive goes on reading
 * correctly regardless.
 *
 * **The catch is §1 arriving through a by-product**: the dive is the thing being logged, a
 * prefill is a convenience, and a database that could not answer must produce the answer a
 * diver at sea gets anyway rather than an error with nowhere to be shown. Nothing here reaches
 * the save path.
 */
async function pairedSite(id: string): Promise<SiteDefaults | null> {
  try {
    return await getDiveSite(db, id);
  } catch {
    return null;
  }
}

/** The columns of a catalogue row its caption is made of — a site or a centre alike (`formatHeldPlace`). */
type CaptionedPlace = { id: string; country: string | null; dirty: boolean };

interface ControlledPlaceFieldProps {
  control: FormControl;
  name: 'siteName' | 'centerName';
  label: string;
  scheme: ColorScheme;
  /** §0.6's carried treatment — see `CarryOverControls`. */
  carryOver: CarryOverControls;
  /**
   * Sets, or clears, the id paired with this row's name — DESIGN.md §6's `site_id` + `site_name`
   * pair, and §10's rule that the two move together: *"otherwise a dive carries one site's id
   * under another's name."* The screen's `setPairedId`, which also runs §2.1's site defaults.
   *
   * **`name` is the whole pair, not a convenience.** A pick hands over the spelling it is leaving
   * in the row beside the id it is setting, so the screen holds §6's two halves as one fact
   * rather than reading the name back out of the form before the `Controller` has delivered it.
   * `SeedState.pairs` is what it feeds.
   */
  onPairedId: (field: SuggestedField, id: string | null, name: string) => void;
  /** What the picker needs to know about this dive, read at the press — the water and entry a new
   * site inherits, and the paired site a centre is ranked near. */
  diveContext: () => DiveContext;
  /** Whether anyone is signed in, for the caption's *on this phone only*. */
  signedIn: boolean;
  /** The screen's one claim on the picker, shared by both rows — `true` from a press until the
   * form is focused again. See the screen's `pickerOpenRef`. */
  pickerOpenRef: RefObject<boolean>;
  /** Where the place this row is waiting for stands (`comingTo`, in the screen); `null` when none is to come. */
  coming: 'running' | 'failed' | null;
}

/**
 * **The Site and Centre rows** (issue #19): a row that opens *Choose a site* / *Choose a centre*
 * rather than a box to type into. Every name on a dive is a picked or created catalogue row, so
 * there is no way to leave a typed name in the field — #19's fifth defect, closed by having no
 * keyboard here at all.
 *
 * `DateTimeField`'s anatomy: the label leading, the value trailing (the name in Archivo 15 as the
 * other values are set, wrapping and never truncated), a hairline on the top edge, and the
 * `label: value` announcement every read-back row on this form makes. Empty, it reads the form's
 * one empty word, *Not set* (#5). Paired, the caption sits under the name.
 *
 * **A held name ends where every other value on the form ends** (#156): nothing stands after it, and
 * a carried one has the return mark right before it. Only an empty row, plain or cleared, ends in ›,
 * 10 pt after its word and centred on the row: with nothing in it, the › is what says that the row
 * opens a page, and there is no value to line up.
 *
 * **A row whose place is on its way says so where the name will be** (#181): *Downloading…*, and under
 * it that it fills in by itself. When the download failed the row is *Not set* again, and what stands
 * under it says why. It opens the picker meanwhile, and a pick is the answer.
 *
 * **The whole row is the press** (§0.6: "the whole row is the field") — label and value alike,
 * as `FormField`'s card is. The card takes a press nothing inside it takes and is no control of
 * its own to a screen reader (`accessible={false}`); the value slot is the one button, carrying
 * the announcement, *Site: Silfra, carried* where the mark says it to the eye. Held, the whole card
 * fills (#5) — a press on the value slot tells the card so (`held`), since the card never sees that
 * press itself.
 *
 * **The row is cleared in the picker** (#156), on the card that shows the place it holds — carried or
 * picked, because a place that can only be replaced, never emptied, would make a mistaken pick
 * permanent. Clearing empties name and id together, and it leaves *Not set · cleared* only where the
 * value was carried: §0.6's rule that emptying your own value is an edit, not a carry-over thrown
 * away.
 *
 * **A pick goes through the one path that sets §6's pair** (`onPairedId`, the screen's
 * `setPairedId`, which applies §2.1's site defaults). The picker is a page pushed over this form,
 * which stays mounted underneath; the pick, or the clear, comes back through `navigation/placePick.ts`,
 * which is why this row hands it two callbacks.
 *
 * **One press, one picker** — for the two rows together, through the screen's `pickerOpenRef`:
 * a second tap, on this row or the other, before the page has covered the form would push a
 * second picker over the first.
 *
 * **Each row reads the one catalogue row it holds, by id, for the caption** (#36) — never a whole
 * table, and never the other row's: hence one small component per table in front of `PlaceField`.
 * A write to the table still re-runs the read (`useLiveQuery` re-queries on any change to its
 * table, even for one row), so what #36 saves is the size of each re-read — one row by its key
 * rather than the whole catalogue handed over and searched for one id — not how often it happens.
 *
 * The read follows the id, so a pick or a carry-over re-captions the row. **For a frame or two
 * after the id moves, the row has no caption**: the read refuses the previous id's row
 * (`useDiveSite`'s guard) until the new id's answers, where the whole table used to hold the new
 * row already. After a pick that falls behind the picker's own closing animation; it is accepted
 * rather than covered, because the only row in hand during that moment is the wrong place's.
 */
function ControlledPlaceField(props: ControlledPlaceFieldProps) {
  return props.name === 'siteName' ? <SitePlaceField {...props} /> : <CentrePlaceField {...props} />;
}

/**
 * The id half of the row's pair, watched rather than read once: a pick, a clear and carry-over's
 * reseed all move it, and the caption has to follow. `toInputString` is the one owner of reading a
 * raw form value as text; a blank id is no id.
 */
function useHeldPlaceId(control: FormControl, idField: 'siteId' | 'centerId'): string | null {
  const held = toInputString(useWatch({ control, name: idField })).trim();
  return held === '' ? null : held;
}

function SitePlaceField(props: ControlledPlaceFieldProps) {
  const id = useHeldPlaceId(props.control, 'siteId');
  const place = useDiveSite(id);
  return <PlaceField {...props} kind="site" id={id} place={place} />;
}

function CentrePlaceField(props: ControlledPlaceFieldProps) {
  const id = useHeldPlaceId(props.control, 'centerId');
  const place = useDiveCenter(id);
  return <PlaceField {...props} kind="center" id={id} place={place} />;
}

function PlaceField({
  control,
  name,
  label,
  scheme,
  carryOver,
  onPairedId,
  diveContext,
  signedIn,
  pickerOpenRef,
  coming,
  kind,
  id,
  place,
}: ControlledPlaceFieldProps & { kind: PlaceKind; id: string | null; place: CaptionedPlace | null }) {
  const styles = useStyles(scheme);
  // Nothing for a name without an id — a carried value from old data names no row.
  const caption = id !== null ? formatHeldPlace(place, signedIn) : coming === null ? null : comingNote(kind, coming);
  // A finger on the value slot, which the card never sees: the card fills for it all the same (#5).
  const [held, setHeld] = useState(false);

  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const text = toInputString(field.value);
        // A catalogue row with no name is still a place (§6 lets the column be null), so a pair
        // with no spelling reads as the picker's *Selected* card reads it, never as an empty row.
        const unnamed = kind === 'site' ? unnamedSite : unnamedCenter;
        const placeName = text.trim() !== '' ? text : id !== null ? unnamed() : null;
        // `OptionChips`' own guard: the tag is a claim about what the row holds, so it is drawn
        // only over a row that holds nothing.
        const cleared = carryOver.cleared.has(name) && placeName === null;
        const shown = placeName ?? (cleared ? clearedAnnouncement() : coming === 'running' ? t('form.placeDownloading') : notRecorded());
        // What a waiting row says goes into its label whole: a browser has no hints to say it in.
        const waiting = placeName === null && coming !== null;
        const spoken = !waiting ? shown : `${shown}${coming === 'running' ? '' : '.'} ${caption}`;

        // The same guard the other way: the mark is a claim about a value, so it needs one to lead.
        const marked = carryOver.paths.has(name) && placeName !== null;
        // *Clear* in the picker: name and id together. Whether that leaves *Not set · cleared* is
        // `onClear`'s to say when it lands: this row may have been reseeded since it opened the picker.
        const empty = () => {
          carryOver.onClear(name);
          onPairedId(name, null, '');
          field.onChange('');
        };
        const pick = (place: PlacePick) => {
          carryOver.onDrop(name);
          onPairedId(name, place.id, place.name);
          field.onChange(place.name);
        };
        const open = () => {
          if (pickerOpenRef.current) return;
          pickerOpenRef.current = true;
          openPlacePicker({
            kind,
            // What the row holds, so the picker can show it and clear it — as it reads, not tidied.
            selected: placeName === null ? null : { id, name: text },
            dive: diveContext(),
            onPick: pick,
            onClear: empty,
          });
        };

        return (
          <View style={styles.formField}>
            <Pressable
              // Held on the label or on the value, the whole card fills: the value's own press
              // reports the hold (`held`), and the one owner of the fill draws it (#5).
              style={(state) =>
                pressedStyle(styles, 'row', [styles.formFieldRow, styles.formFieldCard])({ ...state, pressed: state.pressed || held })
              }
              onPress={open}
              accessible={false}
              tabIndex={-1}
            >
              <Text style={styles.formFieldLabel}>{label}</Text>
              <View style={styles.formFieldEnd}>
                <Pressable
                  // pressable-parity: held
                  style={styles.formFieldPlace}
                  onPress={open}
                  onPressIn={() => setHeld(true)}
                  onPressOut={() => setHeld(false)}
                  accessibilityRole="button"
                  accessibilityLabel={t(marked ? 'field.labelValueCarried' : 'field.labelValue', { label, value: spoken })}
                  // The label hides what is drawn inside the press, so the caption is said here —
                  // a screen reader hears where the row lives as a sighted diver reads it.
                  accessibilityHint={waiting ? undefined : (caption ?? undefined)}
                >
                  {placeName !== null ? (
                    <CarriedValue carried={marked} scheme={scheme} style={styles.formFieldPlaceName}>
                      {placeName}
                    </CarriedValue>
                  ) : cleared ? (
                    <Text style={styles.formFieldCleared}>{clearedTag()}</Text>
                  ) : (
                    <Text style={styles.formFieldNotSet}>{shown}</Text>
                  )}
                  {caption !== null && <Text style={styles.formFieldPlaceCaption}>{caption}</Text>}
                </Pressable>
                {placeName === null && (
                  <View style={styles.rowMarkAfterGap}>
                    <RowMark kind="page" scheme={scheme} />
                  </View>
                )}
              </View>
            </Pressable>
          </View>
        );
      }}
    />
  );
}

/** What stands under a row whose place is on its way (#181). */
function comingNote(kind: PlaceKind, coming: 'running' | 'failed'): string {
  if (kind === 'site') return t(coming === 'running' ? 'form.siteFillsIn' : 'form.sitesDownloadFailed');
  return t(coming === 'running' ? 'form.centreFillsIn' : 'form.centresDownloadFailed');
}

/** What a picker field reads as while it holds nothing. Deliberately neutral — §1's "only
 * the fields you use", no form-shaming — and deliberately not blank: an empty box would read
 * as a control that failed to load rather than as a field with nothing in it. */
function notRecorded(): string {
  return t('form.notSet');
}

interface ControlledDateTimeFieldProps {
  control: FormControl;
  name: FieldPath<DiveFormInput>;
  label: string;
  mode: 'date' | 'time';
  scheme: ColorScheme;
  /**
   * Whether the diver may leave this field unrecorded — which is what puts the `×` on it.
   *
   * `false` for `date`, the form's one required field (§2.2), which therefore gets no way
   * to empty itself. `true` for `timeIn`, which stays `optionalText` in the schema — a diver
   * who did not note an entry time saves without one, exactly as before.
   *
   * Note this gates the CLEAR affordance only, not the placeholder: both fields are given
   * one, because "what this control says when it holds nothing" is a question even a
   * required field has to answer if it is ever somehow empty, and an empty box would read as
   * a control that failed to load.
   */
  optional?: boolean;
  /** `mode="time"` only: the date the form currently holds, which is the day this time
   * belongs to — see `DateTimeField`'s own `day` prop for the hour a spring-forward date
   * cost when the picker was seeded on today instead. */
  day?: string | null;
  /** The field this row explains (#46). */
  info?: FieldInfoKey;
}

/**
 * A field whose value comes from the platform's date/time picker (`DateTimeField`) instead
 * of the keyboard — DESIGN.md §10, M1d: "Date and time are pickers, so an invalid value
 * cannot be entered."
 *
 * **The form value stays the string.** `DiveFormValues` is untouched: `date` is still the
 * `YYYY-MM-DD` string and `timeIn` still `HH:MM`/null, and the `Date` a picker deals in
 * never reaches this screen — `DateTimeField` converts it through `domain/datetime.ts`,
 * the single owner of both forms. A second representation on the form side is exactly the
 * drift §10 exists to prevent.
 */
function ControlledDateTimeField({ control, name, label, mode, scheme, optional, day, info }: ControlledDateTimeFieldProps) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <>
          <DateTimeField
            name={name}
            label={label}
            info={info}
            value={toInputString(field.value)}
            onChange={field.onChange}
            mode={mode}
            scheme={scheme}
            day={day}
            placeholder={notRecorded()}
            // Clearing is not typing nothing. `null`, which is what a time never recorded is
            // (`blankFormValues`) and what `optionalText` would make of `''` — so an empty time the
            // arrows have only passed through (#155), or one opened by mistake and emptied, leaves the
            // dive as it was and Cancel asks nothing. Left `undefined` for a required field, which then
            // shows no `×` at all.
            onClear={optional === true ? () => field.onChange(null) : undefined}
          />
          <FieldNote message={fieldState.error?.message} scheme={scheme} />
        </>
      )}
    />
  );
}

interface ControlledOptionFieldProps<T extends string | number> {
  control: FormControl;
  name: FieldPath<DiveFormInput>;
  label: string;
  /** The field this chip group explains (#46). */
  info?: FieldInfoKey;
  options: readonly T[];
  displayLabel: (option: T) => string;
  scheme: ColorScheme;
  /** Forwarded untouched to `OptionChips` — see that component's own prop for why an icon is
   * a render prop. Since issue #6 it is `drawnIcon(field)` at the tile rows and absent elsewhere. */
  icon?: (option: T, tintColor: ColorValue, ground: ColorValue) => ReactNode;
  /** Forwarded to `OptionChips`: `'tiles'` for the fields whose values have drawings (§0.6). */
  layout?: 'chips' | 'tiles';
  columns?: 3 | 4;
  /** Forwarded to `OptionChips`: a muted word at the row's end about where the value came from —
   * *from the water body* on Salinity (#53). */
  caption?: string;
  /** Told after the field takes a new value — a chip, a deselect or the clear ring — with the value
   * it held before. The water body's call site hands it the salinity rule (#53). */
  onPicked?: (previous: unknown, chosen: T | '') => void;
  /** The same `CarryOverControls` a text field takes, at every call site for the same reason.
   * Six of this form's twelve chip rows are in §2.1's carried half (`entry`, `salinity`,
   * `waterBody`, `suit`, and the cylinder's `material` and `configuration`) and the other six
   * are fresh; which is which is `paths`' answer, not a call site's. */
  carryOver?: CarryOverControls;
}

/**
 * A fixed-choice field, plus whatever its current value has to say for itself.
 *
 * Nothing a diver can do on this screen produces a value outside `options`: `OptionChips`
 * only ever hands back a member of it or `''`. A value from anywhere else can, though, and
 * edit mode is full of values from somewhere else — M2 sync will deliver rows this form
 * never touched, from a client whose `Entry` has a member this one has never heard of, and
 * carry-over prefills a new dive from one of them.
 *
 * That value used to be REFUSED, which made `handleSubmit` decline to call `onValid` for the
 * WHOLE form: the diver tapped Save on a dive they came to fix a note on, and nothing
 * happened. Wave A gave the refusal a message; §10 has since settled the policy behind it —
 * "a value outside the expected range is saved and can be flagged; it is not refused", and
 * §1 binds this form as hard as it binds the database. So the value is now kept, saved, and
 * flagged: `optionNote` (diveFormSchema.ts) supplies the sentence, `FieldNote` shows it, and
 * tapping any chip replaces it.
 *
 * **`T` covers numbers as well as strings since M1h**, when §0.6's icon sheet turned the
 * three 0–3 condition scales into chip rows. They are the same control with the same rule and
 * they go through this same wrapper — a second one for numeric scales is §4.1's defect, not a
 * convenience — and the one thing that genuinely differs, which sentence flags a value no chip
 * matches, is decided by `optionNote` from the vocabulary itself rather than by a prop each
 * call site would get its own chance to set wrong.
 *
 * `fieldState.error` is still read first, and is not dead: a field that grows a blocking
 * rule later is covered without this screen keeping a second list of which fields can fail.
 */
function ControlledOptionField<T extends string | number>({ control, name, label, info, options, displayLabel, scheme, icon, layout, columns, caption, onPicked, carryOver }: ControlledOptionFieldProps<T>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <>
          <OptionChips
            label={label}
            info={info}
            value={field.value as unknown as T | '' | null | undefined}
            options={options}
            displayLabel={displayLabel}
            // Choosing a chip is this row's version of typing, so it drops the mark for the
            // reason §0.6 gives for the keyboard: "overwriting is just typing, and drops the
            // chip". **Including the press that deselects** — `OptionChips` reports `''` for
            // that, and it is still the diver choosing rather than discarding, so it takes the
            // `onDrop` path and leaves no cleared tag behind. Only the ring says "this value
            // was not mine" here.
            onChange={(chosen) => {
              const previous: unknown = field.value;
              carryOver?.onDrop(name);
              field.onChange(chosen);
              onPicked?.(previous, chosen);
            }}
            scheme={scheme}
            icon={icon}
            layout={layout}
            columns={columns}
            carried={carryOver?.paths.has(name)}
            cleared={carryOver?.cleared.has(name)}
            // No value to forward: a chip group's cleared state is the absence of a selection,
            // and `''` is what `optionalPicked` reads as "nothing picked" — the same value the
            // deselect press already reports, which is why the two gestures have to be told
            // apart here rather than by what they write.
            onClear={() => {
              const previous: unknown = field.value;
              carryOver?.onClear(name);
              field.onChange('');
              onPicked?.(previous, '');
            }}
            caption={caption}
          />
          <FieldNote message={fieldState.error?.message ?? optionNote(options, field.value)} scheme={scheme} />
        </>
      )}
    />
  );
}

interface RatingFieldProps {
  label: string;
  /** The form's raw value for `rating`, unread — `RatingField` puts it through
   * `toFormNumber` itself rather than making every caller agree on how to read it. */
  value: unknown;
  /** `''` clears, exactly as `OptionChips`' does, so "tapping the chosen thing unchooses it"
   * is one behaviour across every fixed-choice control on this form and not a rule the
   * rating gets its own version of. */
  onChange: (value: number | '') => void;
  scheme: ColorScheme;
}

/**
 * The rating, as `RATING_MAX` drawn marks a diver taps — §0.6: "Rating marks are **drawn**,
 * not typed: `●` and `○` are different sizes in almost every typeface, so a rating rendered
 * from glyphs looks broken; draw both as circles of one diameter, filled or outlined."
 *
 * **The mark is `RatingDot`, the same component a dive row's metadata line uses**, and that
 * sharing is the point rather than a tidiness: §0.6 troubled itself to specify how a rating
 * is drawn, and a form that drew its own would be §4.1's defining defect on exactly the rule
 * the design bothered to write down. What this control adds is not a second mark but a tap
 * target around each one.
 *
 * **This is not an `OptionChips` row, and the difference is the sheet's own call**: the owner's
 * icon sheet says "tap a dot", and a rating drawn as five circles is the one fixed-choice
 * value in the app whose *marks are the control*. A chip row saying `1 2 3 4 5` would put
 * §0.6's drawn rating back into typed glyphs at the one place the diver actually sets it.
 *
 * Each dot is its own 48 dp target (`ratingTarget`, §0.5: "Tap targets never below 48 dp"),
 * which the sheet says too. It is per dot rather than per row because each dot is a separate
 * control — pressing the third one means three.
 *
 * **Accessibility: five circles with no text would be a dead end**, so each target announces
 * `` `${label}: ${n} of ${RATING_MAX}` `` and carries `selected` for the one that IS the
 * rating — the same shape `OptionChips` announces, deliberately, so a screen reader meets one
 * grammar for "pick one of these" across the form. Not an `adjustable` slider: that role
 * promises increment/decrement actions nothing in this app implements, and a diver would be
 * told to swipe up and down on a control that only answers taps.
 *
 * A dot is *filled* up to the rating and *selected* only at it: three filled circles are what
 * "3" looks like, but only the third one is the value, and announcing three selected controls
 * would say the diver had picked three ratings.
 */
function RatingField({ label, value, onChange, scheme }: RatingFieldProps) {
  const styles = useStyles(scheme);
  const rating = toFormNumber(value);
  // Clamped for the DRAWING only — `filledDotCount` never touches what is stored, and a
  // stored 9 keeps being 9 (§10 keeps these columns unclamped). What tells the diver about
  // that 9 is `outOfScaleNote` under the row, not the dots, which is why five filled circles
  // are allowed to stand for it here without lying: the sentence beneath says the number.
  const filled = rating === null ? 0 : filledDotCount(rating);
  return (
    // The same `formField` + label row every other field uses, with the dots in the slot §0.6
    // gives a field's second line — where the chip rows above already put their options, for
    // the reason `formRatingRow` records: this is a set to read through, not a value to read
    // off.
    <View style={styles.formField}>
      <View style={styles.formFieldRow}>
        <Text style={styles.formFieldLabel}>{label}</Text>
      </View>
      <View style={styles.formRatingRow}>
        {RATING_VALUES.map((level) => {
          const selected = rating === level;
          return (
            <Pressable
              key={level}
              style={pressedStyle(styles, 'dim', styles.ratingTarget)}
              onPress={() => onChange(selected ? '' : level)}
              accessibilityRole="button"
              accessibilityLabel={t('form.ratingLevel', { label, level, max: RATING_MAX })}
              accessibilityState={{ selected }}
            >
              <RatingDot filled={level <= filled} scheme={scheme} variant="field" />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * The rating bound to the form, with whatever its current value has to say for itself —
 * `ControlledOptionField`'s shape, for the same reasons, one control over.
 *
 * The note matters more here than on a chip row and is the reason this is not just
 * `<RatingField>` inside a `Controller`: a rating outside 1–5 lights no dot, so without a
 * sentence the row would read as "nothing recorded" over a value that is recorded and is
 * about to be saved again untouched. `outOfScaleNote` (via `optionNote`) is what says the
 * number out loud. Until M1h this field was a text box, where a stored 9 was simply visible.
 */
function ControlledRatingField({ control, scheme }: { control: FormControl; scheme: ColorScheme }) {
  return (
    <Controller
      control={control}
      name="rating"
      render={({ field, fieldState }) => (
        <>
          <RatingField label={t('field.rating')} value={field.value} onChange={field.onChange} scheme={scheme} />
          <FieldNote message={fieldState.error?.message ?? optionNote(RATING_VALUES, field.value)} scheme={scheme} />
        </>
      )}
    />
  );
}

/**
 * What this form says it is, given the mode: *New dive* or *Edit dive*, and nothing more. There
 * is no Logged/Planned control to say otherwise any more (issue #40) — every dive is a dive, and
 * what one is still missing is read off its fields — so the heading depends on the mode alone.
 *
 * The caller still draws no heading while the dives read has not answered (the waiting frame
 * below), because "Edit dive" over a dive nobody has read yet would be a claim made from
 * nothing.
 */
function headingFor(mode: 'create' | 'edit'): string {
  return t(mode === 'create' ? 'form.headingNewDive' : 'form.headingEditDive');
}

/**
 * **The sentence that names the return mark**, from the owner's design sheet: `↵ Carried from
 * #127 — clear any of them`, under the heading and above the first field.
 *
 * It is the mark's legend, and that is what earns it a row. §0.6's standing test — "a symbol
 * that needs a legend has already failed", the computed-value square's own epitaph — would
 * otherwise be a real objection to a bare `↵` down the side of a form: the `=` before a
 * computed value carries its meaning because that is literally what the value is, and a return
 * arrow is a shade less self-evident than that. Saying it once, **in the same view as the marks
 * it describes**, is the difference between a legend a diver has to remember and a caption they
 * read as the form opens. It also answers the question the mark provokes and cannot itself
 * answer: carried from *which* dive.
 *
 * **It is a caption, not a control, and that is a decision with a defect on either side of
 * it.** §0.6 records a different affordance in the same corner of this screen — "the form
 * header's 'from #6' is tappable and starts the dive blank, for the dive that has nothing in
 * common with the last" — which has never been built; there is no such control on this screen
 * today and never has been. The two are not the same thing wearing different words: this line
 * *explains* the marks below it, and that one would *discard* every one of them in a single
 * unconfirmed tap. Making this line tappable would be a caption that silently wipes a form —
 * the brief's own "a line that looks like a label but starts a blank dive" — and building it as
 * a control that reads like a caption is the same defect from the other end. So this states
 * what the marks mean and does nothing; "start this dive blank" needs a control that looks like
 * one, whenever it is wanted.
 *
 * **Two forms, because the number is not always known.** `numbers` (useDives.ts) is the offset
 * from a settings read that lands independently of the dives themselves, so for a render or
 * two after a cold start the map can be empty — and `#undefined` on a form is worse than not
 * naming the dive at all, while dropping the whole line for those renders would flicker the
 * legend out from under the marks it explains. The fallback names the dive the only other way
 * this app can: it is `carryOverSource`'s newest dive dated today or earlier, which is what "your last
 * dive" means here.
 */
function carriedFromLabel(sourceNumber: number | undefined): string {
  const from = sourceNumber === undefined ? t('form.lastDive') : `#${String(sourceNumber)}`;
  return t('form.carriedFrom', { from });
}

/**
 * The two fields `computeCarriedPaths` marks that **no row can show a mark for**, and
 * therefore the two that must not make the caption above appear.
 *
 * `siteId` and `centerId` are §6's half of the site snapshot: written by a pick on the Site or
 * Centre row, never typed, so they have no row at all (`OFF_FORM_FIELDS` already says so for a different
 * rule). (`gear` stood here while the form drew no control for it; #58's tiles wear its marks, and
 * `hasVisibleCarryOver` counts it while one of them does.)
 *
 * **This list is what stands between the caption and a permanent lie**, which is why it is a
 * named rule rather than an `if`: a path whose mark is drawn nowhere would hold the caption up
 * over a form whose every visible mark the diver had already dealt with, telling them to clear
 * things that are not there.
 *
 * `computeCarriedPaths`' own docblock already anticipates exactly this: it marks these fields
 * "simply one nothing currently reads", so that a field growing a row later is covered
 * automatically. That is the right default for the SET; the caption is the one reader that has
 * to know which of its members are actually on screen.
 *
 * **Exported for `DiveFormScreen.test.tsx` alone**, which holds its own hand-written list of
 * the carried fields with no row and sweeps the rest against what the screen actually renders.
 * Comparing the two is what stops a third name being added here — silently turning the caption
 * off for a dive whose only carried field is that one — without the sweep noticing.
 */
export const CARRIED_WITHOUT_A_MARK: ReadonlySet<string> = new Set(['siteId', 'centerId']);

/** A cylinder's role, which is always carried with it and never marked: it names an extra cylinder's
 * row, and what a row is called is not a value to clear (#156). One rule for every cylinder, so it is
 * not in the list above, which names whole fields. */
const TANK_ROLE = /^tanks\.\d+\.role$/;

/**
 * The carried fields whose mark is drawn **only while the set holds Training** (#63): the set's
 * own mark is Training's tile, and the course row is shown only beside it. `features` is never
 * null, so every previous dive carries it — `[]` included — and counted as a plain path it would
 * make the caption permanent, exactly as `gear` would.
 */
const MARKED_WITH_TRAINING: ReadonlySet<string> = new Set(['features', 'course']);

/**
 * **The *My gear* tiles that wear the return mark** (#58): the items the last dive carried that are
 * still chosen and **that the diver has not pressed** (`SeedState.pressedGear`), while the `gear`
 * path stands. A press either way takes the tile's mark for the rest of the form, so a carried tile
 * tapped off and on again is the diver's own — #63's Training rule, and every carried row's (the
 * owner's call on ruling R8). One the diver puts on was never carried, so it wears none; and the
 * path drops once no carried tile is still marked (`onGearTouched`). Always empty in edit mode,
 * whose `paths` is.
 */
function carriedGearMarks(seed: SeedState, held: unknown): ReadonlySet<string> {
  if (!seed.paths.has('gear')) return new Set<string>();
  const now = new Set(asTokens(held));
  return new Set(asTokens(seed.values.gear).filter((id) => now.has(id) && !seed.pressedGear.has(id)));
}

/** Whether any field on this form is currently wearing §0.6's return mark — which is the only
 * thing the caption above has to explain, and the only condition under which "clear any of
 * them" names anything a diver can act on. `values` is what the form shows now, for the marks a
 * member decides: Training's (`MARKED_WITH_TRAINING`), and the gear tiles' (`carriedGearMarks`) —
 * `gear` is never null either, so its path stands on every dive and counts only while a tile is
 * marked. */
function hasVisibleCarryOver(
  paths: ReadonlySet<string>,
  values: { features: unknown; markedGear: ReadonlySet<string> },
): boolean {
  for (const path of paths) {
    if (CARRIED_WITHOUT_A_MARK.has(path) || TANK_ROLE.test(path)) continue;
    if (MARKED_WITH_TRAINING.has(path) && !hasTraining(values.features)) continue;
    if (path === 'gear' && values.markedGear.size === 0) continue;
    return true;
  }
  return false;
}

/**
 * **What the *Fill in* page asks** (#40, the spec's "Fill in (strip 3)"): the basics the dive is
 * missing, the extras the diver usually adds and this dive lacks, and which back-gas cylinders'
 * pressure rows stand for the missing pressures.
 *
 * **Fixed once, when the dives read has answered, and held for the page's life** — never
 * recomputed — so a row stays while it is being filled: a max depth typed into the page would
 * otherwise complete the basic and take its own row away under the diver's thumb. The two lists
 * are `domain/unfinished.ts`'s answer, the one owner of what an unfinished dive lacks, so the
 * page asks exactly what the Dives list's tag and the dive page's card say is missing.
 */
interface FillAsk {
  readonly basics: readonly Basic[];
  readonly extras: readonly UsualExtra[];
  /**
   * The back-gas cylinders whose pressure row the page shows, by **their place among the back
   * gas** rather than their index in `tanks` (`BackGasPressureRows`), so a sidemount split on the
   * page's *Cylinder* row cannot point a row at another cylinder. The page's starting list: a
   * split there adds the new side's place to it (`pressurePositions`, in the screen).
   */
  readonly pressures: readonly number[];
  /**
   * Whether a back-gas cylinder the page **adds** — the new side of a sidemount split on its
   * *Cylinder* row — is asked for its pressures (the PR review of #40): it is when the rule would
   * call this dive's pressures missing were its back gas to lack them, i.e. when the diver usually
   * records them. A new side starts with no gauge readings, so for that diver the dive would be
   * missing them again, and a *Fill in* that never asked would save a dive still tagged.
   */
  readonly asksAddedBackGas: boolean;
}

/** Nothing to ask: the answer for an id that names no live dive. That and a dive missing no
 * basic — whatever usual extras it lacks (`asksAnything`) — open the full form instead. */
const NOTHING_TO_ASK: FillAsk = { basics: [], extras: [], pressures: [], asksAddedBackGas: false };

/**
 * The *Fill in* page's questions for `target` (`FillAsk`), with `today` read once.
 *
 * The pressure rows are read off the **form's** cylinders (`diveToFormValues`) rather than the
 * stored ones, because the two can differ: a dive with no cylinders, or with only a deco, opens
 * with a back gas put first (R13, R14), and that back gas is the one the rule says lacks its
 * pressures. A back-gas cylinder is asked for when it lacks a pressure the dive is missing — so
 * of a sidemount pair only the side without its end pressure, and the start beside an end already
 * there stays in its own slot. "Lacks" is the rule's own `isFilled`, so the page and the tag can
 * never disagree about which cylinder is short.
 *
 * Whether an added cylinder is asked (`asksAddedBackGas`) is the rule's answer too, put to the
 * dive with its cylinders taken away — a back gas with no readings, which is what a new side is.
 */
function fillAskFor(target: Dive | null, dives: readonly Dive[]): FillAsk {
  if (target === null) return NOTHING_TO_ASK;
  const today = todayCalendarDate();
  const basics = missingBasics(target, dives, today);
  const extras = usualExtras(target, dives, today);
  const asksStart = basics.includes('startPressure');
  const asksEnd = basics.includes('endPressure');
  const tanks = diveToFormValues(target).tanks ?? [];
  const pressures =
    asksStart || asksEnd
      ? backIndices(tanks).flatMap((index, position) => {
          const tank = tanks[index];
          const lacks = (asksStart && !isFilled(tank?.startBar)) || (asksEnd && !isFilled(tank?.endBar));
          return lacks ? [position] : [];
        })
      : [];
  const unread = missingBasics({ ...target, tanks: [] }, dives, today);
  const asksAddedBackGas = unread.includes('startPressure') || unread.includes('endPressure');
  return { basics, extras, pressures, asksAddedBackGas };
}

/**
 * **The pressure rows after a cylinder joins the back gas on the *Fill in* page** — the new side
 * of a sidemount split on its *Cylinder* row, at `position` among the back gas. Places at or after
 * it move up one, so every row keeps following the cylinder it was asked for, and the new side's
 * place is added when the dive asks one (`asksAddedBackGas`). **Nothing is ever taken out**:
 * adding rows is allowed and removing them is not, and a place whose cylinder a merge took away
 * simply names none and is not drawn (`BackGasPressureRows`) — it stays at or past the end of the
 * back gas, since a merge leaves only the lead and each split adds one cylinder and moves it up
 * one, so it can never come to name another cylinder.
 */
function withBackGasInserted(positions: readonly number[], position: number, asks: boolean): readonly number[] {
  const moved = positions.map((at) => (at >= position ? at + 1 : at));
  return asks ? [...moved, position].sort((a, b) => a - b) : moved;
}

/**
 * Whether the page has anything to ask at all; with nothing, it is the full form. **Only a missing
 * basic is something to ask** (the final review's ruling R5): the usual extras ride along with the
 * basics and never make a page of their own. A complete dive wears no tag and no card, so a link
 * that reaches it is stale — and *You usually add* alone would be a control for a complete dive,
 * which the spec rules out.
 */
function asksAnything(ask: FillAsk): boolean {
  return ask.basics.length > 0;
}

/**
 * **The rows a site pick changed** (#40, the builder check's Q2), which the *Fill in* page adds
 * under its *Site* row in this order: #53's three — the water body, the salinity that follows it,
 * and a single way in — and #44's assumed back-gas size, drawn as the *Cylinder* row. A pick there
 * runs the form's own site rules exactly as the full form would, so the two pages never save
 * different dives; these rows are how the page shows what the pick did.
 */
type SiteRow = 'waterBody' | 'salinity' | 'entry' | 'cylinder';

const SITE_ROWS: readonly SiteRow[] = ['waterBody', 'salinity', 'entry', 'cylinder'];

/** The form field each of the page's rows writes — what *Open the full form* reads to know which
 * groups hold a row the page was showing. The pressures and the *Cylinder* row are `tanks`. */
const BASIC_FIELDS: Record<Basic, FieldPath<DiveFormInput>> = {
  site: 'siteName',
  maxDepth: 'maxDepthM',
  duration: 'durationMin',
  startPressure: 'tanks',
  endPressure: 'tanks',
};
const SITE_ROW_FIELDS: Record<SiteRow, FieldPath<DiveFormInput>> = {
  waterBody: 'waterBody',
  salinity: 'salinity',
  entry: 'entry',
  cylinder: 'tanks',
};

/** Every row the *Fill in* page can draw that is one of the form's own field rows — the rows the
 * two layouts share (`rows`, in the render body), one element each. */
type SharedRow = UsualExtra | 'siteName' | 'maxDepthM' | 'durationMin' | 'entry' | 'waterBody' | 'salinity';

/**
 * Each cylinder's role and the four keys that say its size, as one string — what the *Fill in*
 * page compares to see #44's assumption change the back gas after a site pick (`specAtPick`). A
 * string, so `useWatch` compares it by value and re-renders the screen only when one of those
 * moves: a keystroke in a pressure moves none of them, one in a size field does. It is still
 * computed on every change to the cylinders, which is why it is watched on that page alone.
 */
function cylinderSpecs(tanks: readonly (TankFormInput | undefined)[] | undefined): string {
  return (tanks ?? [])
    .map((tank) => [tank?.role, tank?.sizeL, tank?.material, tank?.workingBar, tank?.sizeBasis].map(String).join(':'))
    .join('|');
}

/**
 * **The muted line under *Fill in dive #N***: which dive this is — its date, time in and centre,
 * then its site where it has one (by the rule's own test: an id or a name; *Unnamed site* for an
 * id with no name), else its max depth where it has that. A part the dive does not hold is left
 * out, never an empty segment. Read off the stored dive rather than the form, so it names the dive
 * the page was opened for and does not change as the diver fills the page in.
 */
function fillDiveLine(dive: Dive, units: UnitSystem): string {
  const hasSite = isFilled(dive.siteId) || isFilled(dive.siteName);
  const where = hasSite ? (stated(dive.siteName) ?? unnamedSite()) : formatDepth(dive.maxDepthM, units);
  return [formatDiveDate(dive.date), stated(dive.timeIn), stated(dive.centerName), where]
    .filter((part): part is string => part !== null)
    .join(METADATA_SEPARATOR);
}

export interface DiveFormScreenProps {
  /**
   * Which page this is: a new dive, an edit of a stored one, or **the *Fill in* page** (#40),
   * `/dive/[id]/fill` — an edit in every way that touches the dive (the seed, no carry-over, the
   * save, the not-found state and the way out), which shows only what the dive is missing and
   * what the diver usually adds until the diver opens the full form.
   */
  mode: 'create' | 'edit' | 'fill';
  /** Which dive `mode="edit"` (and `"fill"`) is for — found inside `useDives()`'s own list (Task
   * 7), never fetched with a second query, exactly as DiveDetailScreen.tsx finds the dive it shows. */
  diveId?: string;
  /** The place a new dive was opened from (#157), out of the route's address; without one it is *+*'s. */
  from?: PressedPlace | null;
}

/** Shown when `createDive`'s or `updateDive`'s write rejects (`onValid` below) — see
 * `formSaveError` (theme/styles.ts) for why this is not silent, and not a `disabled` save
 * control either. */
function saveErrorMessage(): string {
  return t('form.saveFailed');
}

/**
 * Shown when Save is pressed in edit mode and there is no dive to write to — the id names
 * nothing live (deleted on another device, a stale deep link), or `useDives()` has not
 * resolved yet.
 *
 * Not silent, and deliberately not a `createDive` fallback either: a form that quietly
 * logged a NEW dive because it could not find the one it was editing would duplicate the
 * dive on the device that still has it, and duplicate it again on every later attempt.
 */
function missingDiveMessage(): string {
  return t('form.missingDive');
}

/**
 * The dive-entry form (DESIGN.md §2.2, M1d task 4): one scrollable form with a small
 * always-visible core strip — date, site and centre, what identifies the dive — and everything
 * else in seven collapsible `FormGroup`s, of which the two a diver fills on most dives start open
 * (`FormGroupSpec.startsOpen`). **Only the date is required** (§2.2); every other field,
 * including a wholly untouched one, is a legitimate save.
 *
 * The save control (`formFooter` below) is **never disabled for validity** — nothing about
 * what the diver has or has not filled in, or what the resolver makes of it, ever reaches
 * its `disabled` prop — because §1's "never block a save" binds the CONTROL itself, not
 * just what happens after it is pressed. `handleSubmit(onValid)` still runs
 * `zodResolver(diveFormSchema)` underneath, so a diver can always tap Save; a rejected
 * `createDive` says so (`saveErrorMessage`) instead of pretending it worked, and never
 * touches the diver's typed values — §1's "never block a save" cuts both ways, and losing
 * what a diver already entered because the disk was full is the other direction of the same
 * failure.
 *
 * It **is** disabled while a write is in flight, and only then (§10: "the save control also
 * needs an in-flight disabled state, since the repository is safe under concurrency but a
 * double-tap would create two dives"). That is not validity blocking a save — it is one
 * save already under way. `handleSubmit` has no re-entrancy latch of its own, so `onValid`
 * below carries one; `disabled` is the visible half of it, not the enforcing half, because
 * the two taps of a double-tap can both land before any state update has rendered.
 *
 * Creating a dive (`createDive`, `useDives()`, `carryOverFrom` applied to the diver's own
 * newest dive dated today or earlier, and returning to the list on success — Task 6) is wired below
 * for `mode="create"`.
 *
 * **`mode="edit"`** (Task 7) is the same form seeded from one stored dive
 * (`diveToFormValues`) instead of from carry-over, saving through `updateDive` with a patch
 * of **only what changed** (`toDivePatch`, diveFormSchema.ts) rather than the whole row —
 * see that function for why the distinction between "left alone" and "cleared" is the
 * entire point.
 *
 * **There is no Logged/Planned control** (issue #40): every save is a dive being logged, a new
 * row takes the db's `'logged'` default and an edit's patch never names `status`. What a dive
 * is still missing is read off its fields (`domain/unfinished.ts`), not stored.
 *
 * **`mode="fill"` is the *Fill in* page** (#40): an edit, and nothing else about the dive — so it
 * is `mode` `'edit'` below for every rule that reads the mode (the seed, carry-over, the site
 * rules, the save, the discard question). What differs is the layout alone: the page's two
 * clusters of the form's own rows (`FillAsk`), until *Open the full form* switches the same form
 * to the full layout in place.
 */
/**
 * The form, and the one explanation sheet its fields' ⓘ marks open (#46) — the same screen, so
 * the *Fill in* page carries the marks of the rows it asks for too.
 */
export default function DiveFormScreen(props: DiveFormScreenProps) {
  const scheme = resolveScheme(useColorScheme());
  return (
    <InfoSheetProvider scheme={scheme}>
      <DiveFormScreenBody {...props} />
    </InfoSheetProvider>
  );
}

function DiveFormScreenBody({ mode: page, diveId, from = null }: DiveFormScreenProps) {
  // The *Fill in* page is an edit of a stored dive with a layout of its own: every rule below that
  // asks the mode asks this, and only the layout asks `page`.
  const mode: 'create' | 'edit' = page === 'create' ? 'create' : 'edit';
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();

  // The one read this screen needs for carry-over (useDives.ts's own "the one read every
  // screen uses") — never a second query, per this task's own brief. See
  // `initialFormValues`'s docblock for why `dives` (and therefore this) can change after
  // mount, and why that is handled below rather than assumed away.
  // `resolved` is read alongside the list because `dives` alone cannot say whether it has been
  // read yet — see the waiting frame below, and `DiveListState.resolved` for the mechanism.
  // `numbers` joins the two this screen already read (M1h): §2.5's computed dive numbers, so
  // the carried caption below can name the dive its values came from. Read off the same call
  // rather than recomputed, exactly as the list and the detail hero read it — a second
  // numbering here would be §2.5's rule written twice.
  const { dives, numbers, resolved } = useDives();
  // The diver's units (§3). Its own hook, never a field on `useDives()` — see
  // db/useUnitSystem.ts. It decides what this form's figures are expressed in, so it is
  // part of the reseed gate below exactly as the seed dive's id is.
  const units = useUnitSystem();
  // The diver's own gear (#58): which items a new dive's form offers, and so which of the last
  // dive's items carry. Its own hook, read here for the reason `units` is: it answers after
  // mount, on its own schedule, and the seed depends on it — so it is part of the reseed gate
  // below too (`offeredKey`). The *My gear* tiles draw from this same answer (`GearSection`).
  const { items: gearItems, resolved: gearResolved, error: gearError } = useGearItems();
  const offeredGear = useMemo(() => offeredGearIds(gearItems), [gearItems]);
  const offeredKey = offeredKeyOf(mode, offeredGear);
  // The dive being edited, found inside the one read every screen uses rather than through
  // a second query of this screen's own — the identical rule (and the identical `find`)
  // DiveDetailScreen.tsx follows for the dive it shows, so the form and the detail it was
  // opened from can never disagree about what the dive holds. `null` in create mode, and
  // while `useDives()` has not resolved yet.
  const target = mode === 'edit' && diveId !== undefined ? (dives.find((d) => d.id === diveId) ?? null) : null;
  // The one dive this form is seeded from: the previous dive in create mode (carry-over,
  // §2.1), this dive in edit mode (its own stored values, Task 7).
  const seedDive = mode === 'edit' ? target : carryOverSource(mode, dives);
  // The ONE value the re-derivation below is allowed to compare. `useDives()` returns a
  // brand-new object holding a brand-new array on every render (`composeDives`'s `toDives`
  // is `rows.map(toDive).sort(...)`), so every value derived from it — `dives`, `seedDive`,
  // this form's own starting values — has a fresh identity every render and can never
  // compare equal to what the previous render produced. A dive id is a string: it
  // compares by value, so it
  // settles the moment the underlying dive does, no matter how many objects were rebuilt
  // around it. `null` covers "no past dive to carry from" and "the edited dive has not
  // arrived yet" alike.
  const sourceId = seedDive?.id ?? null;
  // The place this dive was opened from (#157), read once the last dive is known: how far apart the two
  // are decides whether the last dive's other place carries. Ready at once for every other form.
  // One the first download has not brought yet is waited for with the form open (#181).
  const download = useCatalogueDownload();
  const at = usePlaceToLog(mode === 'create' ? from : null, resolved ? seedDive : undefined, download);
  const placeKey = placeKeyOf(at);

  // Everything derived from the seed dive, held as one piece of state keyed by the id it
  // came from. React's own documented "Adjusting some state when a prop changes"
  // pattern (https://react.dev/learn/you-might-not-need-an-effect), not the
  // effect-plus-setState round trip it exists to replace: an ESLint rule in this repo's
  // config (react-hooks/set-state-in-effect) already rejects that shape outright, and the
  // pattern below is the React team's own prescribed fix for it, not a workaround for the
  // lint rule alone. Calling `setState` during render is safe only while the gate can
  // actually close — which is exactly what the previous object-identity comparison could
  // not do: React re-runs the component after a render-phase update, that re-run produced
  // another fresh object, the gate re-opened, and create mode threw "Too many re-renders."
  // rather than ever committing a frame at all. Keyed on `sourceId`, the gate closes on the
  // second render and stays closed.
  //
  // `carried.typed` and `carried.cleared` go back in on every reseed: the seed decides the
  // VALUES and the marks, and the diver's own history of having touched or emptied a field
  // outlives any of them — see `SeedState.typed` and `SeedState.cleared`. `carried.answering`,
  // `carried.held` and `carried.pairs` go back in for the same reason, two for the site's rows and one
  // for §6's pair, `carried.pressedGear` for the gear tiles the diver pressed (#58), and
  // `carried.place` so that a place already in is told from one that comes too late (#157).
  //
  // **The gate still compares scalars only and must go on doing so** (§10): `sourceId` is a
  // string or null, and `units`, `offeredKey` (#58, the offered gear spelled as one string) and
  // `placeKey` (#157) are strings, so all four settle by value on the render after they change. None of the
  // collections is in it, and adding one would be the object-identity comparison this gate was
  // rewritten to stop being — a fresh `Set` every render, never equal to the last, and "Too many
  // re-renders." on mount.
  //
  // **A dive opened from a place waits for it** (#157): until the place is read the form is blank, as
  // every new dive's is before the last one has been read, so carry-over and the place land together
  // and the last dive's site is never shown for a moment first.
  const [carried, setCarried] = useState<SeedState>(() =>
    seedStateFor(mode, at.ready ? seedDive : null, units, offeredGear, at),
  );
  if (
    at.ready &&
    (carried.sourceId !== sourceId || carried.units !== units || carried.offeredKey !== offeredKey || carried.placeKey !== placeKey)
  ) {
    const next = seedStateFor(
      mode, seedDive, units, offeredGear, at,
      carried.place, carried.typed, carried.cleared, carried.fromSite, carried.pairs, carried.fromWaterBody,
      carried.answering, carried.held, carried.pressedGear,
    );
    const placeAlone = carried.sourceId === sourceId && carried.units === units && carried.offeredKey === offeredKey;
    setCarried(placeAlone ? landedOn(carried, next) : next);
  }

  /** Where the place a row waits for stands. Nowhere once the diver has answered the row themselves: it
   * is theirs, and the place that comes later leaves it (`seedStateFor`). */
  const comingTo = (kind: PlaceKind): 'running' | 'failed' | null => {
    if (at.awaited !== kind || carried.typed.has(PLACE_FIELDS[kind].id)) return null;
    return download === 'failed' ? 'failed' : 'running';
  };

  /**
   * **What the *Fill in* page asks, decided once** (`FillAsk`): `null` until the dives read has
   * answered, then set on that render and never again, so a row stays while it is being filled.
   * The render-phase form of "set once", the same pattern `carried` above is adjusted with, and
   * closed by its own `null` check — an effect that set it would be the shape this repo's
   * `react-hooks/set-state-in-effect` rule refuses. An id that names no live dive asks nothing
   * (`fillAskFor`), which opens the full form and with it edit mode's own not-found state.
   */
  const [ask, setAsk] = useState<FillAsk | null>(null);
  if (page === 'fill' && ask === null && resolved) setAsk(fillAskFor(target, dives));
  /**
   * The page's layout: the *Fill in* clusters, or — once *Open the full form* is pressed — the
   * full form over the same form state. One way only: the full form has no way back, since the
   * clusters were fixed for the dive as it was when the page opened.
   */
  const [layout, setLayout] = useState<'fill' | 'full'>('fill');
  const filling = page === 'fill' && layout === 'fill' && ask !== null && asksAnything(ask);
  /**
   * **The rows a site pick on this page changed** (`SiteRow`): filled where the pick's site rules
   * write — `applySiteDefaults` for #53's three, and for #44's size the render that sees the live
   * assumption land (`specAtPick`) — and never emptied, so a row the diver has seen added stays:
   * adding rows is allowed, removing them is not.
   */
  const [siteRows, setSiteRows] = useState<ReadonlySet<SiteRow>>(new Set());
  const noteSiteRows = useCallback((rows: readonly SiteRow[]) => {
    setSiteRows((prev) => (rows.every((row) => prev.has(row)) ? prev : new Set([...prev, ...rows])));
  }, []);
  /**
   * **The page's pressure rows as the diver's rig gestures left them**: `null` until the back gas
   * first gains a cylinder here — `ask.pressures` until then — and moved on by each split on the
   * *Cylinder* row (`withBackGasInserted`), so the side it adds is asked as well. Only ever added to.
   */
  const [movedPressures, setMovedPressures] = useState<readonly number[] | null>(null);
  const pressurePositions = movedPressures ?? ask?.pressures ?? [];
  const noteBackGasInserted = useCallback(
    (position: number) => {
      if (ask === null) return;
      setMovedPressures((prev) => withBackGasInserted(prev ?? ask.pressures, position, ask.asksAddedBackGas));
    },
    [ask],
  );

  /**
   * The state above as the *last committed render* left it, for the one gesture that has to
   * read it **after an `await`** — §2.1's site defaults (`applySiteDefaults` below), whose
   * catalogue read sits between the diver's tap and the values it writes.
   *
   * The same "latest ref" `useForegroundReturn` (hooks/useForegroundReturn.ts) documents, and
   * here it is a correctness guard rather than a subscription convenience: what it protects is
   * `typed`, so a chip the diver pressed while the read was out is still theirs when the answer
   * lands. A closure over `carried` would hold the set as it was when they tapped the site row,
   * which is precisely the moment before the gesture that has to win.
   *
   * Written in an effect rather than in the render body, so nothing here can be read as a
   * render that depends on it: this is only ever read from an event handler, and every await it
   * sits behind resolves after a commit. **A layout effect**, because one can resolve right after the
   * commit that drew a newer dive, before the other effects have run, and must answer over that dive.
   */
  const carriedRef = useRef(carried);
  useLayoutEffect(() => {
    carriedRef.current = carried;
  });

  /**
   * The rows the diver touched since the last site pick began (#53). The pick reads its site
   * asynchronously, and a gesture made while that read is out is the latest one: the site's answer
   * must not override it, however it would override a value set before the pick.
   */
  const touchedSincePickRef = useRef<Set<string>>(new Set<string>());

  // §2.3's "your own history", out of the one read every screen uses — never a second query
  // (useDives.ts's own docblock, and this screen's for `dives` above).
  //
  // **The dive under edit is excluded, and that is a decision.** It is in `dives` like any
  // other, so without this it would suggest its own values back to the field they came from
  // — a row offering the diver what they are in the middle of replacing. Worse than useless,
  // in fact: being (usually) the most recent dive at that site, its spelling would also be
  // the one every OTHER dive's version of that name is shown under, and the dive being
  // rewritten is the wrong one to ask how a name is spelled. In create mode nothing is
  // excluded — the dive carry-over came from is exactly the history a diver reuses.
  //
  // **Dives dated ahead of today count**, and deliberately: the site a diver typed an hour ago
  // for the coming dive is the site they are most likely to type next. This is the opposite call
  // from `carryOverSource` above, which takes the newest dive dated today or earlier — but that
  // is one dive's values being copied wholesale,
  // where this is a name the diver typed themselves and may want again. Tombstoned dives are
  // already absent: `useDives()` never hands one back.
  const history = target === null ? dives : dives.filter((d) => d.id !== target.id);

  const { control, handleSubmit, setValue, getValues, setFocus, formState, register, resetField, getFieldState } = useForm<DiveFormInput, unknown, DiveFormValues>({
    resolver: zodResolver(diveFormSchema),
    defaultValues: carried.values,
    // `values`, not a second `defaultValues`: react-hook-form only ever reads
    // `defaultValues` once, at construction, so a create-mode carry-over that resolves
    // AFTER this component's first render (`useDives()` starts empty — see
    // `initialFormValues`) would otherwise never reach the form at all. `values` is
    // react-hook-form's own mechanism for exactly this "the real default arrives
    // asynchronously" case: it re-syncs whenever this reference changes. Holding the values
    // in state above rather than recomputing them each render is what makes that reference
    // stable between real carry-over changes, so this re-syncs when the source dive
    // actually changes and not merely because `dives` was rebuilt.
    //
    // Both modes now, not create alone: edit mode reads the SAME asynchronous `useDives()`,
    // so a form opened on `/dive/<id>/edit` renders once before its dive exists, and
    // `defaultValues` (read once, at construction) would leave it showing a blank new-dive
    // form over a real dive forever.
    // A place that lands alone is not one of these: see `landing` below.
    values: carried.resetTo,
    // A field the diver has already typed into keeps what they typed rather than being
    // silently overwritten the moment the real carry-over data lands — only a field
    // nothing has touched yet is safe to re-sync.
    resetOptions: { keepDirtyValues: true },
  });

  /**
   * **The three rows a site speaks for, as they stand once a gesture has had a say in them**, or `null`
   * while none has and `carried.values` is the whole answer. Written over the form after every reseed,
   * because `keepDirtyValues` can do neither half of it: a value equal to the seed's was never RECORDED
   * as changed, so the next seed replaced it, and a dive at a picked ocean site was saved as a lake dive
   * once one logged at a lake synced in; and a recorded one stays for good, so a row the site says
   * nothing of went on holding a dive that is no longer the last.
   *
   * **Beside the seed rather than in it, unlike `pairs`**: the form then differs from its seed exactly
   * where the diver changed something, which is what the question before leaving asks.
   *
   * **Derived, not stored with the seed**, so a gesture that lands between a newer dive being drawn and
   * the form being reset to it brings its own answer, written after that reset.
   */
  const { answering, held, place: openedFrom, inherited: lastSaid, values: seedValues, resetTo } = carried;
  const answers = useMemo(
    () =>
      answering === null && held.size === 0
        ? null
        : answersOver(seedValues, held, fillsBeside(mode, { answering, place: openedFrom, held, inherited: lastSaid })),
    [mode, answering, held, openedFrom, lastSaid, seedValues],
  );
  /**
   * **A place that lands alone is laid into its own fields** (#181, `landedOn`), each as a reset would
   * have it: the seed's value where the diver has not been, and theirs kept as their change where they
   * have. Once more after the next whole reset too, which react-hook-form skips when its values are the
   * ones it was last given.
   */
  const landing = useRef(false);
  useEffect(() => {
    const alone = seedValues !== resetTo;
    if (!alone && !landing.current) return;
    landing.current = alone;
    const lay = (field: PlaceSeededField) => {
      const own = getFieldState(field).isDirty ? { value: getValues(field) } : null;
      // Known to the form by a field of its own only from here: an id has no row.
      register(field);
      // `keepDirty`: whether the diver changed anything is not for a place to say. Asked anew, it would be
      // the size the form assumed for the cylinder (#44), which nobody typed.
      resetField(field, { defaultValue: seedValues[field] ?? null, keepTouched: true, keepError: true, keepDirty: true });
      if (own !== null) setValue(field, own.value, { shouldDirty: true });
    };
    PLACE_SEEDED_FIELDS.forEach(lay);
  }, [seedValues, resetTo, getFieldState, getValues, register, resetField, setValue]);
  // Declared after `useForm`, so it runs right after the reset it corrects, in the same pass.
  // `shouldDirty` settles both ways: it records a row that differs from the new seed and forgets one
  // that no longer does.
  useEffect(() => {
    if (answers === null) return;
    for (const field of SITE_DEFAULT_FIELDS) setValue(field, answers[field], { shouldDirty: true });
  }, [answers, setValue]);

  /**
   * Asking before a half-written dive is thrown away (`useDiscardGuard`).
   *
   * **`formState.isDirty`, and it has to be react-hook-form's own.** The form is re-seeded
   * from carry-over through `values` after `useDives()` resolves (see `useForm` above), which
   * is why `resetOptions: { keepDirtyValues: true }` is set: a hand-rolled "is this different
   * from the previous dive" comparison would count §2.1's prefill as the diver's work and ask
   * every dive after the first to be discarded on the way out, having had nothing typed into
   * it. That is the failure that would make the guard worse than its absence — a question
   * asked so often it is answered without reading — and it has its own test.
   *
   * **One thing beside it: a place the diver answered that a reseed then took into the seed**
   * (`SeedState.pairsOverrule`), which is their work and no longer a difference.
   *
   * *Fill in* opens on a dive that exists, so it is its changes that would go, as an edit's are.
   */
  const leaveFreely = useDiscardGuard({ dirty: formState.isDirty || carried.pairsOverrule, subject: 'dive', editing: mode !== 'create' });

  /** The water body as the form holds it now — whether the Salinity row is drawn (#53). */
  const waterBodyNow = useWatch({ control, name: 'waterBody' });

  // The date the form currently holds, watched through `useWatch` for this reason:
  // the entry-time picker is seeded onto THIS dive's day (`DateTimeField`'s `day` prop), so
  // a diver who corrects the date before setting the time must get a picker that already
  // knows it. Read through `useWatch` rather than `getValues`, which would produce the right
  // day once and then never change.
  const watchedDate = useWatch({ control, name: 'date' });
  const chosenDate = typeof watchedDate === 'string' ? watchedDate : null;

  // Whether the cylinder row starts open (#44): only over a back gas with no size that will not
  // be assumed either — see `cylinderRowStartsOpen`. Read off the SEED (`carried.values`) rather
  // than the live values, so it cannot flip shut on the first digit of a size being typed; and
  // gated on `resolved`, because create mode's first render always precedes carry-over, and a
  // row that opened for a frame and closed when the previous dive's cylinder landed would move
  // under the diver. Collapsed is the honest answer while nothing is known.
  const cylinderStartsOpen = resolved && cylinderRowStartsOpen(carried.values.tanks ?? [], mode);

  /**
   * **The live assumption** (#44): a back gas nobody has sized is given the usual rental cylinder
   * of the paired site's country, marked `assumed`, and follows the site while the form is open.
   *
   * The country is read here, at the root, because the group that shows it may be collapsed
   * while the site changes. The write is `shouldDirty: false`: it is the form's suggestion, not
   * the diver's work, so leaving straight away asks nothing, and a reseed that lands afterwards
   * may replace it like any other untouched value — the effect then answers again. It writes
   * values only; no carried mark is added or taken.
   *
   * **Edit mode assumes only after the diver moved the dive to another site** in this session
   * (`siteChangedRef`, set by `setPairedId`): opening or saving a stored dive never adds an
   * assumption it did not have, and `isAssumptionEligible` lets edit mode touch only a cylinder
   * that is already assumed.
   */
  const heldSiteId = useHeldPlaceId(control, 'siteId');
  const heldSite = useDiveSite(heldSiteId);
  // **A stale answer is no answer**: the country is read only off a row whose id is the site the
  // form holds now. Two quick picks can leave the read a step behind the row, and the cylinder
  // of the site the diver has already left must not be assumed into this one meanwhile.
  // (`useDiveSite` refuses another id's row itself; the assumption does not lean on that.)
  const country = heldSite !== null && heldSite.id === heldSiteId ? heldSite.country : null;
  const siteChangedRef = useRef(false);
  // What the assumption depends on in the cylinders: each one's role, size and basis. Computed,
  // so the screen re-renders when one of those moves and not on every keystroke in the group.
  const tankSizes = useWatch({
    control,
    name: 'tanks',
    compute: (tanks) =>
      (tanks ?? []).map((tank) => [tank?.role, tank?.sizeL, tank?.sizeBasis].map(String).join(':')).join('|'),
  });
  useEffect(() => {
    if (mode === 'edit' && !siteChangedRef.current) return;
    for (const { path, value } of assumptionWrites(getValues('tanks') ?? [], country, units, mode)) {
      setValue(path, value as never, { shouldDirty: false });
    }
  }, [mode, heldSiteId, country, units, tankSizes, getValues, setValue]);

  /**
   * **The assumption above landing on the *Fill in* page** (#40): the site the diver picked there
   * changed the size the app had assumed for the back gas, so the page shows the *Cylinder* row
   * under its *Site* row from now on (`siteRows`).
   *
   * Read off the cylinders rather than recorded by the effect that writes them, because an effect
   * may not set state here (`react-hooks/set-state-in-effect`, see `carried` above). It is the same
   * fact: `specAtPick` is the back gas's size as it stood at the pick (`setPairedId`), and on this
   * page the diver cannot move a cylinder's size until the *Cylinder* row is on it — its other rows
   * are the site, the figures, the pressures and the extras. A reseed can (the dive changed by a
   * sync while the page is open), and then the row is added as well: adding rows is allowed, and
   * it is the row for what changed. Adjusted during render, closed by the row being in the set.
   *
   * **Watched on the *Fill in* page alone** (`disabled` elsewhere): the new-dive and edit forms
   * never read it, and an enabled watch would re-render them on every size keystroke.
   */
  const [specAtPick, setSpecAtPick] = useState<string | null>(null);
  const cylinderSpec = useWatch({ control, name: 'tanks', compute: cylinderSpecs, disabled: page !== 'fill' });
  if (page === 'fill' && specAtPick !== null && cylinderSpec !== specAtPick && !siteRows.has('cylinder')) {
    setSiteRows(new Set([...siteRows, 'cylinder']));
  }

  /**
   * **Night, preset from sunset at the site** (#63). While the rule owns Night — a new dive, until
   * the diver presses that tile either way — the set holds `night` exactly when the time in is after
   * sunset or before sunrise at the held site on the dive's date, on the site's own clock (`nightAt`,
   * domain/sun.ts). It follows the latest answer — a time changed, a site row arriving late, another
   * site picked — and no answer (no time in, no site row, a site with no position) takes Night back
   * off. A stored dive is never flipped: edit mode starts `decided`.
   *
   * The site row is read with the stale guard the country above uses. The write is `shouldDirty`,
   * unlike the cylinder assumption's: a Night the rule chose is the dive's answer until the diver
   * says otherwise, and `keepDirtyValues` keeps only what was recorded as changed, so a reseed
   * landing afterwards must not take it away. The effect also re-runs on Night's own membership, so
   * a reseed that did replace the set is answered again rather than left disagreeing with the rule.
   */
  const [nightRule, setNightRule] = useState<'auto' | 'decided'>(mode === 'create' ? 'auto' : 'decided');
  const watchedTimeIn: unknown = useWatch({ control, name: 'timeIn' });
  const watchedFeatures: unknown = useWatch({ control, name: 'features' });
  const featuresNow = featuresHeld(watchedFeatures);
  const siteHere = heldSite !== null && heldSite.id === heldSiteId ? heldSite : null;
  const siteLatitude = siteHere?.latitude ?? null;
  const siteLongitude = siteHere?.longitude ?? null;
  const timeInNow = typeof watchedTimeIn === 'string' && watchedTimeIn.trim() !== '' ? watchedTimeIn : null;
  const nightAnswer = useMemo(
    () =>
      nightRule === 'auto' && chosenDate !== null
        ? nightAt({ latitude: siteLatitude, longitude: siteLongitude, date: chosenDate, timeIn: timeInNow })
        : null,
    [nightRule, chosenDate, siteLatitude, siteLongitude, timeInNow],
  );
  const presetNight = nightAnswer?.night === true;
  const nightHeld = featuresNow.includes('night');
  useEffect(() => {
    if (nightRule !== 'auto' || nightHeld === presetNight) return;
    setValue('features', withFeature(asTokens(getValues('features')), 'night', presetNight), { shouldDirty: true });
  }, [nightRule, presetNight, nightHeld, getValues, setValue]);
  // Why Night is chosen, under the set, for as long as the rule is what chose it.
  const nightCaption =
    nightRule === 'auto' && nightHeld && nightAnswer?.night === true && nightAnswer.at !== null
      ? t(nightAnswer.because === 'after_sunset' ? 'field.nightAfterSunset' : 'field.nightBeforeSunrise', {
          time: nightAnswer.at,
        })
      : null;
  // Training shows the course and moves the guide up beside it (#63).
  const trainingHeld = hasTraining(featuresNow);
  // The *My gear* tiles still wearing the return mark (#58) — the carried items still chosen.
  const watchedGear: unknown = useWatch({ control, name: 'gear' });
  const markedGear = carriedGearMarks(carried, watchedGear);

  // The return key's walk, with the cylinders' own text fields where the group sits (#44): one
  // set per cylinder, recounted only when a cylinder is added or taken away. The guide walks where
  // it is drawn — after the course on a training dive (#63).
  const tankCount = useWatch({ control, name: 'tanks', compute: (tanks) => (tanks ?? []).length });
  const fieldOrder = FORM_FIELD_ORDER.flatMap((field): string[] => {
    if (field === 'tanks') return tankFieldOrder(tankCount);
    if (field === 'guide') return trainingHeld ? [] : [field];
    if (field === 'course') return trainingHeld ? [field, 'guide'] : [field];
    return [field];
  });
  // The *Fill in* page's walk (#40), its rows top to bottom: the site and the rows a pick there
  // changed — the *Cylinder* row's *Other* figures among them — then max depth, duration, the
  // pressure slots, and the usual extras in the form's own order. As above, only a text field on
  // screen ever registers, so the pickers and chip rows named here are stepped over.
  const perTank = (keys: readonly string[]) =>
    Array.from({ length: tankCount }, (_, index) => keys.map((key) => `tanks.${index}.${key}`)).flat();
  const fillOrder = [
    'siteName',
    ...SITE_ROWS.filter((row) => row !== 'cylinder'),
    ...perTank(['sizeL', 'workingBar']),
    'maxDepthM',
    'durationMin',
    ...perTank(['startBar', 'endBar']),
    ...(ask?.extras ?? []),
  ];

  // §2.2's "groups remember themselves", in four layers that must be applied in this order.
  //
  // `remembered` is the persisted half — which groups the diver last left open — and it lands
  // asynchronously like every other read on this screen. **The groups are drawn before it
  // arrives rather than held back for it**, which is the one place this screen deliberately
  // does NOT follow M1f's waiting frame, and the reason is what M1f's own rule turns on: every
  // case that frame exists for was a screen STATING something untrue about the dive ("Dive not
  // found." over a dive that was there, a blank form over a real one). A collapsed group states
  // nothing — the fields are there, unexpanded, which is a state the diver reaches by hand
  // every day — and withholding seven headers until a local settings row answers would move more
  // on screen than letting a remembered group open a frame late. The half that CAN be answered
  // with no read at all, "does this dive already have a value in there", is answered
  // immediately, and that is the half carry-over makes urgent.
  //
  // `toggled` is what the diver has done on THIS form, and it outranks both rules — including
  // closing a group the value rule wants open, which is the whole point of a control.
  //
  // **The groups that start open (M1i) are drawn open on that first frame too**, rather than
  // waiting for the memory to say whether the diver collapsed them. Both flashes are one frame
  // and one of them is rarer: a diver who has collapsed *Times & depth* sees it close, where
  // gating the default on `resolved` would open a group on every diver who has not. The rule is
  // the same one this paragraph already applies to the remembered half — correct late beats
  // moving more on screen.
  //
  // **The empty logbook is the fourth layer and it is a starting state too** (§2.2, M1i): with
  // no dives at all, every group opens. It is read off `dives` — the same `useDives()` call
  // carry-over already needs, never a second query — rather than off `carried.values`, because
  // the two are not the same question: a second dive whose predecessor recorded nothing holds
  // exactly what a first dive holds, and it must follow the ordinary rule. `dives` also answers
  // it correctly in edit mode without a branch, since a dive being edited is itself in the list.
  //
  // **Gated on `resolved`, unlike the two layers above**, and the asymmetry is deliberate:
  // `dives` is `[]` before the read answers, so an ungated condition would be true for one
  // frame for EVERY diver and then close five groups under all of them — the direction this
  // screen's own rule rejects. Gated, the only frame anyone sees wrong is the first-ever
  // diver's, and it grows content rather than hiding it, which is the same call
  // `cylinderStartsOpen` above makes in the same words.
  const { remembered, resolved: rememberedResolved } = useOpenFormGroups();
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const openByRule = defaultOpenGroups(carried.values, remembered, resolved && dives.length === 0, gearItems);
  // **Groups a gesture opened for this form alone** (#63): turning Training off moves the guide
  // back into *People*, and a carried guide must not land in a closed group, out of sight and
  // still to be saved — §2.2's value rule, applied at the moment the value arrives rather than at
  // seed time. And a value changed inside the open *Water & entry* keeps it open (`keepWaterOpen`).
  // Never written to the remembered state: the diver did not choose to open the group. Under
  // `toggled`, so a collapse of their own still wins, as an ordinary toggle — and over the fold.
  const [openedForThisForm, setOpenedForThisForm] = useState<ReadonlySet<FormGroupId>>(new Set());
  /**
   * **A value changed inside the open *Water & entry*** (#63's review) is the diver working there:
   * tapping Boat on a shore dive at a boat-only site makes the dive say what the site says, and
   * the fold must not shut the group under their finger. Counted as their own opening for this
   * form, never remembered. Only the rows inside the group call it; the several-way *Entry* row
   * under the closed group is outside it and leaves it closed.
   */
  const keepWaterOpen = useCallback(
    () => setOpenedForThisForm((open) => (open.has('water') ? open : new Set(open).add('water'))),
    [],
  );

  /**
   * **The site's water and way in as one line** (#63), while the dive says what the site says
   * (`waterFold`): *Water & entry* is then closed over `Ocean · Boat` and *from the site* — with the
   * site's salinity between them when its water would say another, *Lake · Salt · Shore* — and a
   * site with several ways in asks its entry under the closed group instead. Computed from the
   * LIVE values, so changing the water body in the opened group ends the fold; the group itself
   * stays open through that, and through a change that starts the fold, because the toggle that
   * opened it and a change made inside it (`keepWaterOpen`) both outrank the fold.
   */
  const watchedSalinity: unknown = useWatch({ control, name: 'salinity' });
  const watchedEntry: unknown = useWatch({ control, name: 'entry' });
  const asText = (value: unknown) => (typeof value === 'string' ? value : null);
  const fold = waterFold(siteHere, {
    waterBody: asText(waterBodyNow),
    salinity: asText(watchedSalinity),
    entry: asText(watchedEntry),
  });
  const waterLine =
    fold === null
      ? null
      : {
          hint: [
            formatWaterBody(fold.waterBody),
            fold.salinity !== null && formatSalinity(fold.salinity),
            fold.entry !== null && formatEntry(fold.entry),
          ]
            .filter(Boolean)
            .join(' · '),
          hintCaption: t('field.fromTheSite'),
        };
  const waysIn = siteWaysIn(siteHere);

  /**
   * A diver's press on a group header: shown at once, and written back so the next dive opens
   * the same way.
   *
   * **The write is the stored memory with EVERY toggle of this form applied**, not just this
   * one, and that is what makes two quick presses safe. A write composed from `remembered` plus
   * the single group just pressed would be computed from a row that the first write has not
   * landed in yet, so opening Conditions and then People would store People alone.
   *
   * **A collapse is written as `false`, not as an absence** (M1i), which is the half that makes
   * "open by default" survive a diver disagreeing with it: an id simply left out means *never
   * decided*, and the group would start open again on the next dive. That is what the old
   * set-of-open-ids could not say.
   *
   * **Nothing is written until the read has answered**, because `remembered` is `{}` until then
   * and `{}` is also what "the diver has never decided about any group" looks like — so an early
   * press would store a memory built on an answer nobody has, erasing whatever was really there.
   * The press still opens the group; only the memory of it is skipped, which costs one tap on
   * the next dive and cannot destroy anything.
   *
   * The write is fire-and-forget with its failure swallowed, deliberately, and it is the same
   * line `readOpenFormGroups` draws: §10's "a local save failure is shown to the diver" is about
   * a DIVE. A notice over the form a diver is filling in, about which groups will be open next
   * time, would be a failure shown over the wrong thing — and §1 binds hardest here,
   * since nothing about a display preference may interrupt a save.
   */
  const toggleGroup = (id: FormGroupId, open: boolean) => {
    const next = new Map(toggled);
    next.set(id, open);
    setToggled(next);
    if (!rememberedResolved) return;
    const stored = { ...remembered };
    for (const [group, isOpen] of next) stored[group] = isOpen;
    void setOpenFormGroups(db, stored).catch(() => {});
  };

  /** One group's props, from `FORM_GROUPS`' own entry — so a group's title, its persisted id
   * and the fields §2.2's value rule reads cannot be three different opinions. */
  const groupProps = (id: FormGroupId) => ({
    title: t(FORM_GROUPS[id].titleKey),
    scheme,
    expanded:
      toggled.get(id) ??
      // The fold outranks the rules that would open *Water & entry* — the remembered state, a value
      // in the group — and only the diver's own gestures outrank it: their toggle, and this form's
      // own openings (a value changed inside the open group, `keepWaterOpen`).
      (openedForThisForm.has(id) || (id === 'water' && waterLine !== null ? false : openByRule.has(id))),
    onToggle: (open: boolean) => toggleGroup(id, open),
    ...(id === 'water' && waterLine !== null ? waterLine : {}),
  });

  /**
   * ***Open the full form*** on the *Fill in* page (#40): the same form, in the full layout, in
   * place — every value the page took stays where it is, because the form state never moves.
   *
   * **Each group holding a row the page was showing opens for this form** (`openedForThisForm`,
   * never remembered), so what the diver was just filling in is still in view on the other side:
   * a depth typed on the page must not land in a *Times & depth* the diver collapsed on their
   * last dive. A gesture of theirs, like the guide's *People* above, and under `toggled` likewise.
   */
  const openFullForm = () => {
    if (ask !== null) {
      const shown = new Set<string>([
        ...ask.basics.map((basic) => BASIC_FIELDS[basic]),
        ...[...siteRows].map((row) => SITE_ROW_FIELDS[row]),
        ...ask.extras,
      ]);
      const groups = FORM_GROUP_IDS.filter((id) => FORM_GROUPS[id].fields.some((field) => shown.has(field)));
      setOpenedForThisForm((open) => new Set([...open, ...groups]));
    }
    setLayout('full');
  };

  // Shared by every field below rather than one closure per field, so there is exactly one
  // place that can get a field's own state transition wrong. Reads the LATEST state through a
  // functional updater rather than a value captured at render time — the same reasoning
  // `ReorderControls.tsx` documents for staying stateless.
  //
  // It does **three** things, and only the first is visible on the row it fires for.
  //
  // Dropping the mark is the visible half ("overwriting is just typing, and drops the chip",
  // §0.6). Recording the field in `typed` is the half that has to outlive the drop: this fires
  // on every keystroke, including keystrokes that land BEFORE `useDives()` has resolved and
  // therefore before there is any mark to drop — and when carry-over lands a moment later,
  // that is exactly the field a recomputed `computeCarriedPaths` would mark as carried, over
  // text the diver typed. It used to bail out early whenever `name` was not already marked,
  // which is the same condition, so the one case that needed recording was the one case it
  // skipped.
  //
  // **`emptied` is the third, and it is what tells the two gestures apart** (M1h). Both drop
  // the mark, and until §0.6 asked for a cleared state that was the whole of what either
  // needed to say. Now the difference is a sentence on screen: over a carried value `true` puts the
  // field in `cleared` so its row reads *Not set · cleared*, and `false` takes it back out, because a
  // field the diver has put a value into is not empty and a tag saying it is would be a lie the save
  // is about to contradict. The false direction matters as much as the true one: clear a
  // carried centre, change your mind, pick another — the tag has to go with the blank it
  // described.
  //
  // The early return moved rather than disappeared, and it now has to account for that third
  // fact too: only when a field is recorded, unmarked AND already on the right side of
  // `cleared` is there nothing left to change, so a second keystroke returns the same
  // reference and re-renders nothing. **It needs no fourth condition for `fromSite`**, and
  // that is an invariant rather than an oversight: a typed field is never one the site is
  // answering for (a pick that answers for a typed field releases it from `typed`, #53), so the
  // two sets cannot both hold `name`,
  // and the delete below is what keeps it that way from the other side.
  //
  // **Whether the emptied value was a carried one is asked here, of the state as it stands**, and not
  // by the caller: *Clear* arrives from a page that can stay open while the form reseeds under it
  // (#156), so a row that held the last dive's centre when it opened may hold nothing of carry-over's
  // by then. A field already cleared stays cleared.
  const noteTouched = useCallback((name: FieldPath<DiveFormInput>, emptied: boolean) => {
    setCarried((prev) => {
      const thrownAway = emptied && (prev.paths.has(name) || prev.cleared.has(name));
      if (prev.typed.has(name) && !prev.paths.has(name) && prev.cleared.has(name) === thrownAway) return prev;
      const paths = new Set(prev.paths);
      paths.delete(name);
      const typed = new Set(prev.typed);
      typed.add(name);
      const cleared = new Set(prev.cleared);
      if (thrownAway) cleared.add(name);
      else cleared.delete(name);
      // A value the diver typed over the catalogue's is theirs until they pick a site that knows
      // that row (#53: a site sets what it knows), or touch it again.
      const fromSite = new Set(prev.fromSite);
      fromSite.delete(name);
      const fromWaterBody = new Set(prev.fromWaterBody);
      fromWaterBody.delete(name);
      return { ...prev, paths, cleared, typed, fromSite, fromWaterBody };
    });
    touchedSincePickRef.current.add(name);
  }, []);

  /** The diver put a value in this field — typed it, picked it, or chose a chip — or pressed a chosen
   * chip off or emptied a typed value, which are edits too (`CarryOverControls.onDrop`). Drops the mark
   * and any cleared tag. */
  const dropCarried = useCallback(
    (name: FieldPath<DiveFormInput>) => noteTouched(name, false),
    [noteTouched],
  );

  /** The diver pressed a clear — a group's clear control, or *Clear* over a place in its picker
   * (`CarryOverControls.onClear`). Drops the mark, and over a carried value leaves §0.6's cleared
   * tag behind, which is the one thing that distinguishes it from the gesture above landing on an
   * already-empty field. */
  const clearCarried = useCallback(
    (name: FieldPath<DiveFormInput>) => noteTouched(name, true),
    [noteTouched],
  );

  /**
   * **A press in the *On this dive* set** (#63), told which members it moved. Only a press that
   * moves Night stops the sunset rule, and only one that moves Training drops Training's carried
   * mark: a press on Wreck is about the wreck, and leaves the rule running and the mark on. One
   * that turns Training off over a guide opens *People*, where the guide goes back to
   * (`openedForThisForm`).
   */
  const onFeaturesTouched = useCallback(
    (previous: readonly string[], next: readonly string[]) => {
      const moved = (token: string) => previous.includes(token) !== next.includes(token);
      if (moved('night')) setNightRule('decided');
      if (moved('training')) dropCarried('features');
      // Training off sends the guide back to *People*: open it for this form if there is one.
      if (previous.includes('training') && !next.includes('training') && toInputString(getValues('guide')).trim() !== '') {
        setOpenedForThisForm((open) => (open.has('people') ? open : new Set(open).add('people')));
      }
    },
    [dropCarried, getValues],
  );

  /**
   * **A press on a *My gear* tile** (#58), told the list before and after it. The tile it moved is
   * recorded in `pressedGear`, and its mark is gone for the rest of the form, whichever way it went
   * and even if it is chosen again (`carriedGearMarks`) — as #63's Training drops its mark once
   * pressed; the other carried tiles keep theirs. Once no carried tile is still marked the `gear`
   * path drops — the diver has dealt with what the last dive brought, so the caption stops counting
   * it. Read from the latest seed (`carriedRef`): a press lands after the commit that drew the tile.
   */
  const onGearTouched = useCallback(
    (previous: readonly string[], next: readonly string[]) => {
      const moved = [...previous.filter((id) => !next.includes(id)), ...next.filter((id) => !previous.includes(id))];
      const pressed = new Set([...carriedRef.current.pressedGear, ...moved]);
      setCarried((prev) =>
        moved.every((id) => prev.pressedGear.has(id))
          ? prev
          : { ...prev, pressedGear: new Set([...prev.pressedGear, ...moved]) },
      );
      const stillMarked = asTokens(carriedRef.current.values.gear).some((id) => next.includes(id) && !pressed.has(id));
      if (!stillMarked) dropCarried('gear');
    },
    [dropCarried],
  );

  // §0.6's carried treatment, bundled once and handed to every field row — see
  // `CarryOverControls` for why it is one prop and why it goes to fresh rows too. Rebuilt each
  // render, which costs nothing: these are plain props on components nothing memoises, and the
  // two sets inside it are the very values a re-render exists to deliver.
  /**
   * **The water body sets the salinity** (#53, the owner's call): the diver tapped, deselected or
   * cleared the water body, so the salinity follows it — salt behind a hidden row for the ocean;
   * the paired site's or the inherited salinity when it was for this same water; otherwise fresh,
   * *from the water body*. A salinity set by hand was about the water the dive was in before, so it
   * goes too. `salinityFor` owns the order; this owns the write and the marks, and holds the two rows
   * together against a reseed (`SeedState.held`).
   */
  const onWaterBodyPicked = useCallback(
    (previous: unknown, chosen: unknown) => {
      const word = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
      if (word(previous) === word(chosen)) return;
      const { inherited } = carriedRef.current;
      const answer = salinityFor({
        waterBody: chosen,
        typed: undefined,
        site: siteAnswering(carriedRef.current),
        inherited,
      });
      // As for a pick: a site that says what the last dive said has overwritten nothing.
      const agrees = answer.value === stated(inherited.salinity);
      setValue('salinity', answer.value, { shouldDirty: true });
      setCarried((prev) => {
        const typed = new Set(prev.typed);
        const cleared = new Set(prev.cleared);
        const paths = new Set(prev.paths);
        const fromSite = new Set(prev.fromSite);
        const fromWaterBody = new Set(prev.fromWaterBody);
        for (const set of [typed, cleared, paths, fromSite, fromWaterBody]) set.delete('salinity');
        if (answer.source === 'waterBody') fromWaterBody.add('salinity');
        else if (answer.source === 'site' && !agrees) fromSite.add('salinity');
        else if (mode === 'create' && hasCarriedValue(answer.value)) paths.add('salinity');
        const held = new Map(prev.held).set('waterBody', stated(chosen));
        holdBrought(held, answer.value, inherited);
        return { ...prev, typed, cleared, paths, fromSite, fromWaterBody, held };
      });
    },
    [mode, setValue],
  );

  /**
   * **A salinity or an entry the diver chose is held too** (PR #80's review, `SeedState.held`): a
   * choice equal to the seed's value is never recorded as changed, so `keepDirtyValues` would let a
   * reseed drop it — the diver who tapped Salt and then Fresh over a lake's Fresh would have watched the
   * row empty.
   */
  const holdRow = useCallback((field: 'entry' | 'salinity', chosen: unknown) => {
    setCarried((prev) => ({ ...prev, held: new Map(prev.held).set(field, stated(chosen)) }));
  }, []);

  const tanksMoved = useCallback((move: TankMove) => {
    setCarried((prev) => ({
      ...prev,
      paths: shiftTankPaths(prev.paths, move),
      cleared: shiftTankPaths(prev.cleared, move),
      typed: shiftTankPaths(prev.typed, move),
      fromSite: shiftTankPaths(prev.fromSite, move),
      fromWaterBody: shiftTankPaths(prev.fromWaterBody, move),
    }));
    const touched = touchedSincePickRef.current;
    const shifted = shiftTankPaths(touched, move);
    touched.clear();
    shifted.forEach((path) => touched.add(path));
  }, []);

  const carryOver: CarryOverControls = {
    paths: carried.paths,
    cleared: carried.cleared,
    onDrop: dropCarried,
    onClear: clearCarried,
    onTanksMoved: tanksMoved,
  };

  // The id half of DESIGN.md §6's `site_id` + `site_name` snapshot pair, moved by whatever
  // gesture last set the name: a pick's own id, or `null` when the diver cleared the row in its
  // picker. Shared by the Site and Centre rows, like `dropCarried` above, so there is one place that
  // can get the pairing wrong rather than two.
  //
  // **`siteId` and `centerId` gain no visible row from this.** They are not fields a diver
  // types — §6 stores them as the app's half of a snapshot — so they are written straight
  // into the form through `setValue`, exactly as `blankFormValues` already seeds them.
  // `shouldDirty` says it is the diver's work, as the row's `Controller` says of the name.
  //
  // **Neither half is kept through a reseed by that, and it is why `name` is here.**
  // `resetOptions.keepDirtyValues` re-syncs every field react-hook-form has not RECORDED in
  // `dirtyFields`, and a gesture that writes what the seed already holds records nothing. Either
  // half can be that one: the name, when carry-over held it without an id; the id, after a *Clear*
  // over a row that opened empty; both, when the pick is the last dive's own place. `useDives()` can
  // resolve after this gesture, and a newer dive then put its own place into that half alone, so
  // the dive was saved holding one site's id under another site's name (§10). So the whole pair goes
  // into `SeedState.pairs`, which puts it back into the seed instead of trying to defend it from
  // one; `withPairs` owns the substitution.
  //
  // `dropCarried` goes with it so the id leaves the carried set with its name. Nothing draws
  // a chip for an id today (`computeCarriedPaths` marks it, nothing reads that mark), but a
  // set that still called the id carried after the diver replaced it would be wrong in the
  // quiet way that only shows up the day something does read it.

  // Whether anyone is signed in — for the place rows' caption alone, which says *on this phone
  // only* under a guest's own unpublished row (issue #19). `session === null` rather than
  // `resolved`: a keychain that has not answered yet reads as a guest for a frame, which costs a
  // caption, never a gesture.
  const signedIn = useAuthSession().session !== null;

  /**
   * **One picker at a time, for both place rows** — and for the gear grid's item page (#58,
   * `addGearItem`). A press on Site, Centre or *Add item* claims this; the form being focused
   * again — the page closed, by any of its ways out — releases it. A ref rather
   * than state, because two taps can land before the re-render a state would need; one claim for
   * the screen rather than one per row, because a tap on Site and a tap on Centre before the page
   * has covered the form would otherwise stack two pickers. It lives on the screen rather than in
   * `navigation/placePick.ts`'s registry: a request the registry never heard forgotten would wedge
   * a lock there until reload, while focus always comes back.
   */
  const pickerOpenRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      pickerOpenRef.current = false;
    }, []),
  );

  /**
   * ***Add item* and *+ Add your gear*** (#58): the item page, pushed over the form, which adds the
   * item to the diver's gear and hands its id back (`navigation/gearPick.ts`). The id joins the list
   * as it stands when it lands — chosen, and unmarked, since it came from no dive — read then rather
   * than at the press, so nothing the list held is lost. The item stays the diver's even if this
   * dive is then thrown away. The same one-page claim as the place rows: a second tap before the
   * page has covered the form must not stack a second page.
   */
  const addGearItem = useCallback(() => {
    if (pickerOpenRef.current) return;
    pickerOpenRef.current = true;
    openNewGearItem((id) => setValue('gear', [...asTokens(getValues('gear')), id], { shouldDirty: true }));
  }, [getValues, setValue]);

  /**
   * **What the *Choose a site / Choose a centre* page is told about this dive**, read at the
   * press so the chips the diver set a moment ago are in it.
   *
   * The water and entry are `siteFactsFrom`'s answer (domain/diveFormSchema.ts) — §2.3's one
   * owner of what a dive may hand a new site, values coerced the way the save path coerces them —
   * so the *New dive site* page prefills from exactly what that rule allows and from nothing else.
   * Its name half is not the picker's business (the page names the row from what the diver typed
   * into its search) and is dropped here. `siteId` is the dive's paired site, which the centre
   * picker ranks centres near. `diveId` is this dive in edit mode, which the picker leaves out of
   * *Dived here* for the reason `history` below leaves it out of the form's own suggestions.
   *
   * A plain function: it is called on a press, and nothing holds on to its identity.
   */
  const diveContext = (): DiveContext => {
    const values = getValues();
    const { entry, salinity, waterBody } = siteFactsFrom(toInputString(values.siteName), values);
    const siteId = toInputString(values.siteId).trim();
    return {
      entry,
      // A salinity the water body chose is not a fact this dive recorded (#53): the New dive site
      // page re-derives it from the water body it is handed, and captions it as the rule's.
      salinity: carried.fromWaterBody.has('salinity') ? null : salinity,
      waterBody,
      siteId: siteId === '' ? null : siteId,
      diveId: mode === 'edit' && diveId !== undefined ? diveId : null,
    };
  };

  /**
   * **DESIGN.md §2.1's site defaults, applied to the three rows §2.2 calls properties of the
   * place** — *"picking a site prefills entry, salinity, and water body from the site's own
   * defaults — and those win over carry-over when you switch sites"*, which M2r found had only
   * ever been built in the direction that fills the catalogue.
   *
   * `siteDefaultFills` (domain/siteDefaults.ts) owns the precedence and the whole of what a
   * `null` column means; this owns the three things that are the screen's — **when** it runs,
   * **which** site row it asks about, and what happens to §0.6's marks.
   *
   * ── When ─────────────────────────────────────────────────────────────────────────────────
   *
   * **On a diver's own gesture, never on a seeded id.** Carry-over brings a `siteId` across
   * with the name (`CARRIED_FIELDS`), and a rule that fired on the *presence* of an id would
   * re-decide those three rows on every new dive at a site the diver has dived before — the
   * site's generic answer overwriting the answer their own last dive at that very site gave,
   * which is worse evidence, not better. §2.1's sentence says *picking*, and this is wired to
   * the gesture that pairs a dive to a site — a pick on the *Site* row — rather than to the
   * field's value.
   *
   * **On a stored dive too, but only when the diver moves it** (#53, the owner's call). Opening a
   * stored dive never runs this: its three columns are the diver's record of the water they were
   * in, and the catalogue's later opinion is not a reason to rewrite them. Moving the dive to
   * another site is the diver saying where it was, so the site sets what it knows there as on a
   * new dive, with the stored values standing in for carry-over (and no carried marks, which edit
   * mode never shows).
   *
   * ── Which row ────────────────────────────────────────────────────────────────────────────
   *
   * `getDiveSite` (db/catalogue.ts), which applies `pickable` — live and `active`. So every
   * way of not having an answer collapses into one: never pulled, tombstoned, merged away or
   * hidden, all `null`, all meaning *the catalogue does not know*, and all leaving carry-over
   * to answer. **Following a merge is deliberately not done here**: M2r owns where a merged row
   * sends a dive, it does it on the pull that delivers the merge, and a second implementation
   * on this screen is the defect that report's own §8 warns whoever builds the merge screen
   * about. A pick can barely produce one anyway — the picker lists only `pickable` rows
   * (`diveSiteRowsQuery`).
   *
   * §1, *never block a save*: the read is a by-product, so a rejection is the same answer as a
   * row that says nothing rather than something the diver has to deal with (`pairedSite`).
   *
   * ── The marks ────────────────────────────────────────────────────────────────────────────
   *
   * §0.6's return mark says *this came from your last dive*, and it is dropped exactly where
   * that stops being true: on a row whose value the site replaced (`SiteDefaultFill.fromSite`),
   * and never on one where the site merely agrees with carry-over. That second half is what
   * makes creating a site from the picker (issue #19) leave this form exactly as it found it —
   * the *New dive site* page prefilled the row *from this dive* (`diveContext`, through
   * `siteFactsFrom`), so reading it back can only say what carry-over already said unless the
   * diver changed it there, and a rule keyed on "the site supplied a value" rather than on "the
   * site replaced one" would silently strip three marks for no change in value at all.
   *
   * **A site default gets no mark of its own, and that is the decision** rather than a gap; the
   * report for this task carries the argument. The short of it: the mark's legend names a dive
   * (`carriedFromLabel`) and one mark over two sources would stop that legend answering the
   * question it exists for, a second symbol is new vocabulary for one case, and this app
   * already fills several rows from a stored record on one tap and marks none of them.
   *
   * ── The two races, which are one guard each ───────────────────────────────────────────────
   *
   * The read is asynchronous, so two things can happen between the tap and the answer. The
   * diver can pick a *second* site, and the first read's answer must not land on top of the
   * second's — hence the id check, which is against the form's own `siteId` rather than against
   * a token, because that field is the whole of what "which site is this dive at" means. And
   * the diver can touch one of the three rows, which is why `typed` is read from
   * `carriedRef` **after** the await: a chip pressed while the read was out is the diver's, and
   * a row the diver touches while the read is out is theirs (`touchedSincePickRef`, passed as
   * `keep`), however the site would override a value set before the pick.
   */
  const applySiteDefaults = useCallback(
    async (id: string | null) => {
      // Unpairing is the same rule with nothing in the site's tier, so it needs no branch of its
      // own — but there is nothing to recompute once no site is answering for anything, which is
      // the case whenever the diver clears a site carry-over brought, or a stored dive's own: its water
      // stays its own record.
      if (id === null && siteAnswering(carriedRef.current) === null) return;
      touchedSincePickRef.current = new Set<string>();
      const site = id === null ? null : await pairedSite(id);
      // The diver moved on while the read was out — picked another site, or emptied the row,
      // which is `siteId` back to null. Either way this answer is about a site the dive is no
      // longer at.
      if (toInputString(getValues('siteId')).trim() !== (id ?? '')) return;
      const { typed, held: tapped, inherited } = carriedRef.current;
      // What the form holds NOW, read after the await: a water body tapped while the read was out
      // is the one the salinity has to follow (#53).
      const current: InheritedValues = {
        entry: getValues('entry'),
        salinity: getValues('salinity'),
        waterBody: getValues('waterBody'),
      };
      // The salinity a tapped water body brought counts as set by hand, so it stays with that water. Not
      // where this site names the water itself: that is the site's answer now, and its salinity with it.
      const namesWater = site !== null && stated(site.waterBody) !== null && !touchedSincePickRef.current.has('waterBody');
      const handSet = namesWater ? typed : new Set<string>([...typed, ...tapped.keys()]);
      const { fills, released } = siteDefaultFills(site, inherited, handSet, current, touchedSincePickRef.current);
      // The rows this pick changed, for the *Fill in* page to add under its *Site* row (`siteRows`):
      // a write of the value a row already held changed nothing, and adds nothing.
      if (page === 'fill') {
        noteSiteRows(
          fills.filter((fill) => stated(fill.value) !== stated(current[fill.field])).map((fill) => fill.field),
        );
      }
      // `shouldDirty`, so that the question before leaving follows what the rows say. What keeps these
      // three through a reseed is `answering` below, not this: react-hook-form keeps what it has recorded
      // in `dirtyFields` and nothing else, and a site that says what the seed says records nothing.
      for (const fill of fills) setValue(fill.field, fill.value, { shouldDirty: true });
      setCarried((prev) => {
        const paths = new Set(prev.paths);
        const fromSite = new Set(prev.fromSite);
        const fromWaterBody = new Set(prev.fromWaterBody);
        const typedNow = new Set(prev.typed);
        const cleared = new Set(prev.cleared);
        // The diver's values this pick overrode (#53) are the site's now, and the next pick
        // reads them as it reads any other.
        for (const field of released) {
          typedNow.delete(field);
          cleared.delete(field);
        }
        for (const fill of fills) {
          fromSite.delete(fill.field);
          fromWaterBody.delete(fill.field);
          paths.delete(fill.field);
          if (fill.fromSite) fromSite.add(fill.field);
          else if (fill.fromWaterBody) fromWaterBody.add(fill.field);
          // Carry-over is answering again, so §0.6's mark is right again — and it is recomputed
          // from the value rather than restored from a memory of having been there, which is the
          // same expression `seedStateFor` uses and therefore cannot disagree with it about what
          // counts as a carried value. Never in edit mode, which shows no carried marks at all:
          // its "carry-over" is the dive's own stored value.
          else if (mode === 'create' && hasCarriedValue(fill.value)) paths.add(fill.field);
        }
        const held = new Map(prev.held);
        for (const fill of fills) held.delete(fill.field);
        // Over a water body the diver tapped and this site did not answer, a salinity the last site took
        // with it is that water's again.
        const salinity = fills.find((fill) => fill.field === 'salinity');
        if (held.has('waterBody') && salinity !== undefined) holdBrought(held, salinity.value, inherited);
        return { ...prev, paths, fromSite, fromWaterBody, typed: typedNow, cleared, held, answering: { site } };
      });
    },
    [page, mode, getValues, setValue, noteSiteRows],
  );

  const setPairedId = useCallback(
    (field: SuggestedField, id: string | null, name: string) => {
      const idField = pairedIdField(field);
      // `buddy` and `guide` have no id column at all (§2.3: "they stay private text, not
      // user accounts"), so there is nothing to pair and nothing to clear.
      if (idField === null) return;
      // **Changing the site sets what it knows; re-picking the one the dive is at changes
      // nothing** (#53, PR #80's review) — a stored dive opened and paired to its own site again
      // keeps its record of the water, and a new dive keeps what the diver set by hand.
      const sameSite = idField === 'siteId' && toInputString(getValues('siteId')).trim() === (id ?? '');
      // **The last dive's own site, picked by the diver, is answered for by what that dive recorded**, so
      // a newer one logged somewhere else changes nothing it said. Its salinity only with its water: one
      // recorded without the other says nothing about the water of another dive. Only the first time:
      // after that, and at a place the dive was opened from, the site has answered already. Never in edit
      // mode, whose seed is the dive itself.
      const { typed, place, inherited } = carriedRef.current;
      const asLastDive = mode === 'create' && sameSite && id !== null && !typed.has('siteId') && place?.kind !== 'site';
      const dived = siteFactsFrom(name, inherited as DiveFormInput);
      const said = dived.waterBody === null ? { ...dived, salinity: null } : dived;
      setValue(idField, id, { shouldDirty: true });
      dropCarried(idField);
      setCarried((prev) => {
        const pairs = new Map(prev.pairs);
        // The name is the caller's rather than `getValues(field)`, because a pick sets the id
        // first and lets the `Controller` deliver the spelling after — so reading the form here
        // would capture the name the row held before the pick.
        //
        // **A *Clear* is an answer like a pick**, and is held like one: neither half, rather than
        // no pair, or a newer dive would fill the row the diver had just emptied.
        pairs.set(field, id === null ? { id: null, name: null } : { id, name });
        return asLastDive ? { ...prev, pairs, answering: { site: said } } : { ...prev, pairs };
      });
      // **Only the site half**, and the asymmetry is §2.3's own, read backwards: a dive knows a
      // great deal about the site it happened at and nothing about the shop on shore, so a new
      // centre inherits its name alone and a centre has nothing to give back.
      if (idField === 'siteId' && !sameSite) {
        // The dive moved to another site in this session, which is what lets edit mode
        // re-assume a cylinder that was only ever an assumption (#44, the effect above).
        siteChangedRef.current = true;
        // What the *Fill in* page compares the back gas against, to see the assumption land.
        if (page === 'fill') setSpecAtPick(cylinderSpecs(getValues('tanks')));
        void applySiteDefaults(id);
      }
    },
    [mode, page, getValues, setValue, dropCarried, applySiteDefaults],
  );

  /**
   * The way out, on *Cancel* and after a save: back to where the form was opened from. With nothing
   * beneath it — a form reloaded in a browser — that is the logbook, or the page of the place the dive
   * was opened from (#157), unless this phone turned out not to hold it. One still on its way has a page
   * that says so.
   */
  const leave = () => {
    if (from === null || (at.ready && at.pressed === null && at.awaited === null)) backToDives();
    else backToPlace(from.kind, from.id);
  };

  // Non-null only while a save attempt has failed and not yet been retried — cleared at
  // the START of the next attempt (below), never on a timer or a dismiss tap, so it
  // reads as "still true" for exactly as long as it still is.
  const [saveError, setSaveError] = useState<string | null>(null);

  // DESIGN.md §10's in-flight save guard, in two halves that must not be confused with each
  // other. `savingRef` is the guard: written and read synchronously inside `onValid`, so the
  // second tap of a double-tap is turned away before it can reach `createDive`. `saving` is
  // only how that state is SHOWN — a render-visible flag for the control's `disabled` and
  // `accessibilityState`, which by definition lags at least one render behind the ref and
  // therefore could never have enforced anything on its own.
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);

  const onValid = async (values: DiveFormValues) => {
    // The latch, not `saving` below: both taps of a double-tap reach here through
    // `handleSubmit`'s own async resolver before React has rendered anything, so a state
    // flag read at render time is still `false` for the second one. A ref is written and
    // read synchronously, which is the only thing fast enough to turn the second tap away.
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      if (mode === 'edit') {
        // Nothing to write to. Told, not swallowed, and above all not turned into a
        // `createDive` — see missingDiveMessage.
        if (target === null) {
          setSaveError(missingDiveMessage());
          return;
        }
        // Only what changed (`toDivePatch`), never the whole row: an untouched field must
        // stay untouched, and a field the diver emptied must be cleared — two different
        // instructions the repository tells apart by `undefined` versus `null`.
        //
        // **`status` is not in that diff.** It is not a form field (issue #40); `updateDive`
        // writes `'logged'` on every edit itself, so the `'planned'` an older build wrote ends
        // there — to this form it was only ever a dive.
        // `units` is what the figures in front of the diver mean; `toDivePatch` converts
        // each back to SI before diffing it against the stored dive, so an untouched field
        // produces no patch entry at all rather than a re-quantised one. See that
        // function's own docblock — this is the one call that would silently rewrite every
        // imperial diver's stored depths if the argument were dropped.
        const patch = toDivePatch(target, withCourseOnlyForTraining(values, target), units);
        await updateDive(db, target.id, patch);
      } else {
        await createDive(db, toNewDiveInput(withCourseOnlyForTraining(oceanIsSalt(values)), units));
      }
      // Lifted before leaving, and this is the whole of what M3m's discard guard needs from
      // the save: the form is at its dirtiest right now, and without this the guard would meet
      // a dirty form on the way out and ask whether to throw away the dive it has just written.
      leaveFreely();
      // Through navigation/leaveScreen.ts, not a private copy of its guard: this
      // screen is reachable directly by URL exactly as DiveDetailScreen is, and a diver who
      // deep-linked into the form and saved must land somewhere rather than sitting on a
      // form that has already been written.
      leave();
    } catch {
      setSaveError(saveErrorMessage());
    } finally {
      // Released on both paths. A failed save that left the control latched shut would
      // strand the diver on a form they cannot resubmit — the same "told nothing, can do
      // nothing" dead end §1 exists to prevent, arrived at from the opposite direction.
      savingRef.current = false;
      setSaving(false);
    }
  };

  // What this form is, from the one owner of that string (`headingFor`). Not read by the waiting
  // frame below, which draws no heading — see that branch.
  const heading = headingFor(mode);

  // **Edit mode draws no fields until the dives read has answered** (M1f). Until it does,
  // `target` is `null` — and `null` meant "no such dive" and "not read yet" at once, so edit
  // mode seeded from `blankFormValues()` and drew thirty empty rows asserting that this dive
  // has no site, no depth and no duration. A false statement, made every time the screen
  // opened, corrected a render later; the same defect `DiveDetailScreen` showed as "Dive not
  // found." and this screen shows as a form. §7's sync makes the first read slower, which
  // makes the window this is visible in longer, not shorter.
  //
  // **Create mode never waits, and the `mode` check is the point of this line rather than a
  // detail of it.** A new dive's blank form is the honest one — there is no dive for it to be
  // blank ABOUT — and it is the app's most-used gesture (§2.2's "log a dive in under a
  // minute"). Carry-over arriving late is a FILL, handled by `keepDirtyValues`, not the
  // correction of a claim.
  //
  // What is drawn instead is this screen's frame: the way out, which is the one thing that is
  // true before anything has been read. It keeps its exact position when the fields arrive
  // under it — same root, same `‹ Cancel`, same scroll — so this is a frame filling in rather
  // than a screen replacing itself. The save control is deliberately absent: §1's "never block
  // a save" binds a control that refuses what a diver typed, and there is nothing typed and no
  // dive to write it to. What happens once the answer IS in is untouched, in both directions —
  // a real dive seeds and saves as before, and a dive that genuinely is not there still gets
  // today's blank form and `missingDiveMessage` on save, which is the direction that must
  // never loosen.
  //
  // **The heading is withheld too.** "Edit dive" over a dive nobody has read yet would be a
  // sentence said before there is anything to say it about, and `DiveDetailScreen` also answers
  // "no answer yet" exactly this way — the frame, the way out, and nothing said — so a second
  // word for it would be two vocabularies for one fact (§4.1). §0.6's way out is rendered here
  // exactly as it is on that screen, so the frame still reads as a screen and not as a failure.
  if (mode === 'edit' && !resolved) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <CancelControl styles={styles} onPress={leave} />
        {/* Empty, and still here: it is the same scroll the fields mount into, so nothing that
            is on screen moves when they do. No `formHeadingRow` inside it — that row carries the
            heading, which is withheld until there is a dive to be the heading of. */}
        <ScrollView style={styles.formScroll} contentContainerStyle={styles.formScrollContent} />
      </View>
    );
  }

  /**
   * On *Fill in*, a row a site pick there filled says so (#40): the form's *from the site*, the
   * words the closed *Water & entry* group already says the same thing with (`waterLine`). The
   * full layout passes nothing, as it always has — its rows sit inside that group.
   */
  const fromTheSite = (field: 'entry' | 'waterBody' | 'salinity') =>
    filling && carried.fromSite.has(field) ? t('field.fromTheSite') : undefined;

  /**
   * **The form's own rows, one element each, for the two layouts that draw them** (#40): the full
   * form below, and the *Fill in* page's clusters, which ask for the same fields with the same
   * controls — the site row that opens the picker, the figures with their units, the chips, tiles
   * and rating dots — so the two pages can never draw one field two ways. Only one layout is
   * mounted at a time, so a field still has one `Controller` on screen (the core strip's note).
   */
  const rows: Record<SharedRow, ReactNode> = {
    siteName: (
      <ControlledPlaceField
        control={control}
        name="siteName"
        label={t('field.site')}
        scheme={scheme}
        carryOver={carryOver}
        onPairedId={setPairedId}
        diveContext={diveContext}
        signedIn={signedIn}
        pickerOpenRef={pickerOpenRef}
        coming={comingTo('site')}
      />
    ),
    maxDepthM: (
      <ControlledTextField
        control={control}
        carryOver={carryOver}
        name="maxDepthM"
        label={t('field.maxDepth')}
        scheme={scheme}
        keyboardType="decimal-pad"
        mono
        unit={unitLabel('depth', units)}
        // Issue #6's figure glyphs: the two depths say which depth they are with a drawing as
        // well as a word, in the label's own muted ink (§0.6). Neither is ever a curve (§0.4).
        leading={<DepthGlyph depth="max" scheme={scheme} />}
      />
    ),
    avgDepthM: (
      <ControlledTextField
        control={control}
        carryOver={carryOver}
        name="avgDepthM"
        label={t('field.avgDepth')}
        info="avgDepth"
        scheme={scheme}
        keyboardType="decimal-pad"
        mono
        unit={unitLabel('depth', units)}
        leading={<DepthGlyph depth="avg" scheme={scheme} />}
      />
    ),
    durationMin: (
      <ControlledTextField
        control={control}
        carryOver={carryOver}
        name="durationMin"
        label={t('field.duration')}
        scheme={scheme}
        keyboardType="decimal-pad"
        mono
        // A literal, where every unit-bearing field beside it reads `unitLabel(...)`:
        // duration has no pair (§3 lists four, format/units.ts says why), and a dive is
        // 47 minutes long wherever it is dived.
        unit="min"
      />
    ),
    // A picker rather than a text field, for a quieter version of the defect the date carries
    // (§10, M1d): a typo in a typed `HH:MM` never blocked a save, it silently dropped the dive out
    // of §2.5's time-ordering and voided its surface interval. `optional`, because `timeIn` stays
    // `optionalText` — a diver who did not note an entry time saves without one.
    //
    // **It is the ENTRY time**, which the name has been asked about: `timeOut` is computed from
    // this plus duration (derived.ts) and gets no control at all, and §2.1's surface interval runs
    // from one dive's end to the next one's start. §0.6 marks both as computed rather than asking
    // for them.
    timeIn: (
      <ControlledDateTimeField control={control} name="timeIn" label={t('field.timeIn')} info="timeIn" mode="time" scheme={scheme} optional day={chosenDate} />
    ),
    // **Weather leads** *Conditions* (M1i): it is the first thing anyone notices about a dive day,
    // and it was the last row of that group.
    weather: (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="weather"
        label={t('field.weather')}
        options={WEATHER_VALUES}
        displayLabel={(option) => formatWeather(option) ?? option}
        scheme={scheme}
        layout="tiles"
        icon={drawnIcon('weather')}
      />
    ),
    waterTempC: (
      <ControlledTextField
        control={control}
        carryOver={carryOver}
        name="waterTempC"
        label={t('field.waterTemp')}
        scheme={scheme}
        keyboardType="decimal-pad"
        signed
        mono
        unit={unitLabel('temperature', units)}
      />
    ),
    airTempC: (
      <ControlledTextField control={control} carryOver={carryOver} name="airTempC" label={t('field.airTemp')} scheme={scheme} keyboardType="decimal-pad" signed mono unit={unitLabel('temperature', units)} />
    ),
    // Two visibility fields, deliberately (§10): nobody measures visibility, so the scale is the
    // primary and the distance is an optional refinement for divers who estimate one. They carry
    // two different labels because two rows both reading "Visibility" would be unreadable in a
    // column and identical to a screen reader — the same pair of labels `DiveDetailScreen`'s
    // `conditionsFields` uses, so one subject reads the same way on both screens.
    //
    // **`Visibility distance` was re-examined in M1h and kept**, which is worth recording because
    // it reads as clumsy and the clumsiness is the point. It is the only wording available that
    // survives being read ALONE: a row labelled `Distance` means what it means only because a
    // Visibility row happens to sit above it, which is the same "half a phrase" objection that
    // moved `partly` out of `WEATHER_VALUES` this milestone, and a screen reader reaches this row
    // without the one above it. Nothing shorter is honest, and the label lives on two screens, so
    // a change costs a matched edit for a word that would still say less. `Weights`/`Weighting` is
    // the same pair one group down and reads no better.
    visibility: (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="visibility"
        label={t('field.visibility')}
        info="visibility"
        options={VISIBILITY_VALUES}
        displayLabel={(option) => formatVisibility(option) ?? option}
        scheme={scheme}
      />
    ),
    visibilityM: (
      <ControlledTextField
        control={control}
        carryOver={carryOver}
        name="visibilityM"
        label={t('field.visibilityDistance')}
        scheme={scheme}
        keyboardType="decimal-pad"
        mono
        unit={unitLabel('depth', units)}
      />
    ),
    // The three 0–3 scales, as chips rather than as `0-3` text boxes (M1h, the owner: "No one will
    // write numbers there, we should provide chips to choose from"). The vocabulary is
    // `CONDITION_SCALE_VALUES` — one list for all three, since the levels are one fact — and the
    // words are display.ts's, since level 0 is *Flat* water but *no* current.
    //
    // **None of the three carries a mark, and neither does Visibility or Weather** (M1i, the
    // owner's call, §10). They did: counted arrows, counting bars, SF Symbols' own skies, and they
    // satisfied §0.6's no-legend test rather than waiving it. Two measured costs took them out
    // anyway — *Current* and *Surge* wrapped to a second line because of them, and one bar beside
    // *Visibility low* read as punctuation. §9's shelf carries what replaces them: a set drawn for
    // this app, with `Entry`'s shore and boat as the standard it has to beat. This is not a row
    // waiting to be finished one glyph at a time.
    waves: (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="waves"
        label={t('field.waves')}
        info="waves"
        options={CONDITION_SCALE_VALUES}
        displayLabel={(level) => formatWaves(level) ?? String(level)}
        scheme={scheme}
        layout="tiles"
        columns={4}
        icon={drawnIcon('waves')}
      />
    ),
    current: (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="current"
        label={t('field.current')}
        info="current"
        options={CONDITION_SCALE_VALUES}
        displayLabel={(level) => formatCurrent(level) ?? String(level)}
        scheme={scheme}
      />
    ),
    surge: (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="surge"
        label={t('field.surge')}
        info="surge"
        options={CONDITION_SCALE_VALUES}
        displayLabel={(level) => formatSurge(level) ?? String(level)}
        scheme={scheme}
      />
    ),
    entry: (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="entry"
        label={t('field.entry')}
        options={ENTRY_VALUES}
        displayLabel={(option) => formatEntry(option) ?? option}
        scheme={scheme}
        // A tile row since issue #6, with Ponor's own drawings in place of the SF Symbols
        // `EntryIcon` used to fetch. `drawnIcon` owns which values have one (*other* does
        // not), so this call site does not repeat that judgement.
        layout="tiles"
        icon={drawnIcon('entry')}
        caption={fromTheSite('entry')}
        // Each row in *Water & entry* keeps the open group open (#63's review).
        onPicked={(_previous, chosen) => {
          keepWaterOpen();
          holdRow('entry', chosen);
        }}
      />
    ),
    waterBody: (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="waterBody"
        label={t('field.waterBody')}
        options={WATER_BODY_VALUES}
        displayLabel={(option) => formatWaterBody(option) ?? option}
        scheme={scheme}
        layout="tiles"
        icon={drawnIcon('waterBody')}
        caption={fromTheSite('waterBody')}
        onPicked={(previous, chosen) => {
          keepWaterOpen();
          onWaterBodyPicked(previous, chosen);
        }}
      />
    ),
    // **Salinity after the water body, and not at all for the ocean** (#53, the owner's call): the
    // water body sets the salinity, so the answer sits under the question that decides it. The
    // ocean's is salt and nothing to ask — the value is still the form's, written by
    // `onWaterBodyPicked` or the seed, and a new dive is saved salt whatever it holds
    // (`oceanIsSalt`). Any other water body shows the row, with *from the water body* at its end
    // while the rule is what chose it.
    salinity: isOcean(waterBodyNow) ? null : (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="salinity"
        label={t('field.salinity')}
        options={SALINITY_VALUES}
        displayLabel={(option) => formatSalinity(option) ?? option}
        scheme={scheme}
        caption={carried.fromWaterBody.has('salinity') ? t('field.fromWaterBody') : fromTheSite('salinity')}
        onPicked={(_previous, chosen) => {
          keepWaterOpen();
          holdRow('salinity', chosen);
        }}
      />
    ),
    // The judgement beside the number, and §10's sharper example of why both: "6 kg" means
    // nothing on its own, and "6 kg, and I was over" is what a diver uses to dial in the next dive.
    // Fresh every dive, unlike the kilos beside it — a weighting that felt right in a 7 mm suit in
    // fresh water is the most misleading thing this form could prefill (carryOver.ts).
    weightsFeel: (
      <ControlledOptionField
        control={control}
        carryOver={carryOver}
        name="weightsFeel"
        label={t('field.weighting')}
        info="weighting"
        options={WEIGHTS_FEEL_VALUES}
        displayLabel={(option) => formatWeightsFeel(option) ?? option}
        scheme={scheme}
      />
    ),
    title: <ControlledTextField control={control} carryOver={carryOver} name="title" label={t('field.title')} scheme={scheme} />,
    notes: <ControlledTextField control={control} carryOver={carryOver} name="notes" label={t('field.notes')} scheme={scheme} multiline />,
    rating: <ControlledRatingField control={control} scheme={scheme} />,
  };

  /**
   * **The *Fill in* page** (#40, the spec's strip 3), while it has something to ask (`filling`):
   * *Fill in dive #N* and the muted line naming the dive (`fillDiveLine`); the cluster *Missing*,
   * holding the missing basics as the form's own rows — the site row, the rows a pick there changed
   * (`siteRows`, in `SITE_ROWS`' order, the *Cylinder* row among them), max depth, duration, and a
   * pressure row per back-gas cylinder lacking one (`pressurePositions`, with a side a split there
   * added); the cluster *You usually add*, the usual
   * extras in the form's own order, absent when there are none; and *Open the full form*. The
   * clusters are the detail's cluster labels (`fillClusterTitle`), each over its rows on the form's
   * hairline. The save is the footer's, the same `onValid` as an edit.
   *
   * **One block in the scroll**, so the board's spacing (`fillDiveLine`, `fillClusterHeader`,
   * `fillFullForm`) is the page's rather than `formScrollContent`'s gap between every child.
   */
  const fillPage =
    !filling || ask === null ? null : (
      <View>
        <View style={styles.formHeadingRow}>
          <Text style={styles.formHeading}>
            {t('unfinished.fillHeading', { number: (target === null ? undefined : numbers.get(target.id)) ?? '—' })}
          </Text>
        </View>
        {target !== null && <Text style={styles.fillDiveLine}>{fillDiveLine(target, units)}</Text>}
        {ask.basics.length > 0 && (
          <>
            <View style={styles.fillClusterHeader}>
              <Text style={styles.fillClusterTitle}>{t('unfinished.clusterMissing')}</Text>
            </View>
            {ask.basics.includes('site') && rows.siteName}
            {SITE_ROWS.filter((row) => siteRows.has(row)).map((row) => (
              <Fragment key={row}>
                {row === 'cylinder' ? (
                  <BackGasCylinderRow
                    control={control}
                    setValue={setValue}
                    getValues={getValues}
                    units={units}
                    scheme={scheme}
                    carryOver={carryOver}
                    country={country}
                    onBackGasInserted={noteBackGasInserted}
                  />
                ) : (
                  rows[row]
                )}
              </Fragment>
            ))}
            {ask.basics.includes('maxDepth') && rows.maxDepthM}
            {ask.basics.includes('duration') && rows.durationMin}
            <BackGasPressureRows control={control} units={units} scheme={scheme} positions={pressurePositions} />
          </>
        )}
        {ask.extras.length > 0 && (
          <>
            <View style={styles.fillClusterHeader}>
              <Text style={styles.fillClusterTitle}>{t('unfinished.clusterUsual')}</Text>
            </View>
            {ask.extras.map((extra) => (
              <Fragment key={extra}>{rows[extra]}</Fragment>
            ))}
          </>
        )}
        {/* A text row on the form's hairline, not a card: it opens the rest of the form in place
            rather than going anywhere, and its fold mark says so (#5). Announced as one sentence, title then note. */}
        <Pressable
          style={pressedStyle(styles, 'row', styles.fillFullForm)}
          onPress={openFullForm}
          accessibilityRole="button"
          accessibilityLabel={`${t('unfinished.fullForm')}, ${t('unfinished.fullFormNote')}`}
        >
          <View style={styles.fillFullFormText}>
            <Text style={styles.fillFullFormTitle}>{t('unfinished.fullForm')}</Text>
            <Text style={styles.fillFullFormNote}>{t('unfinished.fullFormNote')}</Text>
          </View>
          <RowMark kind="fold" scheme={scheme} />
        </Pressable>
      </View>
    );

  return (
    // `FormPage` owns the keyboard: where Save stands while it is up, the bar over the keys and the
    // scroll that keeps the focused field, its suggestion list included, in view (#154, §0.6). The walk
    // is `FORM_FIELD_ORDER`, through react-hook-form's own `setFocus`; the *Fill in* page walks its own
    // rows top to bottom (`fillOrder`).
    <FormPage
      scheme={scheme}
      top={<CancelControl styles={styles} onPress={leave} />}
      walk={{ order: filling ? fillOrder : fieldOrder, focus: (name) => setFocus(name as FieldPath<DiveFormInput>) }}
      scrollStyle={styles.formScroll}
      contentStyle={styles.formScrollContent}
      notice={
        // Task 6: a failed `createDive` says so, plainly, rather than pretending the save worked
        // (§1's "never block a save" cutting the other way — see `saveErrorMessage` above). Beside
        // the button that failed, wherever the keyboard has it.
        saveError !== null && (
          <View style={styles.pageColumn}>
            <View style={styles.formSaveError}>
              <Text style={styles.formSaveErrorText}>{saveError}</Text>
            </View>
          </View>
        )
      }
      footer={
        // `disabled`/`accessibilityState` from `saving`, never from form validity (§1; see this
        // screen's own docblock above).
        <ActionButton
          kind="primary"
          label={t('form.saveDive')}
          // `handleSubmit(onValid)` is built inside the press handler rather than during
          // render: `onValid` reads `savingRef.current`, and handing a ref-reading function
          // to another function during render is exactly what `react-hooks/refs` rejects —
          // rightly, since a ref read at render time is a value React makes no promises
          // about. Built on the press, it is read in an event handler, which is the only
          // place a ref's `current` means anything.
          onPress={() => handleSubmit(onValid)()}
          // Written to the phone: nothing to wait for, so no ring (#153).
          running={false}
          disabled={saving}
        />
      }
    >
        {/* The *Fill in* page while it has something to ask (`fillPage`); otherwise, and once
            *Open the full form* is pressed, the full form over the same form state. */}
        {fillPage ?? (
        <>
        {/* The header row: what this form is — `headingFor`'s alone, from the mode. */}
        <View style={styles.formHeadingRow}>
          <Text style={styles.formHeading}>{heading}</Text>
        </View>

        {/* §0.6's carried caption — see `carriedFromLabel` for why it exists, why it is not a
            control, and what the two forms of its sentence are for.

            **Drawn only while a mark is actually on screen, and gated on nothing else.**
            `paths` empties as the diver types over or clears each carried field, so the legend
            leaves with the last mark it describes rather than standing over a form with nothing
            to explain — and it never appears at all in edit mode, on a first-ever dive, or
            before `useDives()` has resolved, because in each of those `paths` is empty for a
            reason of its own. Edit mode's is `seedStateFor`'s (that branch marks nothing, ever),
            which is why there is no `mode` check here: this line had one, deleting it changed no
            test, and reading the mechanism says why — it was a second statement of a rule
            `seedStateFor` already owns, unreachable and therefore undefendable. §4.1 and §10
            agree about what to do with that.

            It is `hasVisibleCarryOver` rather than `paths.size > 0`, and that is not a
            refinement: `gear` is non-nullable and an empty list counts as carried, so every
            previous dive that has ever existed puts a path in that set and the plain size
            check would make this line permanent. See `CARRIED_WITHOUT_A_MARK`, `carriedGearMarks`
            for the gear tiles, and `MARKED_WITH_TRAINING` for #63's set, which is never null either. */}
        {hasVisibleCarryOver(carried.paths, { features: featuresNow, markedGear }) && (
          <View style={styles.formCarriedNote}>
            {/* 12 rather than a field row's 16: the mark keeps the same relationship to the
                line it sits on that it has beside a 15 px label — a shade larger than the
                text, never large enough to become the loudest thing on the row. */}
            <CarriedMark scheme={scheme} size={12} />
            <Text style={styles.formCarriedNoteText}>
              {carriedFromLabel(carried.sourceId === null ? undefined : numbers.get(carried.sourceId))}
            </Text>
          </View>
        )}

        {/* Core strip (§2.2) — date, site and centre, always visible.

            **What identifies a dive rather than what measures it** (M1i, the owner's call after
            using the form). The strip held five fields, then eight, and the eight were a real
            answer to a real complaint — *time in* and both pressures were behind a collapse, so
            surface interval had its only input hidden — that fixed it by flattening structure
            which was doing work. The measurements went back to their groups, and the groups that
            hold them start open (`FormGroupSpec.startsOpen`), so nothing is hidden and a diver
            who never fills one can collapse it once.

            Each field lives in exactly ONE of the strip and the groups, here as everywhere: a
            field rendered twice would give one value two `Controller`s and two carried marks,
            and the one the diver did not scroll to would look empty. */}
        <View style={styles.formCoreStrip}>
          {/* A picker, not a text field (§10, M1d): `date` carried this form's only
              blocking rule, so a mistyped one was the single thing that could refuse a save
              — and a control that cannot produce `31.8.2026` removes that case rather than
              adjudicating it. Required (§2.2), so no `optional`, and therefore no `×`. */}
          <ControlledDateTimeField control={control} name="date" label={t('field.date')} mode="date" scheme={scheme} />
          {/* Chosen on a page of their own rather than typed (issue #19): each row opens *Choose
              a site* / *Choose a centre*, and the pick comes back through `setPairedId`, the one
              path that sets §6's pair and §2.1's site defaults. */}
          {rows.siteName}
          <ControlledPlaceField
            control={control}
            name="centerName"
            label={t('field.centre')}
            scheme={scheme}
            carryOver={carryOver}
            onPairedId={setPairedId}
            diveContext={diveContext}
            signedIn={signedIn}
            pickerOpenRef={pickerOpenRef}
            coming={comingTo('center')}
          />
        </View>

        {/* #63's *On this dive*: what this one dive included, under the strip and out of it — the
            strip says which dive this is, the set what it was — and never behind a group, since
            it is asked of every dive. DiveFormOnThisDive.tsx; the Night rule and the carried mark
            are worked out above. */}
        <OnThisDiveSection
          control={control}
          scheme={scheme}
          siteTypes={siteHere?.siteTypes ?? null}
          hasSite={heldSiteId !== null}
          seeded={asTokens(carried.values.features)}
          nightCaption={nightCaption}
          carriedTraining={carried.paths.has('features') && trainingHeld}
          onFeaturesTouched={onFeaturesTouched}
          carryOver={carryOver}
          history={history}
        />

        {/* §2.2's four measurements, in the order it names them — the two depths together, then
            how long and when. Open by default (`FORM_GROUPS.times.startsOpen`), so the diver who
            fills them on every dive fills them without a gesture, and collapsible for the diver
            who does not. */}
        <FormGroup {...groupProps('times')}>
          {rows.maxDepthM}
          {rows.avgDepthM}
          {rows.durationMin}
          {rows.timeIn}
        </FormGroup>

        {/* *Gas & cylinders* (#44): the gas, one row for the back gas's cylinder, and its
            pressures — DiveFormGas.tsx. The cylinders are a field array there, so a sidemount
            pair is two of them, each with its own pressure row. */}
        <FormGroup {...groupProps('gas')}>
          <GasGroupBody
            control={control}
            setValue={setValue}
            getValues={getValues}
            units={units}
            scheme={scheme}
            carryOver={carryOver}
            mode={mode}
            country={country}
            startsOpen={cylinderStartsOpen}
            dives={dives}
          />
        </FormGroup>

        {/* What the day was like, and nothing else (M1i, the owner's call — §2.2). *Entry*,
            *salinity* and *water body* sat in here and are not conditions; they are below, in
            a group of their own. */}
        <FormGroup {...groupProps('conditions')}>
          {rows.weather}
          {rows.waterTempC}
          {rows.airTempC}
          {rows.visibility}
          {rows.visibilityM}
          {rows.waves}
          {rows.current}
          {rows.surge}
        </FormGroup>

        {/* §2.2's *Water & entry* (M1i, the owner's call): where you are, which *Conditions*
            was answering by accident. All three are properties of the PLACE — §2.1 prefills
            them from the site's own defaults and carries them from the previous dive — so
            they are touched about once a trip and sit below the group a diver actually fills
            on every dive.

            **No GPS row since #39**: the M2l row that took the dive's own pin is gone, because a
            dive's place is its site and the site carries the position (the owner's call of
            2026-11-16). */}
        <FormGroup {...groupProps('water')}>
          {rows.entry}
          {rows.waterBody}
          {rows.salinity}
        </FormGroup>

        {/* A several-way site asks its entry here, under the CLOSED group and only while it is
            closed, so `entry` never has two `Controller`s mounted (see the core strip's note). */}
        {fold !== null && waysIn !== null && !groupProps('water').expanded && (
          <View style={styles.formGroupBody}>
            <ControlledOptionField
              control={control}
              carryOver={carryOver}
              name="entry"
              label={t('field.entry')}
              options={waysIn}
              displayLabel={(option) => formatEntry(option) ?? option}
              scheme={scheme}
              layout="tiles"
              icon={drawnIcon('entry')}
              caption={t('field.siteWaysIn')}
              onPicked={(_previous, chosen) => holdRow('entry', chosen)}
            />
          </View>
        )}

        <FormGroup {...groupProps('equipment')}>
          <ControlledOptionField
            control={control}
            carryOver={carryOver}
            name="suit"
            label={t('field.suit')}
            options={SUIT_VALUES}
            displayLabel={(option) => formatSuit(option) ?? option}
            scheme={scheme}
            layout="tiles"
            icon={drawnIcon('suit')}
          />
          {/* Thickness is a NUMBER, not a token (§10): a list offering 3 mm and 7 mm makes a
              5 mm suit unsayable, and a diver forced to pick the nearest wrong value is the
              failure §1 exists to prevent. Millimetres in both unit systems, so the unit is a
              literal here exactly as `min` is on Duration — format/units.ts's top docblock is
              where the four no-pair quantities are declared together. */}
          <ControlledTextField
            control={control}
            name="suitThicknessMm"
            label={t('field.suitThickness')}
            scheme={scheme}
            keyboardType="decimal-pad"
            carryOver={carryOver}
            mono
            unit="mm"
          />
          {/* #58's *My gear*: the diver's own items as tiles, the last dive's carried and marked.
              DiveFormGear.tsx; the marks and what *Add item* does are worked out above. */}
          <GearSection
            control={control}
            scheme={scheme}
            items={gearItems}
            resolved={gearResolved}
            error={gearError}
            markedIds={markedGear}
            onGearTouched={onGearTouched}
            onAddItem={addGearItem}
          />
          <ControlledTextField
            control={control}
            name="weightsKg"
            label={t('field.weights')}
            scheme={scheme}
            keyboardType="decimal-pad"
            carryOver={carryOver}
            mono
            unit={unitLabel('weight', units)}
          />
          {rows.weightsFeel}
        </FormGroup>

        <FormGroup {...groupProps('people')}>
          {/* §2.3's other two: "Buddies and guides autocomplete from your own past entries
              only — they stay private text, not user accounts." So they keep the inline list
              under the row, from their own column of the diver's history (`history`), and
              nothing on them pairs with a catalogue row. */}
          <ControlledTextField
            control={control}
            name="buddy"
            label={t('field.buddy')}
            scheme={scheme}
            carryOver={carryOver}
            history={history}
            autoCapitalize="words"
            autoCorrect={false}
            spellCheck={false}
          />
          {/* On a training dive the guide is drawn beside the course as *Instructor* (#63), and so
              not here: one value, one row on screen. */}
          {!trainingHeld && (
            <ControlledTextField
              control={control}
              name="guide"
              label={t('field.guide')}
              scheme={scheme}
              carryOver={carryOver}
              history={history}
              autoCapitalize="words"
              autoCorrect={false}
              spellCheck={false}
            />
          )}
        </FormGroup>

        <FormGroup {...groupProps('notes')}>
          {rows.title}
          {rows.notes}
          {rows.rating}
        </FormGroup>
        </>
        )}
    </FormPage>
  );
}

/**
 * The way out (M1d task 7, amendment D — found by using the app: this screen had none at all).
 * iOS's edge-swipe and Android's system back both worked, but nothing on screen said so, while
 * DiveDetailScreen next door has offered a visible way out since M1c. Same treatment as that
 * control — mono, muted, small, at §0.5's 48 dp floor, pinned above the scroll rather than
 * scrolling with it (`backControl` in theme/styles.ts is the one definition all three screens
 * share) — because it is the same kind of thing: a way out, not an action, and nothing here may
 * read like the primary button. It writes NOTHING: the screen's way out (`leave`) and no save, in any
 * mode.
 *
 * **A component rather than JSX inline in the render, because this screen now has two frames
 * that must both offer it** (M1f): the form itself, and the frame edit mode draws while the
 * dives read has not answered. §0.6's "a form with no visible way out was shipped once and only
 * found by using the app" binds hardest on the second of those — a screen showing nothing else
 * at all — and a second copy of this control is exactly how one of the two frames ends up
 * quietly losing it.
 */
function CancelControl({ styles, onPress }: { styles: Styles; onPress: () => void }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.formBack)}
      onPress={onPress}
      accessibilityRole="button"
      // Says what leaving does, which is the half a diver cannot see from the chevron:
      // deliberately not containing the word "Save", so this can never be mistaken — by a
      // screen reader or by a test query — for the save control at the bottom of the form.
      accessibilityLabel={t('back.cancelLabel')}
    >
      <Text style={styles.formBackLabel}>{t('back.cancel')}</Text>
    </Pressable>
  );
}
