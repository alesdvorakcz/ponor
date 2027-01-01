import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, useWindowDimensions, View, type TextInputInstance, type ViewInstance } from 'react-native';
import { Controller, useWatch, type FieldPath } from 'react-hook-form';

import { useCaretAtEnd } from '../components/caretAtEnd';
import { drawnIcon } from '../components/ConditionIcon';
import { FieldNote } from '../components/FieldNote';
import { useFocusChainStep } from '../components/FocusChain';
import { FieldLabel } from '../components/FieldLabel';
import { FormField } from '../components/FormField';
import { useKeepInView } from '../components/FormReveal';
import { OptionChips } from '../components/OptionChips';
import { keysOn, returnKeyOn, typedOn } from '../components/inputKeys';
import { GAS_KINDS, cylinderName, gasKind, namedCylinder, type GasKind, type NamedCylinderKey } from '../domain/cylinders';
import {
  optionNote,
  toFormNumber,
  toInputString,
  type DiveFormInput,
  type TankFormInput,
} from '../domain/diveFormSchema';
import { CONFIGURATION_VALUES, TANK_MATERIAL_VALUES, type Configuration, type Tank } from '../domain/types';
import {
  HE_LABEL,
  O2_LABEL,
  formatConfiguration,
  formatTankMaterial,
  formatVolume,
} from '../format/display';
import { unitLabel, type UnitSystem } from '../format/units';
import { t } from '../i18n';
import { pressureSlotAt } from '../theme/largeText';
import { type ColorScheme } from '../theme/tokens';
import { useLargeText, useStyles } from '../theme/useStyles';
import type { FormControl } from './DiveFormScreen';

/*
 * The field components of the dive form's *Gas & cylinders* group (#44), shared by the back gas
 * and the extra cylinders in `DiveFormGas.tsx`: the gas chips, the rig tiles, the size chips and
 * *Other*'s rows, and a cylinder's pressure pair.
 */

/** One cylinder as the form holds it: figures may be the strings being typed. */
export type FormTank = TankFormInput;

/** A size chip: a named cylinder, the *Not specified* answer, or *Other*'s own figures. */
export type SizeChoice = NamedCylinderKey | 'not_specified' | 'other';

/** Whether a cylinder holds a size, typed or written. */
export function hasSize(tank: FormTank): boolean {
  return toFormNumber(tank.sizeL) !== null;
}

/** The named chip a cylinder reads as, from what the form holds (sizes may be typed text). */
export function nameOf(tank: FormTank): NamedCylinderKey | null {
  const material = typeof tank.material === 'string' && tank.material !== '' ? tank.material : null;
  return cylinderName({ sizeL: toFormNumber(tank.sizeL), material: material as Tank['material'] });
}

/** A size no chip names, picked rather than assumed: what *Other*'s rows hold. */
export function isOtherSize(tank: FormTank, sizes: readonly NamedCylinderKey[]): boolean {
  if ((tank.sizeBasis ?? null) !== null || !hasSize(tank)) return false;
  const key = nameOf(tank);
  return key === null || !sizes.includes(key);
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
  /** The back gas's mix carries the ⓘ (#46); an extra cylinder's does not repeat it. */
  info?: boolean;
}

/**
 * **Gas: Air · Nitrox · Trimix**, and the figures the chosen one needs — none for air, O₂ for
 * nitrox, O₂ and He for trimix. The chip is this component's own state, started from the stored
 * mix (`gasKind`), because the mix alone cannot say *Nitrox* while its O₂ is still being typed:
 * an empty O₂ reads as no gas, and a 21 typed on the way to 21.5 would read as air.
 */
export function GasMixField(props: GasMixFieldProps) {
  const { control, index, scheme, onKind, onTyped, carried, cleared, onClear, info } = props;
  const [o2, he] = useWatch({ control, name: [`tanks.${index}.o2Pct`, `tanks.${index}.hePct`] });
  const [kind, setKind] = useState<GasKind | null>(() => gasKind(toFormNumber(o2), toFormNumber(he)));
  // The figure a chip opens is focused once it is on screen, so the diver types the mix at once.
  const inputs = useRef<Partial<Record<'o2Pct' | 'hePct', TextInputInstance | null>>>({});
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
        info={info === true ? 'gas' : undefined}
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

/** Single · Twinset · Sidemount, as #6's drawn tiles. A rig always has an answer, so the chosen
 * tile pressed again changes nothing; a token this build has no tile for is kept and flagged. */
export function RigTiles({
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
export function OtherSizeRows({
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
export function TankFigureField({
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
  inputRef?: (node: TextInputInstance | null) => void;
}) {
  const step = useFocusChainStep(name, true);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <FormField
          ref={(node: TextInputInstance | null) => {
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
          {...step}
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
  focusStart,
  info,
}: {
  control: FormControl;
  index: number;
  label: string;
  /** The back gas's first pressure row carries the ⓘ (#46). */
  info?: boolean;
  units: UnitSystem;
  scheme: ColorScheme;
  spokenAs?: string;
  /** Focus the start pressure as the row appears: a cylinder the diver just added. */
  focusStart?: boolean;
}) {
  const styles = useStyles(scheme);
  const keepInView = useKeepInView();
  const row = useRef<ViewInstance | null>(null);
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
        <FieldLabel label={label} scheme={scheme} info={info === true ? 'pressure' : undefined} />
        <View style={styles.pressurePair}>
          <View style={styles.pressureHalf}>
            <PressureSlot
              control={control}
              name={`tanks.${index}.startBar`}
              label={startLabel}
              scheme={scheme}
              onHold={hold}
              focusOnMount={focusStart}
            />
            <Text style={styles.pressureArrow}>→</Text>
          </View>
          <View style={styles.pressureHalf}>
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
  focusOnMount,
}: {
  control: FormControl;
  name: FieldPath<DiveFormInput>;
  label: string;
  scheme: ColorScheme;
  onHold: (holding: boolean) => void;
  focusOnMount?: boolean;
}) {
  const styles = useStyles(scheme);
  const largeText = useLargeText();
  const { fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInputInstance | null>(null);
  const step = useFocusChainStep(name, true);
  const atEnd = useCaretAtEnd(input);
  useEffect(() => {
    if (focusOnMount === true) input.current?.focus();
    // Once, as the row appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Pressable
          // pressable-parity: focus
          style={styles.pressureSlotBox}
          onPress={() => input.current?.focus()}
          accessible={false}
          tabIndex={-1}
        >
          <TextInput
            ref={(node) => {
              field.ref(node);
              input.current = node;
            }}
            style={[styles.pressureSlot, largeText && pressureSlotAt(fontScale), focused && styles.pressureSlotFocused]}
            value={toInputString(field.value)}
            onChangeText={(text) => field.onChange(typedOn('decimal-pad', text))}
            onFocus={() => {
              setFocused(true);
              atEnd.onFocus();
              step?.onFocus();
              onHold(true);
            }}
            onSelectionChange={({ nativeEvent: { selection } }) => atEnd.onSelectionChange(selection, toInputString(field.value).length)}
            onBlur={() => {
              setFocused(false);
              onHold(false);
              field.onBlur();
            }}
            keyboardType={keysOn('decimal-pad')}
            autoCorrect={false}
            // A drag that begins here is the page's, as in `FormField`.
            rejectResponderTermination={false}
            accessibilityLabel={label}
            selectionColor={styles.formFieldCaret.color}
            cursorColor={styles.formFieldCaret.color}
            returnKeyType={returnKeyOn('decimal-pad', step?.returnKeyType)}
            onSubmitEditing={step?.onSubmitEditing}
            submitBehavior={step === undefined ? undefined : 'submit'}
          />
        </Pressable>
      )}
    />
  );
}
