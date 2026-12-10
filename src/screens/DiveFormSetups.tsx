import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { FieldPath, UseFormGetValues, UseFormSetValue } from 'react-hook-form';

import {
  TANK_FIELDS,
  toDisplayTank,
  toStoredTanks,
  type DiveFormInput,
  type TankFormInput,
} from '../domain/diveFormSchema';
import { TANK_PRESSURE_FIELDS } from '../domain/carryOver';
import { blankBackGas, withBackGas } from '../domain/cylinders';
import { applySetup, offeredSetups, rankSetups, type Setup } from '../domain/setups';
import type { Dive, Tank } from '../domain/types';
import { formatSetup } from '../format/display';
import type { UnitSystem } from '../format/units';
import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { makeStyles } from '../theme/styles';
import type { ColorScheme } from '../theme/tokens';
import type { CarryOverControls } from './DiveFormScreen';

/*
 * **Recent setups** (#44): the cylinder-and-gas sets from the diver's own logged dives, most used
 * first, as a chip row at the top of *Gas & cylinders*. One tap fills the cylinders and the gas
 * and never the pressures: a typed pressure stays on the cylinder of the same role.
 */

/** The fields a tap rewrites on a cylinder: everything that describes it, never its pressures. */
const WRITTEN_FIELDS: readonly string[] = [...TANK_FIELDS, 'role', 'sizeBasis'].filter(
  (field) => !(TANK_PRESSURE_FIELDS as readonly string[]).includes(field),
);

export interface RecentSetupChipsProps {
  dives: readonly Dive[];
  /** The form's cylinders as it holds them now (the diver's units). */
  tanks: readonly TankFormInput[];
  setValue: UseFormSetValue<DiveFormInput>;
  getValues: UseFormGetValues<DiveFormInput>;
  units: UnitSystem;
  scheme: ColorScheme;
  carryOver: CarryOverControls;
  /** Which back gas a setup with none is given: air on a new dive, nothing said on an edit. */
  mode: 'create' | 'edit';
}

export function RecentSetupChips(props: RecentSetupChipsProps) {
  const { dives, tanks, setValue, getValues, units, scheme, carryOver, mode } = props;
  const styles = makeStyles(scheme);
  // Every dive is read once per dive list, not once per keystroke; only the form's own setup,
  // which the offer leaves out, follows what is typed.
  const ranked = useMemo(() => rankSetups(dives), [dives]);
  const setups = offeredSetups(ranked, toStoredTanks(tanks as DiveFormInput['tanks'], units));
  if (setups.length === 0) return null;

  const apply = (setup: Setup) => {
    // The setup rule reads cylinders as the database holds them, in SI — an assumed AL80 it keeps
    // must be 207 bar, not the form's psi figure, which the conversion below would turn a second
    // time (review of #89). Only the pressures stay as typed: a tap never touches them, and they
    // go back into the fields exactly as they came out.
    const raw = (getValues('tanks') ?? []) as NonNullable<DiveFormInput['tanks']>;
    const before: Tank[] = toStoredTanks(raw, units).map((tank, index) => ({
      ...tank,
      startBar: (raw[index]?.startBar ?? null) as Tank['startBar'],
      endBar: (raw[index]?.endBar ?? null) as Tank['endBar'],
    }));
    // A setup learned from a dive stored with no back gas (only a deco) is given one first, as
    // every seed is (R13): the group is drawn from the back gas, and the back gas's typed
    // pressures then stay on it like any other.
    const tanks = withBackGas(setup.tanks, blankBackGas(mode));
    const applied = applySetup(before, { ...setup, tanks });
    // Pressures stay as the diver typed them (their units); the rest is the setup's, converted.
    const written = applied.map((tank) => {
      const shown = toDisplayTank({ ...tank, startBar: null, endBar: null }, units);
      return { ...shown, startBar: tank.startBar, endBar: tank.endBar } as TankFormInput;
    });
    setValue('tanks', written, { shouldDirty: true });
    // A cylinder the setup replaced takes its carried marks with it; what the tap wrote did not
    // come from the last dive any more (§0.6: overwriting is just typing).
    if (before.length > applied.length) {
      const removed = before.map((_tank, index) => index).slice(applied.length);
      carryOver.onTanksMoved({ removed });
    }
    applied.forEach((_tank, index) => {
      for (const field of WRITTEN_FIELDS) {
        carryOver.onDrop(`tanks.${index}.${field}` as FieldPath<DiveFormInput>);
      }
    });
  };

  const label = t('form.recentSetups');
  return (
    <View style={styles.formField}>
      <Text style={styles.formFieldLabel}>{label}</Text>
      <View style={styles.formChipRow}>
        {setups.map((setup) => {
          const text = formatSetup(setup, units);
          return (
            <Pressable
              key={setup.key}
              style={pressedStyle(styles, 'card', styles.formChip)}
              onPress={() => apply(setup)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${text}`}
            >
              <Text style={styles.formChipText}>{text}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
