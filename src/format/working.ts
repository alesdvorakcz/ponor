import { gasKind, usesAssumedSize } from '../domain/cylinders';
import { calendarDateToUtcMs, timeOfDayToMinutes } from '../domain/datetime';
import { gasUsedLitres, gasUsedParts, mod, nitrogenPct, rmv, surfaceIntervalMin, timeOut } from '../domain/derived';
import { type Dive, type Tank } from '../domain/types';
import { t } from '../i18n';
import {
  formatDepth,
  formatDiveDate,
  formatDuration,
  formatGasMix,
  formatGasUsed,
  formatPercent,
  formatPressureRange,
  formatRig,
  formatRmv,
  formatSurfaceInterval,
  formatTankRole,
} from './display';
import { displayFigure, figureText, type UnitSystem } from './units';

/**
 * Issue #46: **a computed figure on the dive detail, worked out with that dive's own numbers.**
 * One `Working` per row the detail marks with `=` (or `≈`): the inputs, one line each — the figure
 * the sum uses and a note on where it came from — then the sum, then any note.
 *
 * Every figure comes from `derived.ts`'s own functions and the detail's own formatters, so the
 * sheet cannot tell a diver a different number from the row they pressed: `value` is the row's
 * string exactly, and `result` ends with it. Each function is `null` exactly where the detail
 * draws no row.
 *
 * **The sum is metric** (bar, litres, metres) because Ponor's arithmetic is; an imperial diver
 * reads the same sum with its result converted at the end (`… = 14.8 l/min ≈ 0.52 cu ft/min`),
 * since converting each line would print a sum that does not add up.
 */
export interface WorkingLine {
  readonly figure: string;
  readonly note: string;
}

export interface Working {
  /** The detail row's own value. */
  readonly value: string;
  readonly mark: '=' | '≈';
  readonly lines: readonly WorkingLine[];
  readonly result: string;
  readonly notes: readonly string[];
}

/** The oxygen limit `mod` works to (derived.ts' `DEFAULT_PPO2_MAX`). */
const PPO2_LIMIT = 1.4;

function withTail(metric: string, value: string, units: UnitSystem): string {
  return units === 'metric' ? metric : `${metric} ≈ ${value}`;
}

// **Every figure at the precision the app shows it** (final review): a dive typed in psi and feet,
// or imported with decimal pressures, is stored as unrounded SI, and a sum printed from the raw
// floats read `172.36899999999997 bar`. Pressure and depth take their metric display specs; a
// cylinder's size keeps one decimal (an AL80 is 11.1 l); minutes are whole. A mix's percentages
// keep up to two places and its fraction up to four, trailing zeros dropped (review of #108): they
// are operands, and an operand printed shorter than it is makes the next figure disagree with it
// (`1.4 ÷ 0.33` printed against 4.31 bar, for EAN32.5).
const bar = (value: number) => `${displayFigure('pressure', value, 'metric').value} bar`;
const upTo = (value: number, places: number) => figureText(Math.round(value * 10 ** places) / 10 ** places);
const oneDecimal = (value: number) => upTo(value, 1);
const percent = (value: number) => upTo(value, 2);
const litres = (value: number) => `${oneDecimal(value)} l`;
const wholeLitres = (value: number) => figureText(Math.round(value));
const depthFigure = (metres: number) => displayFigure('depth', metres, 'metric').value;
const wholeMinutes = (minutes: number) => figureText(Math.round(minutes));

export function timeOutWorking(dive: Pick<Dive, 'timeIn' | 'durationMin'>): Working | null {
  const value = timeOut(dive.timeIn, dive.durationMin);
  const duration = formatDuration(dive.durationMin);
  if (value === null || dive.timeIn === null || duration === null) return null;
  return {
    value,
    mark: '=',
    lines: [
      { figure: dive.timeIn, note: t('info.working.timeIn') },
      { figure: duration, note: t('info.working.duration') },
    ],
    result: `${dive.timeIn} + ${duration} = ${value}`,
    notes: [],
  };
}

const MINUTES_PER_DAY = 1440;
const MS_PER_DAY = 86_400_000;

/** The calendar day a dive that went in on `date` at `timeIn` surfaced, after `minutes`. */
function surfacingDay(date: string, timeIn: string, minutes: number): string | null {
  const start = timeOfDayToMinutes(timeIn);
  const day = calendarDateToUtcMs(date);
  if (start === null || day === null) return null;
  const rolled = Math.floor((start + Math.round(minutes)) / MINUTES_PER_DAY);
  return new Date(day + rolled * MS_PER_DAY).toISOString().slice(0, 10);
}

export function surfaceIntervalWorking(
  previous: Pick<Dive, 'date' | 'timeIn' | 'durationMin'>,
  previousNumber: number | null,
  dive: Pick<Dive, 'date' | 'timeIn'>,
): Working | null {
  const value = formatSurfaceInterval(surfaceIntervalMin(previous, dive));
  const surfaced = timeOut(previous.timeIn, previous.durationMin);
  const duration = formatDuration(previous.durationMin);
  if (value === null || surfaced === null || duration === null || previous.timeIn === null || dive.timeIn === null) {
    return null;
  }
  // **The day it surfaced, not the day it went in** (review of #108): a night dive at 23:30 for
  // 50 minutes came up at 00:20 the next day, which is the day this line names and compares.
  const surfacedOn = surfacingDay(previous.date, previous.timeIn, previous.durationMin ?? 0);
  const sameDay = surfacedOn !== null && surfacedOn === dive.date;
  const values = {
    number: previousNumber ?? '',
    timeIn: previous.timeIn,
    duration,
    date: formatDiveDate(surfacedOn ?? previous.date),
  };
  const note =
    previousNumber === null
      ? t(sameDay ? 'info.working.surfacedPrevious' : 'info.working.surfacedPreviousOn', values)
      : t(sameDay ? 'info.working.surfaced' : 'info.working.surfacedOn', values);
  return {
    value,
    mark: '=',
    lines: [
      { figure: surfaced, note },
      { figure: dive.timeIn, note: t('info.working.wentIn') },
    ],
    // Across midnight a subtraction of two clock times reads wrong, so the span is written as one.
    result: sameDay ? `${dive.timeIn} − ${surfaced} = ${value}` : `${surfaced} → ${dive.timeIn} = ${value}`,
    notes: [t('info.computed.surfaceInterval.note')],
  };
}

/** `140 bar × 12 l`, or `× 2` more for a twinset. */
function product(usedBar: number, sizeL: number, count: number): string {
  return `${bar(usedBar)} × ${litres(sizeL)}${count > 1 ? ` × ${count}` : ''}`;
}

/** The sentence an assumed size adds, naming the size as the detail's cylinder row does. */
function assumedNote(tanks: readonly Tank[], units: UnitSystem, source: string | null): string | null {
  const assumed = tanks.find((tank) => tank.sizeBasis === 'assumed' && tank.sizeL !== null);
  if (assumed === undefined || !usesAssumedSize(tanks)) return null;
  return t('info.assumed', { size: formatRig([assumed], units) ?? litres(assumed.sizeL ?? 0), source: source ?? t('form.usualSize') });
}

export function gasUsedWorking(tanks: Tank[], units: UnitSystem, assumedSource: string | null): Working | null {
  const parts = gasUsedParts(tanks);
  const total = gasUsedLitres(tanks);
  const value = formatGasUsed(total, units);
  if (parts === null || total === null || value === null) return null;
  const assumed = usesAssumedSize(tanks);
  const mark = assumed ? '≈' : '=';
  const approx = (figure: string, index: number) =>
    assumed && tanks[index]?.sizeBasis === 'assumed' ? `≈ ${figure}` : figure;
  const metricTotal = formatGasUsed(total, 'metric') ?? '';
  const notes: string[] = [];

  let lines: WorkingLine[];
  let sum: string;
  const [only] = parts;
  if (parts.length === 1 && only !== undefined) {
    const tank = tanks[only.index] as Tank;
    lines = [
      { figure: bar(only.usedBar), note: formatPressureRange(tank.startBar, tank.endBar, units) ?? '' },
      { figure: approx(litres(only.sizeL), only.index), note: t('info.working.size') },
    ];
    sum = product(only.usedBar, only.sizeL, only.count);
  } else {
    lines = parts.map((part) => ({
      figure: approx(formatGasUsed(part.litres, 'metric') ?? '', part.index),
      note: `${formatTankRole(tanks[part.index]?.role ?? null, part.index)} · ${product(part.usedBar, part.sizeL, part.count)}`,
    }));
    sum = parts.map((part) => wholeLitres(part.litres)).join(' + ');
  }
  if (parts.some((part) => part.count > 1)) notes.push(t('info.computed.gasUsed.twinset'));
  const note = assumedNote(tanks, units, assumedSource);
  if (note !== null) notes.push(note);

  return { value, mark, lines, result: withTail(`${sum} ${mark} ${metricTotal}`, value, units), notes };
}

export function rmvWorking(
  dive: Pick<Dive, 'tanks' | 'avgDepthM' | 'durationMin'>,
  units: UnitSystem,
  assumedSource: string | null,
): Working | null {
  const perMinute = rmv(dive);
  const value = formatRmv(perMinute, units);
  const parts = gasUsedParts(dive.tanks);
  const total = gasUsedLitres(dive.tanks);
  if (value === null || perMinute === null || parts === null || total === null) return null;
  if (dive.avgDepthM === null || dive.durationMin === null) return null;
  const assumed = usesAssumedSize(dive.tanks);
  const mark = assumed ? '≈' : '=';

  const ambient = figureText(dive.avgDepthM / 10 + 1, 2);
  const avg = depthFigure(dive.avgDepthM);
  const minutes = wholeMinutes(dive.durationMin);
  const [only] = parts;
  const gasNote =
    parts.length === 1 && only !== undefined
      ? t('info.working.gasUsedOne', { working: product(only.usedBar, only.sizeL, only.count) })
      : parts.length === dive.tanks.length
        ? t('info.working.gasUsedAll')
        : t('info.working.gasUsedSome', { counted: parts.length, all: dive.tanks.length });
  const gasFigure = formatGasUsed(total, 'metric') ?? '';
  const notes = [t('info.computed.rmv.ambientNote', { pressure: `${ambient} bar` })];
  const note = assumedNote(dive.tanks, units, assumedSource);
  if (note !== null) notes.push(note);

  return {
    value,
    mark,
    lines: [
      { figure: assumed ? `≈ ${gasFigure}` : gasFigure, note: gasNote },
      { figure: `${ambient} bar`, note: t('info.working.ambient', { depth: formatDepth(dive.avgDepthM, 'metric') ?? '', avg }) },
      { figure: formatDuration(dive.durationMin) ?? '', note: t('info.working.duration') },
    ],
    result: withTail(
      `${wholeLitres(total)} ÷ ${ambient} ÷ ${minutes} ${mark} ${formatRmv(perMinute, 'metric') ?? ''}`,
      value,
      units,
    ),
    notes,
  };
}

export function modWorking(tank: Pick<Tank, 'o2Pct' | 'hePct'>, units: UnitSystem): Working | null {
  const depth = mod(tank.o2Pct);
  const value = formatDepth(depth, units);
  const mix = formatGasMix(tank.o2Pct, tank.hePct);
  if (value === null || depth === null || tank.o2Pct === null || mix === null) return null;
  const fraction = tank.o2Pct / 100;
  const ambient = figureText(PPO2_LIMIT / fraction, 2);
  const limit = figureText(PPO2_LIMIT);
  return {
    value,
    mark: '=',
    lines: [
      { figure: `${percent(tank.o2Pct)} %`, note: t('info.working.oxygenIn', { mix }) },
      {
        figure: `${ambient} bar`,
        note: t('info.working.reaches', { limit, fraction: upTo(fraction, 4) }),
      },
    ],
    result: withTail(`(${ambient} − 1) × 10 = ${formatDepth(depth, 'metric') ?? ''}`, value, units),
    notes: [],
  };
}

export function n2Working(tank: Pick<Tank, 'o2Pct' | 'hePct'>): Working | null {
  if (gasKind(tank.o2Pct, tank.hePct) === 'air') return null;
  const value = formatPercent(nitrogenPct(tank.o2Pct, tank.hePct));
  if (value === null || tank.o2Pct === null) return null;
  const helium = tank.hePct ?? 0;
  return {
    value,
    mark: '=',
    lines: [
      { figure: `${percent(tank.o2Pct)} %`, note: t('info.working.oxygen') },
      { figure: `${percent(helium)} %`, note: t('info.working.helium') },
    ],
    result: `100 − ${percent(tank.o2Pct)} − ${percent(helium)} = ${value}`,
    notes: [],
  };
}
