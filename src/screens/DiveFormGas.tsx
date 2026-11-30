import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import {
  Controller,
  useFieldArray,
  useWatch,
  type FieldPath,
  type UseFieldArrayInsert,
  type UseFieldArrayRemove,
  type UseFormGetValues,
  type UseFormSetValue,
} from 'react-hook-form';

import { drawnIcon } from '../components/ConditionIcon';
import { FieldNote } from '../components/FieldNote';
import { useFocusChainStep } from '../components/FocusChain';
import { FormField } from '../components/FormField';
import { useKeepInView } from '../components/FormReveal';
import { OptionChips } from '../components/OptionChips';
import {
  BACK_GAS_SIZES,
  GAS_KINDS,
  cylinderName,
  gasKind,
  isAssumptionEligible,
  isBackGas,
  namedCylinder,
  withAssumption,
  type GasKind,
  type NamedCylinderKey,
} from '../domain/cylinders';
import {
  optionNote,
  toFormNumber,
  toInputString,
  toStoredTanks,
  type DiveFormInput,
  type TankFormInput,
} from '../domain/diveFormSchema';
import { CONFIGURATION_VALUES, TANK_MATERIAL_VALUES, type Configuration, type Tank } from '../domain/types';
import {
  HE_LABEL,
  O2_LABEL,
  countryName,
  formatConfiguration,
  formatRig,
  formatTankMaterial,
  formatTankRole,
  formatVolume,
} from '../format/display';
import { displayValueFor, unitLabel, type UnitSystem } from '../format/units';
import { t } from '../i18n';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import type { CarryOverControls, FormControl } from './DiveFormScreen';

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

/** One cylinder as the form holds it: figures may be the strings being typed. */
type FormTank = TankFormInput;

/** The four keys that say what size a cylinder is: written together, dropped together. */
const SPEC_KEYS = ['sizeL', 'material', 'workingBar', 'sizeBasis'] as const;
type SpecKey = (typeof SPEC_KEYS)[number];
type Spec = Pick<FormTank, SpecKey>;

/** A size chip: a named cylinder, the *Not specified* answer, or *Other*'s own figures. */
export type SizeChoice = NamedCylinderKey | 'not_specified' | 'other';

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

/** The back-gas cylinders' indices, in order: the one back cylinder, or a sidemount pair. */
export function backIndices(tanks: readonly (FormTank | undefined)[]): number[] {
  return tanks.flatMap((tank, index) =>
    tank !== undefined && isBackGas(asTank(tank), index) ? [index] : [],
  );
}

/** Whether a cylinder holds a size, typed or written. */
function hasSize(tank: FormTank): boolean {
  return toFormNumber(tank.sizeL) !== null;
}

/** A named cylinder's spec as the form holds it — its working pressure in the diver's unit. */
function formSpec(key: NamedCylinderKey, units: UnitSystem): Spec {
  const spec = namedCylinder(key);
  const workingBar = displayValueFor('pressure', spec.workingBar, units);
  return { sizeL: spec.sizeL, material: spec.material, workingBar, sizeBasis: null };
}

/** The named chip a cylinder reads as, from what the form holds (sizes may be typed text). */
function nameOf(tank: FormTank): NamedCylinderKey | null {
  const material = typeof tank.material === 'string' && tank.material !== '' ? tank.material : null;
  return cylinderName({ sizeL: toFormNumber(tank.sizeL), material: material as Tank['material'] });
}

/** A size no chip names, picked rather than assumed: what *Other*'s rows hold. */
function isOtherSize(tank: FormTank, sizes: readonly NamedCylinderKey[]): boolean {
  if ((tank.sizeBasis ?? null) !== null || !hasSize(tank)) return false;
  const key = nameOf(tank);
  return key === null || !sizes.includes(key);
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
}

/**
 * The group's body. It owns the `tanks` field array: the ids key each cylinder's controls, so a
 * reseed or a replaced list starts them afresh, and the structural gestures (a sidemount split
 * or merge) go through `insert` and `remove`.
 */
export function GasGroupBody(props: GasGroupBodyProps) {
  const { fields, insert, remove } = useFieldArray({ control: props.control, name: 'tanks' });
  const tanks = (useWatch({ control: props.control, name: 'tanks' }) ?? []) as FormTank[];
  // The diver's own open/close outranks the seed's default for the life of the form, and lives
  // here so a reseed that starts the cylinder's controls afresh does not forget it.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const back = backIndices(tanks);
  const lead = back[0];
  if (lead === undefined) return null;
  return (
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
  );
}

interface BackGasProps extends GasGroupBodyProps {
  tanks: FormTank[];
  back: number[];
  ids: string[];
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  insert: UseFieldArrayInsert<DiveFormInput, 'tanks'>;
  remove: UseFieldArrayRemove;
}

/**
 * The back gas: gas chips, the cylinder row and, opened, its rig and size; then a pressure row
 * per cylinder. A sidemount pair shares one gas and one size (§10), so every gas or size gesture
 * writes both sides; only the pressures are each side's own.
 */
function BackGas(props: BackGasProps) {
  const { control, setValue, getValues, units, scheme, carryOver, country, tanks, back, ids } = props;
  const styles = makeStyles(scheme);
  const lead = back[0] as number;
  const tank = tanks[lead] as FormTank;
  const sides = back.map((index) => tanks[index]?.role);
  const sidemount = back.length >= 2 && sides.every((role) => role === 'left' || role === 'right');
  const twinset = !sidemount && tank.configuration === 'twinset';
  // *Other*'s rows stay open once shown, so typing a figure that happens to name a chip (12 l
  // steel) does not close them under the diver's thumb.
  const [otherOpen, setOtherOpen] = useState(() => isOtherSize(tank, BACK_GAS_SIZES));
  if (!otherOpen && isOtherSize(tank, BACK_GAS_SIZES)) setOtherOpen(true);

  const path = (key: keyof FormTank, index = lead) => `tanks.${index}.${key}` as FieldPath<DiveFormInput>;
  /** A diver's gesture, written to every back-gas cylinder. */
  const write = (patch: Partial<FormTank>) => {
    for (const index of back) {
      for (const [key, value] of Object.entries(patch)) {
        setValue(path(key as keyof FormTank, index), value as never, { shouldDirty: true });
      }
    }
  };
  /** Mirror what was just typed on the bound cylinder onto the rest of the back gas. */
  const mirror = (key: keyof FormTank, text: string) => {
    for (const index of back.slice(1)) setValue(path(key, index), text as never, { shouldDirty: true });
  };
  const drop = (keys: readonly (keyof FormTank)[]) => keys.forEach((key) => carryOver.onDrop(path(key)));
  const markOf = (keys: readonly (keyof FormTank)[]) => ({
    carried: keys.some((key) => carryOver.paths.has(path(key))),
    cleared: keys.some((key) => carryOver.cleared.has(path(key))),
  });

  const onKind = (kind: GasKind) => {
    drop(['o2Pct', 'hePct']);
    if (kind === 'air') write({ o2Pct: 21, hePct: null });
    else if (kind === 'nitrox') write({ o2Pct: null, hePct: null });
    else write({ hePct: null });
  };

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
  const gas = markOf(['o2Pct', 'hePct']);
  const spec = markOf(SPEC_KEYS);
  const rigMark = markOf(['configuration']);

  return (
    <>
      <GasMixField
        control={control}
        index={lead}
        scheme={scheme}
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
      <CylinderSummaryRow
        value={rig === null ? t('field.notSpecified') : assumedHere ? `≈ ${rig}` : rig}
        muted={rig === null || assumedHere}
        caption={caption}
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
                // Whatever is typed under *Other* is the diver's own figure, never an assumption.
                write({ sizeBasis: null });
              }}
              onMaterial={(material) => {
                drop(SPEC_KEYS);
                write({ material: material === '' ? null : material, sizeBasis: null });
              }}
            />
          )}
        </>
      )}
      {back.map((index, position) => {
        const role = (tanks[index]?.role ?? null) as string | null;
        const side = back.length > 1 ? formatTankRole(role, index) : null;
        return (
          <PressurePairRow
            key={ids[position]}
            control={control}
            index={index}
            label={side ?? t('field.pressure')}
            spokenAs={side ?? undefined}
            units={units}
            scheme={scheme}
          />
        );
      })}
    </>
  );
}

interface GasMixFieldProps {
  control: FormControl;
  index: number;
  scheme: ColorScheme;
  /** A gas chip was tapped; the caller writes the mix it stands for. */
  onKind: (kind: GasKind) => void;
  /** O₂ or He was typed into, after the field took it. */
  onTyped?: (key: 'o2Pct' | 'hePct', text: string) => void;
  carried?: boolean;
  cleared?: boolean;
  onClear?: () => void;
}

/**
 * **Gas: Air · Nitrox · Trimix**, and the figures the chosen one needs — none for air, O₂ for
 * nitrox, O₂ and He for trimix. The chip is this component's own state, started from the stored
 * mix (`gasKind`), because the mix alone cannot say *Nitrox* while its O₂ is still being typed:
 * an empty O₂ reads as no gas, and a 21 typed on the way to 21.5 would read as air.
 */
export function GasMixField(props: GasMixFieldProps) {
  const { control, index, scheme, onKind, onTyped, carried, cleared, onClear } = props;
  const [o2, he] = useWatch({ control, name: [`tanks.${index}.o2Pct`, `tanks.${index}.hePct`] });
  const [kind, setKind] = useState<GasKind | null>(() => gasKind(toFormNumber(o2), toFormNumber(he)));
  // The figure a chip opens is focused once it is on screen, so the diver types the mix at once.
  const inputs = useRef<Partial<Record<'o2Pct' | 'hePct', TextInput | null>>>({});
  const focusNext = useRef<'o2Pct' | 'hePct' | null>(null);
  useEffect(() => {
    const wanted = focusNext.current;
    if (wanted === null) return;
    focusNext.current = null;
    inputs.current[wanted]?.focus();
  });

  const figure = (key: 'o2Pct' | 'hePct', label: string) => (
    <TankFigureField
      control={control}
      name={`tanks.${index}.${key}`}
      label={label}
      unit="%"
      scheme={scheme}
      inputRef={(node) => {
        inputs.current[key] = node;
      }}
      onTyped={(text) => onTyped?.(key, text)}
    />
  );

  return (
    <>
      <OptionChips
        label={t('field.gas')}
        value={kind}
        options={GAS_KINDS}
        displayLabel={(option) => t(`form.gasKind.${option}`)}
        onChange={(chosen) => {
          if (chosen === '') return;
          setKind(chosen);
          focusNext.current = chosen === 'nitrox' ? 'o2Pct' : chosen === 'trimix' ? 'hePct' : null;
          onKind(chosen);
        }}
        scheme={scheme}
        carried={carried}
        cleared={cleared}
        onClear={() => {
          setKind(null);
          onClear?.();
        }}
      />
      {(kind === 'nitrox' || kind === 'trimix') && figure('o2Pct', O2_LABEL)}
      {kind === 'trimix' && figure('hePct', HE_LABEL)}
    </>
  );
}

/**
 * The back gas as one line — `formatRig`'s, so the form and the detail say a cylinder the same
 * way — with the disclosure chevron (§0.6: it opens rows in place). An assumed size reads muted
 * behind `≈`, with where the assumption comes from under it; no size reads *Not specified*.
 */
function CylinderSummaryRow({
  value,
  muted,
  caption,
  expanded,
  onToggle,
  scheme,
}: {
  value: string;
  muted: boolean;
  caption: string | null;
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  scheme: ColorScheme;
}) {
  const styles = makeStyles(scheme);
  const label = t('field.cylinder');
  return (
    <Pressable
      style={styles.formField}
      onPress={() => onToggle(!expanded)}
      accessibilityRole="button"
      accessibilityLabel={t('field.labelValue', { label, value })}
      accessibilityHint={caption ?? undefined}
      accessibilityState={{ expanded }}
    >
      <View style={styles.formFieldRow}>
        <Text style={styles.formFieldLabel}>{label}</Text>
        <View style={styles.formFieldPlace}>
          <Text style={muted ? styles.formFieldPickerTextUnset : styles.formFieldPickerText}>{value}</Text>
          {caption !== null && <Text style={styles.formValueCaption}>{caption}</Text>}
        </View>
        <View style={[styles.disclosureChevron, expanded && styles.disclosureChevronExpanded]} />
      </View>
    </Pressable>
  );
}

/** Single · Twinset · Sidemount, as #6's drawn tiles. A rig always has an answer, so the chosen
 * tile pressed again changes nothing; a token this build has no tile for is kept and flagged. */
function RigTiles({
  value,
  onPick,
  scheme,
  carried,
  cleared,
  onClear,
}: {
  value: Configuration | string;
  onPick: (choice: Configuration) => void;
  scheme: ColorScheme;
  carried?: boolean;
  cleared?: boolean;
  onClear?: () => void;
}) {
  return (
    <>
      <OptionChips
        label={t('field.configuration')}
        value={value as Configuration}
        options={CONFIGURATION_VALUES}
        displayLabel={(option) => formatConfiguration(option) ?? option}
        onChange={(chosen) => {
          if (chosen !== '') onPick(chosen);
        }}
        scheme={scheme}
        layout="tiles"
        icon={drawnIcon('configuration')}
        carried={carried}
        cleared={cleared}
        onClear={onClear}
      />
      <FieldNote message={optionNote(CONFIGURATION_VALUES, value)} scheme={scheme} />
    </>
  );
}

export interface SizeChipsProps {
  tank: FormTank;
  sizes: readonly NamedCylinderKey[];
  /** The named size the app assumed for this cylinder, drawn as a dashed chip; null for none. */
  assumedKey: NamedCylinderKey | null;
  /** Twinset or sidemount: each chip names one of two, *2 × 12 l*. */
  pair: boolean;
  onPick: (choice: SizeChoice) => void;
  scheme: ColorScheme;
  /** Whether *Other*'s rows are showing, which makes *Other* the chosen chip. */
  other?: boolean;
  carried?: boolean;
  cleared?: boolean;
  onClear?: () => void;
}

/** What a size chip says: *12 l*, *AL80*, *2 × 12 l*, *Not specified*, *Other*. */
function sizeLabel(choice: SizeChoice, pair: boolean): string {
  if (choice === 'not_specified') return t('field.notSpecified');
  if (choice === 'other') return t('form.sizeOther');
  const name = choice.startsWith('AL') ? choice : (formatVolume(namedCylinder(choice).sizeL) ?? choice);
  return pair ? `2 × ${name}` : name;
}

/**
 * **The size, as chips**: *Not specified*, the named sizes, *Other*. The chosen chip is the
 * named size the cylinder reads as, but only when somebody picked it; an assumed size stands in
 * the row as a dashed chip instead (`assumedKey`), so a suggestion never looks like an answer.
 * The chosen chip pressed again writes nothing — a size is replaced, not cleared.
 */
export function SizeChips(props: SizeChipsProps) {
  const { tank, sizes, assumedKey, pair, onPick, scheme, other, carried, cleared, onClear } = props;
  const options: readonly SizeChoice[] = ['not_specified', ...sizes, 'other'];
  const basis = tank.sizeBasis ?? null;
  const key = nameOf(tank);
  let chosen: SizeChoice | null = null;
  if (other === true || isOtherSize(tank, sizes)) chosen = 'other';
  else if (basis === 'not_specified') chosen = 'not_specified';
  else if (basis === null && key !== null && sizes.includes(key)) chosen = key;
  return (
    <OptionChips
      label={t('field.size')}
      value={chosen}
      options={options}
      displayLabel={(option) => sizeLabel(option, pair)}
      onChange={(picked) => {
        if (picked !== '') onPick(picked);
      }}
      scheme={scheme}
      assumed={assumedKey ?? undefined}
      carried={carried}
      cleared={cleared}
      onClear={onClear}
    />
  );
}

/** *Other*'s three rows: the size typed in litres, the material, the working pressure. */
function OtherSizeRows({
  control,
  index,
  material,
  units,
  scheme,
  onTyped,
  onMaterial,
}: {
  control: FormControl;
  index: number;
  material: unknown;
  units: UnitSystem;
  scheme: ColorScheme;
  onTyped: (key: 'sizeL' | 'workingBar', text: string) => void;
  onMaterial: (material: Tank['material'] | '') => void;
}) {
  const picked =
    typeof material === 'string' && material !== '' ? (material as NonNullable<Tank['material']>) : null;
  return (
    <>
      <TankFigureField
        control={control}
        name={`tanks.${index}.sizeL`}
        label={t('field.size')}
        unit="l"
        scheme={scheme}
        onTyped={(text) => onTyped('sizeL', text)}
      />
      <OptionChips
        label={t('field.material')}
        value={picked}
        options={TANK_MATERIAL_VALUES}
        displayLabel={(option) => formatTankMaterial(option) ?? option}
        onChange={onMaterial}
        scheme={scheme}
      />
      <FieldNote message={optionNote(TANK_MATERIAL_VALUES, material)} scheme={scheme} />
      <TankFigureField
        control={control}
        name={`tanks.${index}.workingBar`}
        label={t('field.workingPressure')}
        unit={unitLabel('pressure', units)}
        scheme={scheme}
        onTyped={(text) => onTyped('workingBar', text)}
      />
    </>
  );
}

/** One typed figure of a cylinder: mono, a decimal keypad, its unit after it, a step in the
 * return key's walk. What is typed reaches the form as typed; the save parses it. */
function TankFigureField({
  control,
  name,
  label,
  unit,
  scheme,
  onTyped,
  inputRef,
}: {
  control: FormControl;
  name: FieldPath<DiveFormInput>;
  label: string;
  unit: string;
  scheme: ColorScheme;
  onTyped: (text: string) => void;
  inputRef?: (node: TextInput | null) => void;
}) {
  const step = useFocusChainStep(name, true);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <FormField
          ref={(node: TextInput | null) => {
            field.ref(node);
            inputRef?.(node);
          }}
          label={label}
          value={toInputString(field.value)}
          onChange={(text) => {
            field.onChange(text);
            onTyped(text);
          }}
          onBlur={field.onBlur}
          scheme={scheme}
          keyboardType="decimal-pad"
          mono
          unit={unit}
          returnKeyType={step?.returnKeyType}
          onSubmitEditing={step?.onSubmitEditing}
        />
      )}
    />
  );
}

/**
 * **A cylinder's two gauge readings on one row**: start → end, each slot its own input with its
 * own spoken label, in the diver's pressure unit. `spokenAs` names the cylinder for a screen
 * reader (*Left start pressure*); without it the slots are plain *Start* and *End pressure*.
 */
export function PressurePairRow({
  control,
  index,
  label,
  units,
  scheme,
  spokenAs,
}: {
  control: FormControl;
  index: number;
  label: string;
  units: UnitSystem;
  scheme: ColorScheme;
  spokenAs?: string;
}) {
  const styles = makeStyles(scheme);
  const keepInView = useKeepInView();
  const row = useRef<View | null>(null);
  const hold = (holding: boolean) => {
    if (row.current !== null) keepInView(row.current, holding);
  };
  const startLabel =
    spokenAs === undefined ? t('field.startPressure') : t('field.startPressureOf', { cylinder: spokenAs });
  const endLabel =
    spokenAs === undefined ? t('field.endPressure') : t('field.endPressureOf', { cylinder: spokenAs });
  return (
    <View ref={row} style={styles.formField}>
      <View style={styles.formFieldRow}>
        <Text style={styles.formFieldLabel}>{label}</Text>
        <View style={styles.formFieldValue}>
          <PressureSlot
            control={control}
            name={`tanks.${index}.startBar`}
            label={startLabel}
            scheme={scheme}
            onHold={hold}
          />
          <Text style={styles.pressureArrow}>→</Text>
          <PressureSlot
            control={control}
            name={`tanks.${index}.endBar`}
            label={endLabel}
            scheme={scheme}
            onHold={hold}
          />
          <Text style={styles.formFieldUnit}>{unitLabel('pressure', units)}</Text>
        </View>
      </View>
    </View>
  );
}

/** One pressure slot: a filled box whose focus draws an ink border, in a 48 dp box that focuses
 * it from anywhere inside (§0.5). */
function PressureSlot({
  control,
  name,
  label,
  scheme,
  onHold,
}: {
  control: FormControl;
  name: FieldPath<DiveFormInput>;
  label: string;
  scheme: ColorScheme;
  onHold: (holding: boolean) => void;
}) {
  const styles = makeStyles(scheme);
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput | null>(null);
  const step = useFocusChainStep(name, true);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Pressable style={styles.pressureSlotBox} onPress={() => input.current?.focus()} accessible={false}>
          <TextInput
            ref={(node) => {
              field.ref(node);
              input.current = node;
            }}
            style={[styles.pressureSlot, focused && styles.pressureSlotFocused]}
            value={toInputString(field.value)}
            onChangeText={field.onChange}
            onFocus={() => {
              setFocused(true);
              onHold(true);
            }}
            onBlur={() => {
              setFocused(false);
              onHold(false);
              field.onBlur();
            }}
            keyboardType="decimal-pad"
            accessibilityLabel={label}
            selectionColor={styles.formFieldCaret.color}
            cursorColor={styles.formFieldCaret.color}
            returnKeyType={step?.returnKeyType}
            onSubmitEditing={step?.onSubmitEditing}
            submitBehavior={step === undefined ? undefined : 'submit'}
          />
        </Pressable>
      )}
    />
  );
}
