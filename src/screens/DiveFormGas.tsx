import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  useFieldArray,
  useWatch,
  type FieldPath,
  type UseFieldArrayInsert,
  type UseFieldArrayRemove,
  type UseFormGetValues,
  type UseFormSetValue,
} from 'react-hook-form';

import { CarriedValue } from '../components/CarriedMark';
import { FieldLabel } from '../components/FieldLabel';
import { fieldInfoTitle, useInfoSheet } from '../components/InfoSheet';
import { OptionChips } from '../components/OptionChips';
import { OutlinePill, PillRow } from '../components/OutlinePill';
import { RowMark } from '../components/RowMark';
import {
  BACK_GAS_SIZES,
  STAGE_SIZES,
  isAssumptionEligible,
  isBackGas,
  namedCylinder,
  withAssumption,
  type GasKind,
  type NamedCylinderKey,
} from '../domain/cylinders';
import {
  toFormNumber,
  toInputString,
  toStoredTanks,
  type DiveFormInput,
} from '../domain/diveFormSchema';
import { type Configuration, type Dive, type Tank } from '../domain/types';
import {
  countryName,
  formatCylinderName,
  formatGasMix,
  formatRig,
  formatTankRole,
} from '../format/display';
import { displayValueFor, type UnitSystem } from '../format/units';
import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import type { CarryOverControls, FormControl } from './DiveFormScreen';
import {
  GasMixField,
  OtherSizeRows,
  PressurePairRow,
  RigTiles,
  SizeChips,
  hasSize,
  isOtherSize,
  nameOf,
  type FormTank,
  type SizeChoice,
} from './DiveFormGasFields';
import { RecentSetupChips } from './DiveFormSetups';

/*
 * **The dive form's *Gas & cylinders* group** (#44): the gas as chips, one cylinder row that
 * summarises the back gas and opens onto its rig and size, and one pressure row per back-gas
 * cylinder. When nobody has said what size the back gas is, the screen assumes the usual rental
 * cylinder of the site's country (`assumptionWrites`, run by the screen) and this group marks it
 * `≈` — so a diver who types only two pressures still gets gas used and RMV, and never mistakes
 * the assumption for a fact.
 *
 * Everything here reads and writes the form's own values, which are in the diver's units: a
 * pressure an imperial diver types is psi until the save converts it (`toStoredTanks`).
 */

/** The four keys that say what size a cylinder is: written together, dropped together. */
const SPEC_KEYS = ['sizeL', 'material', 'workingBar', 'sizeBasis'] as const;
type SpecKey = (typeof SPEC_KEYS)[number];
type Spec = Pick<FormTank, SpecKey>;

/** A cylinder with nothing in it, for the domain helpers that build on one. */
const NO_TANK: Tank = {
  role: null, material: null, configuration: null, sizeL: null, workingBar: null,
  o2Pct: null, hePct: null, startBar: null, endBar: null, sizeBasis: null,
};

/** A form cylinder as the domain types it, its role read as none where the form has none. */
function asTank(tank: FormTank): Tank {
  const read = tank as unknown as Tank;
  return {
    ...read,
    role: read.role ?? null,
    sizeL: read.sizeL ?? null,
    material: read.material ?? null,
    workingBar: read.workingBar ?? null,
    sizeBasis: read.sizeBasis ?? null,
  };
}

/**
 * What a cylinder row with no size reads (#5): *Not specified* only when the diver chose it for every
 * cylinder it sums up (`sizeBasis: 'not_specified'`, #44), as the detail tells the two apart;
 * otherwise nothing was said, and the row reads the form's one empty word, *Not set*.
 */
export function emptyRigWord(stored: readonly Tank[]): string {
  return saidNotSpecified(stored) ? t('field.notSpecified') : t('form.notSet');
}

/** The diver chose *Not specified* for every one of these cylinders: an answer, which can be carried
 * from the last dive, where *Not set* is no answer and never is. */
function saidNotSpecified(stored: readonly Tank[]): boolean {
  return stored.length > 0 && stored.every((tank) => tank.sizeBasis === 'not_specified');
}

/** The back-gas cylinders' indices, in order: the one back cylinder, or a sidemount pair. */
export function backIndices(tanks: readonly (FormTank | undefined)[]): number[] {
  return tanks.flatMap((tank, index) =>
    tank !== undefined && isBackGas(asTank(tank), index) ? [index] : [],
  );
}

/** A named cylinder's spec as the form holds it — its working pressure in the diver's unit. */
function formSpec(key: NamedCylinderKey, units: UnitSystem): Spec {
  const spec = namedCylinder(key);
  const workingBar = displayValueFor('pressure', spec.workingBar, units);
  return { sizeL: spec.sizeL, material: spec.material, workingBar, sizeBasis: null };
}

/**
 * What *Other*'s rows write as the answer's basis: a size left (or made) empty stays *Not
 * specified*, so the live assumption cannot fill the box the diver just emptied, and a size that
 * is there is the diver's own figure, no basis at all.
 */
function otherBasis(sizeL: unknown): 'not_specified' | null {
  return toFormNumber(sizeL) === null ? 'not_specified' : null;
}

/**
 * **What the live assumption writes** (#44), for the screen's effect to apply: every cylinder the
 * form may assume into (`isAssumptionEligible`) gets the usual rental cylinder of `country`, as
 * the form holds it, marked `assumed`. Only the keys that differ are listed, so applying the
 * answer once more writes nothing and the effect settles.
 */
export function assumptionWrites(
  tanks: readonly (FormTank | undefined)[],
  country: string | null,
  units: UnitSystem,
  mode: 'create' | 'edit',
): { path: FieldPath<DiveFormInput>; value: unknown }[] {
  const assumed = withAssumption(NO_TANK, country);
  const spec: Spec = {
    sizeL: assumed.sizeL,
    material: assumed.material,
    workingBar: displayValueFor('pressure', assumed.workingBar, units),
    sizeBasis: assumed.sizeBasis,
  };
  return tanks.flatMap((tank, index) => {
    if (tank === undefined || !isAssumptionEligible(asTank(tank), index, mode)) return [];
    return SPEC_KEYS.filter((key) => !Object.is(tank[key] ?? null, spec[key])).map((key) => ({
      path: `tanks.${index}.${key}` as FieldPath<DiveFormInput>,
      value: spec[key],
    }));
  });
}

/**
 * Whether the cylinder row starts open, read off the form's seed: only when the back gas has no
 * size and is not, and will not be, assumed — a summary can only stand in for something.
 */
export function cylinderRowStartsOpen(
  tanks: readonly (FormTank | undefined)[],
  mode: 'create' | 'edit',
): boolean {
  return backIndices(tanks).every((index) => {
    const tank = tanks[index] as FormTank;
    const assumable = tank.sizeBasis === 'assumed' || isAssumptionEligible(asTank(tank), index, mode);
    return !hasSize(tank) && !assumable;
  });
}

/** The text fields one cylinder can show, top to bottom: what the return key walks. */
const TANK_TEXT_FIELDS = ['o2Pct', 'hePct', 'sizeL', 'workingBar', 'startBar', 'endBar'] as const;

/** The form's cylinder text fields in screen order, for `count` cylinders (FocusChain.tsx). */
export function tankFieldOrder(count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    TANK_TEXT_FIELDS.map((field) => `tanks.${index}.${field}`),
  ).flat();
}

export interface GasGroupBodyProps {
  control: FormControl;
  setValue: UseFormSetValue<DiveFormInput>;
  getValues: UseFormGetValues<DiveFormInput>;
  units: UnitSystem;
  scheme: ColorScheme;
  carryOver: CarryOverControls;
  mode: 'create' | 'edit';
  /** The paired site's country, for the assumption's caption; null with no site or none known. */
  country: string | null;
  /** Whether the cylinder row starts open (`cylinderRowStartsOpen`, read off the seed). */
  startsOpen: boolean;
  /** The diver's dives, which the recent setups are learned from. */
  dives: readonly Dive[];
}

/**
 * The group's body. It owns the `tanks` field array: the ids key each cylinder's controls, so a
 * reseed or a replaced list starts them afresh, and the structural gestures (a sidemount split
 * or merge) go through `insert` and `remove`.
 */
export function GasGroupBody(props: GasGroupBodyProps) {
  const { fields, insert, remove, append } = useFieldArray({ control: props.control, name: 'tanks' });
  const tanks = (useWatch({ control: props.control, name: 'tanks' }) ?? []) as FormTank[];
  // The diver's own open/close outranks the seed's default for the life of the form, and lives
  // here so a reseed that starts the cylinder's controls afresh does not forget it.
  const [toggled, setToggled] = useState<boolean | null>(null);
  // The cylinder just added, whose start pressure takes focus as it appears.
  const [added, setAdded] = useState<number | null>(null);
  const back = backIndices(tanks);
  const lead = back[0];
  // Unreachable: every seed, and every setup tap, puts a back gas first when the cylinders hold
  // none (R13). Kept as a guard so a list that somehow lacks one draws nothing rather than throws.
  if (lead === undefined) return null;
  const extras = tanks.flatMap((_tank, index) => (back.includes(index) ? [] : [index]));
  return (
    <>
      <RecentSetupChips
        dives={props.dives}
        tanks={tanks}
        setValue={props.setValue}
        getValues={props.getValues}
        units={props.units}
        scheme={props.scheme}
        carryOver={props.carryOver}
        mode={props.mode}
      />
      <BackGas
        key={fields[lead]?.id ?? lead}
        {...props}
        tanks={tanks}
        back={back}
        ids={back.map((index) => fields[index]?.id ?? String(index))}
        expanded={toggled ?? props.startsOpen}
        onToggle={setToggled}
        insert={insert}
        remove={remove}
      />
      {extras.map((index) => (
        <ExtraCylinderBlock
          key={fields[index]?.id ?? index}
          control={props.control}
          setValue={props.setValue}
          units={props.units}
          scheme={props.scheme}
          carryOver={props.carryOver}
          index={index}
          tank={tanks[index] as FormTank}
          focusStart={added === index}
          onSettled={() => setAdded(null)}
          onRemove={() => remove(index)}
        />
      ))}
      <AddCylinderControl
        scheme={props.scheme}
        onAdd={() => {
          setAdded(tanks.length);
          append({ ...NEW_EXTRA }, { shouldFocus: false });
        }}
      />
    </>
  );
}

/** A cylinder the diver adds: a deco cylinder with nothing said. Never assumed; a cylinder the
 * last dive carried arrives through the seed instead, with the carried mark on what it says. */
const NEW_EXTRA: FormTank = {
  role: 'deco',
  material: null,
  configuration: null,
  sizeL: null,
  workingBar: null,
  o2Pct: null,
  hePct: null,
  startBar: null,
  endBar: null,
  sizeBasis: null,
};

/** *+ Add cylinder*: the outlined pill at the foot of the group. */
function AddCylinderControl({ scheme, onAdd }: { scheme: ColorScheme; onAdd: () => void }) {
  const styles = useStyles(scheme);
  return (
    <Pressable
      style={styles.formAddCylinder}
      onPress={onAdd}
      accessibilityRole="button"
      accessibilityLabel={t('form.addCylinder')}
    >
      {(state) => (
        <View style={pressedStyle(styles, 'pill', styles.formAddCylinderPill)(state)}>
          <Text style={styles.formAddCylinderLabel}>{t('form.addCylinder')}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** The back gas's own cylinders and the field array's two structural gestures — what both halves
 * of the back gas (`BackGas`, `BackGasCylinder`) are drawn from. */
interface BackGasCylindersProps
  extends Pick<GasGroupBodyProps, 'control' | 'setValue' | 'getValues' | 'units' | 'scheme' | 'carryOver' | 'country'> {
  tanks: FormTank[];
  back: number[];
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  insert: UseFieldArrayInsert<DiveFormInput, 'tanks'>;
  remove: UseFieldArrayRemove;
}

interface BackGasProps extends GasGroupBodyProps, BackGasCylindersProps {
  ids: string[];
}

/**
 * **How a gesture on the back gas is written**: to every back-gas cylinder, because a sidemount
 * pair shares one gas and one size (§10), with the carried marks read and dropped off the lead's
 * paths. One definition for the gas chips (`BackGas`) and the cylinder row (`BackGasCylinder`),
 * which sit apart since the *Fill in* page (#40) draws the second without the first.
 */
function backGasWriting(back: readonly number[], setValue: UseFormSetValue<DiveFormInput>, carryOver: CarryOverControls) {
  const lead = back[0] as number;
  const path = (key: keyof FormTank, index = lead) => `tanks.${index}.${key}` as FieldPath<DiveFormInput>;
  return {
    lead,
    path,
    /** A diver's gesture, written to every back-gas cylinder. */
    write: (patch: Partial<FormTank>) => {
      for (const index of back) {
        for (const [key, value] of Object.entries(patch)) {
          setValue(path(key as keyof FormTank, index), value as never, { shouldDirty: true });
        }
      }
    },
    /** Mirror what was just typed on the bound cylinder onto the rest of the back gas. */
    mirror: (key: keyof FormTank, text: string) => {
      for (const index of back.slice(1)) setValue(path(key, index), text as never, { shouldDirty: true });
    },
    drop: (keys: readonly (keyof FormTank)[]) => keys.forEach((key) => carryOver.onDrop(path(key))),
    markOf: (keys: readonly (keyof FormTank)[]) => ({
      carried: keys.some((key) => carryOver.paths.has(path(key))),
      cleared: keys.some((key) => carryOver.cleared.has(path(key))),
    }),
  };
}

/**
 * What a back-gas cylinder's pressure row is called: *Pressure* for the one back cylinder (a
 * twinset is one), and its side — said to a screen reader too — for each of a sidemount pair.
 */
function pressureRowLabel(tanks: readonly (FormTank | undefined)[], back: readonly number[], index: number) {
  const role = (tanks[index]?.role ?? null) as string | null;
  const side = back.length > 1 ? formatTankRole(role, index) : null;
  return { label: side ?? t('field.pressure'), spokenAs: side ?? undefined };
}

/**
 * The back gas: gas chips, the cylinder row and, opened, its rig and size; then a pressure row
 * per cylinder. A sidemount pair shares one gas and one size (§10), so every gas or size gesture
 * writes both sides; only the pressures are each side's own.
 */
function BackGas(props: BackGasProps) {
  const { control, setValue, units, scheme, carryOver, tanks, back, ids } = props;
  const { lead, path, write, mirror, drop, markOf } = backGasWriting(back, setValue, carryOver);

  const onKind = (kind: GasKind) => {
    drop(['o2Pct', 'hePct']);
    if (kind === 'air') write({ o2Pct: 21, hePct: null });
    else if (kind === 'nitrox') write({ o2Pct: null, hePct: null });
    else write({ hePct: null });
  };
  const gas = markOf(['o2Pct', 'hePct']);

  return (
    <>
      <GasMixField
        control={control}
        index={lead}
        scheme={scheme}
        info
        onKind={onKind}
        onTyped={(key, text) => {
          drop(['o2Pct', 'hePct']);
          mirror(key, text);
        }}
        carried={gas.carried}
        cleared={gas.cleared}
        onClear={() => {
          carryOver.onClear(path('o2Pct'));
          carryOver.onClear(path('hePct'));
          write({ o2Pct: null, hePct: null });
        }}
      />
      <BackGasCylinder {...props} />
      {back.map((index, position) => (
        <PressurePairRow
          key={ids[position]}
          control={control}
          index={index}
          {...pressureRowLabel(tanks, back, index)}
          units={units}
          scheme={scheme}
          info={position === 0}
        />
      ))}
    </>
  );
}

/**
 * **The back gas's *Cylinder* row on the *Fill in* page** (#40): the same row the group draws —
 * the summary, and opened, its rig and size — for a dive whose site pick changed the size the
 * app assumed (#44), which that page then shows under its *Site* row. It owns what the group's
 * body owns for it: the field array's two gestures (a sidemount split or merge) and whether the
 * row is open, starting closed, since an assumed size is a summary worth reading as one.
 *
 * A split is also **told to the page** (`onBackGasInserted`, with the new cylinder's place among
 * the back gas), because the side it adds has no pressures and the page's pressure rows were
 * fixed before it existed (`BackGasPressureRows`); a merge is not, since rows are never removed.
 */
export function BackGasCylinderRow({
  onBackGasInserted,
  ...props
}: Pick<GasGroupBodyProps, 'control' | 'setValue' | 'getValues' | 'units' | 'scheme' | 'carryOver' | 'country'> & {
  onBackGasInserted: (position: number) => void;
}) {
  const { insert, remove } = useFieldArray({ control: props.control, name: 'tanks' });
  const tanks = (useWatch({ control: props.control, name: 'tanks' }) ?? []) as FormTank[];
  const [expanded, setExpanded] = useState(false);
  const back = backIndices(tanks);
  if (back[0] === undefined) return null;
  const insertTold: typeof insert = (index, value, options) => {
    insert(index, value, options);
    // Its place among the back gas: every back-gas cylinder before it keeps its index.
    onBackGasInserted(back.filter((at) => at < index).length);
  };
  return (
    <BackGasCylinder
      {...props}
      tanks={tanks}
      back={back}
      expanded={expanded}
      onToggle={setExpanded}
      insert={insertTold}
      remove={remove}
    />
  );
}

/**
 * **The *Fill in* page's pressure rows** (#40): one per back-gas cylinder it asks about, named by
 * its place among the back gas (`positions`: fixed when the page opened, then moved on and added
 * to by a sidemount split on the *Cylinder* row above — `withBackGasInserted` in
 * DiveFormScreen.tsx) rather than by its index in the cylinders, so a row cannot come to point at
 * a cylinder it was not asked for. A place whose cylinder a merge took away names none and is
 * skipped. Labelled as the group labels them (`pressureRowLabel`).
 */
export function BackGasPressureRows({
  control,
  units,
  scheme,
  positions,
}: {
  control: FormControl;
  units: UnitSystem;
  scheme: ColorScheme;
  positions: readonly number[];
}) {
  const tanks = (useWatch({ control, name: 'tanks' }) ?? []) as FormTank[];
  const back = backIndices(tanks);
  return (
    <>
      {positions.map((position) => {
        const index = back[position];
        if (index === undefined) return null;
        return (
          <PressurePairRow
            key={position}
            control={control}
            index={index}
            {...pressureRowLabel(tanks, back, index)}
            units={units}
            scheme={scheme}
            info={position === 0}
          />
        );
      })}
    </>
  );
}

/**
 * The back gas's cylinder row — `formatRig`'s summary with its chevron — and, opened, its rig
 * tiles, its size chips and *Other*'s rows. Drawn by `BackGas` in the group, and on its own by the
 * *Fill in* page (`BackGasCylinderRow`).
 */
function BackGasCylinder(props: BackGasCylindersProps) {
  const { control, setValue, getValues, units, scheme, carryOver, country, tanks, back } = props;
  const styles = useStyles(scheme);
  const { lead, path, write, mirror, drop, markOf } = backGasWriting(back, setValue, carryOver);
  const tank = tanks[lead] as FormTank;
  const sides = back.map((index) => tanks[index]?.role);
  const sidemount = back.length >= 2 && sides.every((role) => role === 'left' || role === 'right');
  const twinset = !sidemount && tank.configuration === 'twinset';
  // *Other*'s rows stay open once shown, so typing a figure that happens to name a chip (12 l
  // steel) does not close them under the diver's thumb.
  const [otherOpen, setOtherOpen] = useState(() => isOtherSize(tank, BACK_GAS_SIZES));
  if (!otherOpen && isOtherSize(tank, BACK_GAS_SIZES)) setOtherOpen(true);

  const pickSize = (choice: SizeChoice) => {
    drop(SPEC_KEYS);
    if (choice === 'other') {
      // A size already there (assumed or picked) is kept as a fact. With none, the answer stays
      // *Not specified* until a figure is typed, so the assumption cannot fill the empty rows.
      setOtherOpen(true);
      write({ sizeBasis: hasSize(tank) ? null : 'not_specified' });
      return;
    }
    setOtherOpen(false);
    if (choice !== 'not_specified') write(formSpec(choice, units));
    else write({ sizeL: null, material: null, workingBar: null, sizeBasis: 'not_specified' });
  };

  /** Leaving sidemount: one back cylinder again, from the left side, pressures and all. */
  const mergeSides = () => {
    if (!sidemount) return;
    setValue(path('role'), 'back', { shouldDirty: true });
    carryOver.onTanksMoved({ removed: back.slice(1) });
    props.remove(back.slice(1));
  };

  const pickRig = (choice: Configuration) => {
    drop(['configuration']);
    if (choice === 'sidemount') {
      if (sidemount) return;
      // Two copies of the one cylinder — size, gas and basis — and the right side's gauge fresh.
      const source = { ...getValues(`tanks.${lead}`) };
      setValue(path('role'), 'left', { shouldDirty: true });
      setValue(path('configuration'), 'single', { shouldDirty: true });
      const right = { ...source, role: 'right', configuration: 'single', startBar: null, endBar: null };
      carryOver.onTanksMoved({ inserted: [lead + 1] });
      props.insert(lead + 1, right, { shouldFocus: false });
      return;
    }
    setValue(path('configuration'), choice, { shouldDirty: true });
    mergeSides();
  };

  const stored = toStoredTanks(back.map((index) => tanks[index] as FormTank), units);
  const assumedHere = stored.some((one) => one.sizeBasis === 'assumed' && one.sizeL !== null);
  const rig = formatRig(stored, units);
  const named = country === null ? null : countryName(country);
  const usual = named === null ? t('form.usualSize') : t('form.usualIn', { country: named });
  const caption = assumedHere ? usual : null;
  const assumedKey = tank.sizeBasis === 'assumed' ? nameOf(tank) : null;
  const spec = markOf(SPEC_KEYS);
  const rigMark = markOf(['configuration']);

  return (
    <>
      <CylinderSummaryRow
        value={rig === null ? emptyRigWord(stored) : assumedHere ? `≈ ${rig}` : rig}
        muted={rig === null || assumedHere}
        caption={caption}
        carried={
          !assumedHere &&
          ((spec.carried && (rig !== null || saidNotSpecified(stored))) ||
            (rigMark.carried && rig !== null && (twinset || sidemount)))
        }
        expanded={props.expanded}
        onToggle={props.onToggle}
        scheme={scheme}
      />
      {props.expanded && (
        <>
          <RigTiles
            value={sidemount ? 'sidemount' : toInputString(tank.configuration) || 'single'}
            onPick={pickRig}
            scheme={scheme}
            carried={rigMark.carried}
            cleared={rigMark.cleared}
            onClear={() => {
              carryOver.onClear(path('configuration'));
              setValue(path('configuration'), null, { shouldDirty: true });
              mergeSides();
            }}
          />
          <SizeChips
            tank={tank}
            sizes={BACK_GAS_SIZES}
            assumedKey={assumedKey}
            pair={sidemount || twinset}
            onPick={pickSize}
            scheme={scheme}
            other={otherOpen}
            carried={spec.carried}
            cleared={spec.cleared}
            onClear={() => {
              SPEC_KEYS.forEach((key) => carryOver.onClear(path(key)));
              setOtherOpen(false);
              write({ sizeL: null, material: null, workingBar: null, sizeBasis: null });
            }}
          />
          {assumedKey !== null && (
            <View style={styles.formAssumedHelper}>
              <Text style={styles.formAssumedHelperMark}>≈</Text>
              <Text style={styles.formAssumedHelperText}>{t('form.assumedHelp')}</Text>
            </View>
          )}
          {otherOpen && (
            <OtherSizeRows
              control={control}
              index={lead}
              material={tank.material}
              units={units}
              scheme={scheme}
              onTyped={(key, text) => {
                drop(SPEC_KEYS);
                mirror(key, text);
                // Whatever is typed under *Other* is the diver's own figure, never an assumption;
                // and a size emptied again is still an answer, so nothing refills it.
                write({ sizeBasis: otherBasis(key === 'sizeL' ? text : tank.sizeL) });
              }}
              onMaterial={(material) => {
                drop(SPEC_KEYS);
                write({
                  material: material === '' ? null : material,
                  sizeBasis: otherBasis(tank.sizeL),
                });
              }}
            />
          )}
        </>
      )}
    </>
  );
}

/**
 * The back gas as one line — `formatRig`'s, so the form and the detail say a cylinder the same
 * way — with the disclosure chevron (§0.6: it opens rows in place). An assumed size reads muted
 * behind `≈`, with where the assumption comes from under it; no size reads *Not specified*.
 * When something the row shows came from the last dive — the size, *Not specified* over none, or a
 * twinset or sidemount rig — it wears the carried mark right before the value, as an extra cylinder's
 * head does (#156). A carried single rig shows nothing here, and an assumed size has the mark's place
 * whatever the rig: beside `≈` the mark would say the assumed size was carried. Either rig is marked
 * on its own opened row.
 */
function CylinderSummaryRow({
  value,
  muted,
  caption,
  carried,
  expanded,
  onToggle,
  scheme,
}: {
  value: string;
  muted: boolean;
  caption: string | null;
  carried: boolean;
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  scheme: ColorScheme;
}) {
  const styles = useStyles(scheme);
  const label = t('field.cylinder');
  const sheet = useInfoSheet();
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.formField)}
      onPress={() => onToggle(!expanded)}
      accessibilityRole="button"
      accessibilityLabel={t(carried ? 'field.labelValueCarried' : 'field.labelValue', { label, value })}
      accessibilityHint={caption ?? undefined}
      accessibilityState={{ expanded }}
      // The row is one accessible button, and iOS hides what is inside it — the ⓘ included — so
      // the explanation is offered as an action on the row itself (#46, final review).
      accessibilityActions={[{ name: 'about', label: t('info.about', { label: fieldInfoTitle('cylinder') }) }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'about') sheet.open({ kind: 'field', key: 'cylinder' });
      }}
    >
      <View style={styles.formFieldRow}>
        <FieldLabel label={label} scheme={scheme} info="cylinder" />
        <View style={styles.formFieldEnd}>
          <View style={styles.formFieldPlace}>
            <CarriedValue
              carried={carried}
              scheme={scheme}
              style={muted ? styles.formCylinderValueMuted : styles.formCylinderValue}
            >
              {value}
            </CarriedValue>
            {caption !== null && <Text style={styles.formValueCaption}>{caption}</Text>}
          </View>
          <RowMark kind="fold" open={expanded} scheme={scheme} />
        </View>
      </View>
    </Pressable>
  );
}

/** What an extra cylinder may be for, in the order its chips show. */
const EXTRA_ROLES = ['stage', 'deco', 'bailout'] as const;

/**
 * **A stage, deco or bailout cylinder as a compact row** (#44): its role, its summary and the
 * chevron on one line, then — opened — the role, gas and size, and *Remove*; its pressure pair
 * sits under all of it, so a closed block is two lines. An extra cylinder is never assumed, so
 * its size chips start from nothing, and a head with nothing said reads *Not set* (#5) —
 * *Not specified* only once the diver chose it (`emptyRigWord`).
 */
function ExtraCylinderBlock(props: {
  control: FormControl;
  setValue: UseFormSetValue<DiveFormInput>;
  units: UnitSystem;
  scheme: ColorScheme;
  carryOver: CarryOverControls;
  index: number;
  tank: FormTank;
  /** Just added: the block opens and its start pressure takes focus. */
  focusStart: boolean;
  /** Called once the block has taken its focus, so the group forgets it was just added. */
  onSettled: () => void;
  onRemove: () => void;
}) {
  const { control, setValue, units, scheme, carryOver, index, tank } = props;
  const styles = useStyles(scheme);
  const [expanded, setExpanded] = useState(props.focusStart);
  const { focusStart, onSettled } = props;
  useEffect(() => {
    if (focusStart) onSettled();
    // Once, as the block appears (the pressure row's own mount effect focuses it first).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [otherOpen, setOtherOpen] = useState(() => isOtherSize(tank, STAGE_SIZES));
  if (!otherOpen && isOtherSize(tank, STAGE_SIZES)) setOtherOpen(true);

  const role = (tank.role ?? null) as string | null;
  const roleText = formatTankRole(role, index);
  const stored = toStoredTanks([tank], units)[0];
  const cylinder = stored === undefined ? null : formatCylinderName(stored, units);
  const mix = stored === undefined ? null : formatGasMix(stored.o2Pct, stored.hePct);
  const parts = [cylinder, mix].filter((part): part is string => part !== null);
  const summary = parts.length === 0 ? null : parts.join(' · ');
  const shown = summary ?? emptyRigWord(stored === undefined ? [] : [stored]);

  const path = (key: keyof FormTank) => `tanks.${index}.${key}` as FieldPath<DiveFormInput>;
  const drop = (keys: readonly (keyof FormTank)[]) => keys.forEach((key) => carryOver.onDrop(path(key)));
  const markOf = (keys: readonly (keyof FormTank)[]) => ({
    carried: keys.some((key) => carryOver.paths.has(path(key))),
    cleared: keys.some((key) => carryOver.cleared.has(path(key))),
  });
  const gas = markOf(['o2Pct', 'hePct']);
  const spec = markOf(SPEC_KEYS);
  // Of what the head reads: its cylinder, its mix, or the diver's own *Not specified*. The role is the
  // row's name and *Not set* is no value, so neither is ever said to be carried.
  const headCarried =
    (cylinder !== null && spec.carried) ||
    (mix !== null && gas.carried) ||
    (summary === null && stored !== undefined && saidNotSpecified([stored]) && spec.carried);
  const write = (patch: Partial<FormTank>) => {
    for (const [key, value] of Object.entries(patch)) {
      setValue(`tanks.${index}.${key}` as FieldPath<DiveFormInput>, value as never, { shouldDirty: true });
    }
  };
  const onKind = (kind: GasKind) => {
    drop(['o2Pct', 'hePct']);
    if (kind === 'air') write({ o2Pct: 21, hePct: null });
    else if (kind === 'nitrox') write({ o2Pct: null, hePct: null });
    else write({ hePct: null });
  };
  const pickSize = (choice: SizeChoice) => {
    drop(SPEC_KEYS);
    if (choice === 'other') {
      setOtherOpen(true);
      write({ sizeBasis: otherBasis(tank.sizeL) });
      return;
    }
    setOtherOpen(false);
    if (choice === 'not_specified') {
      write({ sizeL: null, material: null, workingBar: null, sizeBasis: 'not_specified' });
    } else {
      write(formSpec(choice, units));
    }
  };

  return (
    <>
      <Pressable
        style={pressedStyle(styles, 'row', styles.formCylinderHead)}
        onPress={() => setExpanded(!expanded)}
        accessibilityRole="button"
        accessibilityLabel={t(headCarried ? 'field.labelValueCarried' : 'field.labelValue', { label: roleText, value: shown })}
        accessibilityState={{ expanded }}
      >
        <Text style={styles.formCylinderRole}>{roleText}</Text>
        <View style={styles.formFieldEnd}>
          <CarriedValue
            carried={headCarried}
            scheme={scheme}
            style={[summary === null ? styles.formCylinderValueMuted : styles.formCylinderValue, styles.formCylinderSummary]}
          >
            {shown}
          </CarriedValue>
          <RowMark kind="fold" open={expanded} scheme={scheme} />
        </View>
      </Pressable>
      {expanded && (
        <>
          <OptionChips
            label={t('form.cylinderRole')}
            value={EXTRA_ROLES.find((option) => option === role) ?? null}
            options={EXTRA_ROLES}
            displayLabel={(option) => formatTankRole(option, index)}
            onChange={(chosen) => {
              if (chosen === '') return;
              drop(['role']);
              write({ role: chosen });
            }}
            scheme={scheme}
          />
          <GasMixField
            control={control}
            index={index}
            scheme={scheme}
            onKind={onKind}
            onTyped={() => drop(['o2Pct', 'hePct'])}
            carried={gas.carried}
            cleared={gas.cleared}
            onClear={() => {
              carryOver.onClear(path('o2Pct'));
              carryOver.onClear(path('hePct'));
              write({ o2Pct: null, hePct: null });
            }}
          />
          <SizeChips
            tank={tank}
            sizes={STAGE_SIZES}
            assumedKey={null}
            pair={false}
            onPick={pickSize}
            scheme={scheme}
            other={otherOpen}
            carried={spec.carried}
            cleared={spec.cleared}
            onClear={() => {
              SPEC_KEYS.forEach((key) => carryOver.onClear(path(key)));
              setOtherOpen(false);
              write({ sizeL: null, material: null, workingBar: null, sizeBasis: null });
            }}
          />
          {otherOpen && (
            <OtherSizeRows
              control={control}
              index={index}
              material={tank.material}
              units={units}
              scheme={scheme}
              onTyped={(key, text) => {
                drop(SPEC_KEYS);
                write({ sizeBasis: otherBasis(key === 'sizeL' ? text : tank.sizeL) });
              }}
              onMaterial={(material) => {
                drop(SPEC_KEYS);
                write({ material: material === '' ? null : material, sizeBasis: otherBasis(tank.sizeL) });
              }}
            />
          )}
          {/* An act that destroys: a pill with muted words (#5, pick 5 B). */}
          <PillRow scheme={scheme}>
            <OutlinePill
              label={t('form.removeCylinder')}
              destroys
              onPress={() => {
                // Nothing of a cylinder that is gone is left to be vouched for as carried, and the
                // cylinders after it keep their own marks.
                carryOver.onTanksMoved({ removed: [index] });
                props.onRemove();
              }}
              scheme={scheme}
            />
          </PillRow>
        </>
      )}
      <PressurePairRow
        control={control}
        index={index}
        label={t('field.pressure')}
        spokenAs={roleText}
        units={units}
        scheme={scheme}
        focusStart={props.focusStart}
      />
    </>
  );
}
