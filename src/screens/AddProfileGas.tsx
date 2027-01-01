import { Fragment, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { Modal, Pressable, Text, View } from 'react-native';

import { symbolName, type PlatformSymbol } from '../components/symbolName';
import { useSheetCard } from '../components/sheetCard';
import { sameTanks } from '../domain/diveFormSchema';
import {
  addedRole,
  mergedCylinders,
  movePairing,
  offerKey,
  proposePairing,
  settingOffers,
  sidemountPartner,
  type MergeChoices,
  type Pairing,
  type SettingField,
  type SettingOffer,
} from '../domain/import/profileMerge';
import { type Tank } from '../domain/types';
import {
  formatCylinderName,
  formatGasMix,
  formatPressure,
  formatPressureRange,
  formatTankRole,
  formatVolume,
  METADATA_SEPARATOR,
} from '../format/display';
import { type UnitSystem } from '../format/units';
import { t, type TranslationKey } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type Styles } from '../theme/styles';
import { useLargeText } from '../theme/useStyles';

/*
 * **The *Add profile* page's gases** (#25, spec §2 items 5–6, §3, §4; board strips 2–4): which of
 * the dive's cylinders each gas in the file is, what its transmitter measured there, and the
 * settings only set on the watch, offered as two pills. Split from `AddProfileScreen.tsx`, which
 * owns the page, its measured values and the save; this file owns the diver's `MergeChoices` and
 * everything that shows or edits them.
 */

/**
 * The pairing sheet's check on the chosen card (#25, strip 4) — the place picker's glyph for its
 * chosen row, in ink. Exported for `symbolName.test.tsx`'s census.
 */
export const PAIRING_CHOSEN_GLYPH: PlatformSymbol = { ios: 'checkmark', android: 'check' };

const SETTING_FIELDS: readonly SettingField[] = ['size', 'workingBar', 'mix'];

/** What each setting is called on its own — the form's labels for the same three fields. */
const SETTING_LABEL: Record<SettingField, TranslationKey> = {
  size: 'field.size',
  workingBar: 'field.workingPressure',
  mix: 'field.gas',
};

const SKIP: Pairing = { kind: 'skip' };

const present = (part: string | null): part is string => part !== null;
const joined = (parts: (string | null)[]): string => parts.filter(present).join(METADATA_SEPARATOR);

/** Whether the file's gas carried a transmitter: a measured start or end pressure. */
const transmitted = (gas: Tank | undefined): boolean =>
  gas !== undefined && (gas.startBar !== null || gas.endBar !== null);

function samePairing(a: Pairing, b: Pairing | undefined): boolean {
  if (b === undefined || a.kind !== b.kind) return false;
  return a.kind !== 'cylinder' || (b.kind === 'cylinder' && a.index === b.index);
}

// ── The choices ────────────────────────────────────────────────────────────────────────────────

/** The merge's own proposal (spec §4), nothing refused: every offer takes the computer's. */
function proposed(tanks: readonly Tank[], gases: readonly Tank[]): MergeChoices {
  return { pairing: proposePairing(tanks, gases), refused: new Set() };
}

/**
 * Gas `gas` now goes to `to` (`movePairing`: a cylinder another gas held leaves that gas unused).
 * **Every gas whose pairing changed forgets what it refused**: a refusal is keyed by gas and field,
 * so one made against the cylinder a gas left — *keep your 15 l* — would otherwise be read against
 * the one it went to, as *leave the new cylinder empty*.
 */
export function movedChoices(choices: MergeChoices, gas: number, to: Pairing): MergeChoices {
  const pairing = movePairing(choices.pairing, gas, to);
  const refused = new Set(choices.refused);
  pairing.forEach((p, g) => {
    if (samePairing(p, choices.pairing[g])) return;
    for (const field of SETTING_FIELDS) refused.delete(offerKey({ gas: g, field }));
  });
  return { pairing, refused };
}

function withRefusal(choices: MergeChoices, key: string, refuse: boolean): MergeChoices {
  const refused = new Set(choices.refused);
  if (refuse) refused.add(key);
  else refused.delete(key);
  return { ...choices, refused };
}

/**
 * **The diver's choices for this page**, from the merge's proposal. A pairing names cylinders by
 * index, so it is held together with the cylinders it was made against: when the dive's
 * cylinders change under the page (a sync pull — compared by content, never by reference, as
 * `sameTanks` says why), the proposal is made again from the new ones and every refusal is
 * forgotten. A stale index would put a gas on the wrong cylinder; the cost is the diver's edits
 * in that rare case.
 */
export function useMergeChoices(tanks: readonly Tank[], gases: readonly Tank[]) {
  const [held, setHeld] = useState(() => ({ tanks, choices: proposed(tanks, gases) }));
  const current = sameTanks(held.tanks, tanks);
  // React's own pattern for state derived from a prop: set during render, re-rendered at once.
  if (!current) setHeld({ tanks, choices: proposed(tanks, gases) });
  return {
    choices: current ? held.choices : proposed(tanks, gases),
    move: (gas: number, to: Pairing) => setHeld((h) => ({ ...h, choices: movedChoices(h.choices, gas, to) })),
    choose: (key: string, refuse: boolean) => setHeld((h) => ({ ...h, choices: withRefusal(h.choices, key, refuse) })),
  };
}

// ── What the page shows ────────────────────────────────────────────────────────────────────────

/** One gas's row: *Gas 1 · Air*, *transmitter*, → the cylinder; its pressures and the sidemount line. */
export interface PairingRowView {
  gas: number;
  title: string;
  transmitter: boolean;
  target: string;
  /** The measured pressures on the cylinder it goes to, with the diver's under a changed one. */
  pressure: { value: string; yours: string | null } | null;
  /** *Right keeps your pressures, …*: the other side of a sidemount pair the file did not measure. */
  keeps: string | null;
}

/** One offered setting, in words. */
export interface SettingRowView {
  key: string;
  label: string;
  computer: string;
  /** The other pill: the diver's value or the app's assumption; null for *Leave empty*. */
  other: { value: string; source: 'yoursWord' | 'assumed' } | null;
  refused: boolean;
}

export interface GasView {
  pairings: PairingRowView[];
  settings: SettingRowView[];
}

/** *Gas 1 · Air*, or *Gas 2* for a gas with no oxygen figure. */
function gasTitle(gas: Tank | undefined, g: number): string {
  return joined([t('addProfile.gasN', { n: g + 1 }), gas === undefined ? null : formatGasMix(gas.o2Pct, gas.hePct)]);
}

/** How the page names one cylinder (review ruling R7). */
interface CylinderName {
  /** Its role, numbered when nothing else tells two of that role apart: *Deco*, *Stage 2*. */
  role: string;
  /** What else tells it from the others of its role — their mixes, else their sizes; null when its
   * role is its own. */
  by: { kind: 'mix' | 'size'; text: string } | null;
}

/**
 * **What each cylinder is called on the page** (review ruling R7). A role held once is the
 * cylinder's name. A role several cylinders hold adds what tells them apart: their mixes, when
 * every one has a mix and no two read alike; else their sizes on the same terms; else a number in
 * order — so no two rows, labels or announcements read the same (*Deco · EAN50*, *Deco · O₂*).
 *
 * `stored` is each cylinder as the dive stores it (an added one: the file's gas), never what the
 * pills would write, so a name does not change while the diver presses them.
 */
function cylinderNames(roles: readonly (string | null)[], stored: readonly (Tank | undefined)[]): CylinderName[] {
  const words = roles.map((role, index) => formatTankRole(role, index));
  const names: CylinderName[] = words.map((role) => ({ role, by: null }));
  for (const role of new Set(words)) {
    const members = words.flatMap((word, index) => (word === role ? [index] : []));
    if (members.length < 2) continue;
    const apart = (read: (tank: Tank) => string | null): string[] | null => {
      const texts = members.map((index) => {
        const tank = stored[index];
        return tank === undefined ? null : read(tank);
      });
      return texts.every(present) && new Set(texts).size === texts.length ? texts : null;
    };
    const mixes = apart((tank) => formatGasMix(tank.o2Pct, tank.hePct));
    const sizes = mixes === null ? apart((tank) => formatVolume(tank.sizeL)) : null;
    members.forEach((index, k) => {
      const mix = mixes?.[k];
      const size = sizes?.[k];
      if (mix !== undefined) names[index] = { role, by: { kind: 'mix', text: mix } };
      else if (size !== undefined) names[index] = { role, by: { kind: 'size', text: size } };
      else names[index] = { role: `${role} ${k + 1}`, by: null };
    });
  }
  return names;
}

/** A dive cylinder as the pairing row names it: its name and size, *Back gas · 15 l*,
 * *Deco · EAN50 · 7 l*. */
function cylinderLine(name: CylinderName | undefined, tank: Tank | undefined, index: number): string {
  if (tank === undefined || name === undefined) return formatTankRole(null, index);
  return joined([name.role, name.by?.kind === 'mix' ? name.by.text : null, formatVolume(tank.sizeL)]);
}

/** A cylinder's measured pressures once the file is on it, unless they read as the diver's. */
function pressureRow(mine: Tank | undefined, merged: Tank | undefined, units: UnitSystem): PairingRowView['pressure'] {
  if (merged === undefined) return null;
  const value = formatPressureRange(merged.startBar, merged.endBar, units);
  if (value === null) return null;
  const yours = mine === undefined ? null : formatPressureRange(mine.startBar, mine.endBar, units);
  return yours === value ? null : { value, yours };
}

/**
 * Board strip 4, frame 3: one transmitter on a sidemount rig. The pair's other side keeps the
 * diver's pressures when no gas with a transmitter goes to it — said only when it has some. The
 * board's reason, *the file has one transmitter*, is given only when the file has exactly one:
 * with two, the other side keeps them because the diver moved its gas away.
 */
function keepsLine(
  tanks: readonly Tank[],
  gases: readonly Tank[],
  pairing: readonly Pairing[],
  index: number,
  units: UnitSystem,
): string | null {
  const at = sidemountPartner(tanks, index);
  const partner = tanks[at];
  if (partner === undefined) return null;
  if (pairing.some((p, g) => p.kind === 'cylinder' && p.index === at && transmitted(gases[g]))) return null;
  const range = formatPressureRange(partner.startBar, partner.endBar, units);
  if (range === null) return null;
  const said = { cylinder: formatTankRole(partner.role, at), range };
  return gases.filter(transmitted).length === 1
    ? t('addProfile.keepsOneTransmitter', said)
    : t('addProfile.keepsPressures', said);
}

/** A setting's value in the diver's units. `whole` reads an assumed cylinder's offer, which writes
 * the size and the working pressure together (spec §3), as both. */
function settingValue(field: SettingField, tank: Tank, units: UnitSystem, whole = false): string {
  switch (field) {
    case 'size':
      return joined([formatVolume(tank.sizeL), whole ? formatPressure(tank.workingBar, units) : null]);
    case 'workingBar':
      return formatPressure(tank.workingBar, units) ?? '';
    case 'mix':
      return formatGasMix(tank.o2Pct, tank.hePct) ?? '';
  }
}

/**
 * A setting's row label (spec §2 item 6): the setting's own word while the dive will have one
 * cylinder; with several, the cylinder's name first (*Deco · size*, *Deco · EAN50 · size*), and a
 * sidemount pair named for the pair (*Sidemount · size*), since an accepted setting goes to both
 * sides.
 */
function settingLabel(
  field: SettingField,
  cylinder: Tank | undefined,
  name: CylinderName | undefined,
  several: boolean,
): string {
  const own = t(SETTING_LABEL[field]);
  if (!several || cylinder === undefined || name === undefined) return own;
  const word = `${own.charAt(0).toLowerCase()}${own.slice(1)}`;
  if (cylinder.role === 'left' || cylinder.role === 'right') return t('addProfile.sidemount', { field: word });
  return joined([name.role, name.by?.text ?? null, word]);
}

function otherPill(offer: SettingOffer, mine: Tank | undefined, units: UnitSystem): SettingRowView['other'] {
  if (offer.yours === 'empty' || mine === undefined) return null;
  if (offer.yours === 'assumed') {
    return { value: formatCylinderName(mine, units) ?? settingValue('size', mine, units), source: 'assumed' };
  }
  return { value: settingValue(offer.field, mine, units), source: 'yoursWord' };
}

/**
 * **The gas groups in words** (spec §2 items 5–6), or null for a file that names no gas.
 * `tanks` is the dive's cylinders; what they will be, and where each gas's cylinder lands among
 * them, is the merge's own answer (`mergedCylinders`), so the page reads the patch it will write.
 *
 * A setting whose two values read alike in the diver's units is not drawn — the computer's precise
 * figure is still written, as for a measured value (§3). Only a `'value'` offer is ever dropped:
 * taking the computer's over an assumption or into an empty field still changes what is stored.
 *
 * **An addition that would hold nothing is not added** (review ruling R12), so it has no place
 * among the merged cylinders — but its rows stay, its *Leave empty* pills chosen, so the diver can
 * take a setting back. It is named after the cylinders that will be there, with the role
 * `mergedCylinders` would give it, and counted in `several`: the other rows' labels do not change
 * as its last pill is pressed, and no two rows read the same.
 */
export function gasView(
  tanks: readonly Tank[],
  gases: readonly Tank[],
  choices: MergeChoices,
  units: UnitSystem,
): GasView | null {
  if (gases.length === 0) return null;
  const { tanks: merged, at } = mergedCylinders(tanks, gases, choices);
  // Every cylinder the page names: the merged ones, then each addition that will not be made.
  const named: Tank[] = [...merged];
  // Each named cylinder as stored: the dive's own, and for an added one the gas that adds it.
  const stored: (Tank | undefined)[] = merged.map((_, index) => tanks[index]);
  const nameAt = at.map((index, g) => {
    const gas = gases[g];
    if (choices.pairing[g]?.kind !== 'add' || gas === undefined) return index;
    const place = index ?? named.push({ ...gas, role: addedRole(named) }) - 1;
    stored[place] = gas;
    return place;
  });
  const names = cylinderNames(named.map((tank) => tank.role), stored);
  const pairings = gases.map((gas, g): PairingRowView => {
    const p = choices.pairing[g] ?? SKIP;
    const index = at[g] ?? null;
    const transmitter = transmitted(gas);
    const mine = p.kind === 'cylinder' ? tanks[p.index] : undefined;
    return {
      gas: g,
      title: gasTitle(gas, g),
      transmitter,
      target:
        p.kind === 'cylinder'
          ? cylinderLine(names[p.index], mine, p.index)
          : t(p.kind === 'add' ? 'addProfile.addCylinder' : 'addProfile.dontUse'),
      pressure: transmitter && index !== null ? pressureRow(mine, merged[index], units) : null,
      keeps: transmitter && p.kind === 'cylinder' ? keepsLine(tanks, gases, choices.pairing, p.index, units) : null,
    };
  });

  const several = named.length > 1;
  const settings = settingOffers(tanks, gases, choices.pairing).flatMap((offer): SettingRowView[] => {
    const gas = gases[offer.gas];
    const p = choices.pairing[offer.gas];
    const index = nameAt[offer.gas] ?? null;
    if (gas === undefined || p === undefined || index === null) return [];
    const mine = p.kind === 'cylinder' ? tanks[p.index] : undefined;
    const computer = settingValue(offer.field, gas, units, offer.yours === 'assumed');
    const other = otherPill(offer, mine, units);
    if (offer.yours === 'value' && other?.value === computer) return [];
    const key = offerKey(offer);
    return [
      {
        key,
        label: settingLabel(offer.field, named[index], names[index], several),
        computer,
        other,
        refused: choices.refused.has(key),
      },
    ];
  });
  return { pairings, settings };
}

// ── Drawing it ─────────────────────────────────────────────────────────────────────────────────

/**
 * A form row that only reads: the field's name, the computer's value in ink, and under a changed
 * one what the diver had. Announced as one sentence. *Will change*, *Will be filled in* and a
 * cylinder's pressures are all this row.
 */
export function ChangeRow({
  label,
  value,
  yours,
  styles,
}: {
  label: string;
  value: string;
  /** What the diver had; null for a fill. */
  yours: string | null;
  styles: Styles;
}) {
  const under = yours === null ? null : t('addProfile.yours', { value: yours });
  return (
    <View
      style={styles.formField}
      accessible
      accessibilityLabel={t('field.labelValue', { label, value: under === null ? value : `${value}, ${under}` })}
    >
      <View style={styles.formFieldRow}>
        <Text style={styles.formFieldLabel}>{label}</Text>
        <View style={styles.changeValue}>
          <Text style={styles.detailValue}>{value}</Text>
          {under !== null && <Text style={styles.changeValueYours}>{under}</Text>}
        </View>
      </View>
    </View>
  );
}

/** *Gas & cylinders*: a row per gas that opens the pairing sheet, and what was measured under it. */
export function GasGroup({
  rows,
  styles,
  disabled,
  onOpen,
}: {
  rows: PairingRowView[];
  styles: Styles;
  disabled: boolean;
  onOpen: (gas: number) => void;
}) {
  const largeText = useLargeText();
  return (
    <>
      <View style={styles.fillClusterHeader}>
        <Text style={styles.fillClusterTitle}>{t('addProfile.gas')}</Text>
      </View>
      {rows.map((row) => (
        <Fragment key={row.gas}>
          <Pressable
            style={pressedStyle(styles, 'row', styles.pairingRow)}
            onPress={() => onOpen(row.gas)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={t('field.labelValue', { label: row.title, value: row.target })}
            accessibilityState={{ disabled }}
          >
            <View style={styles.pairingGas}>
              <Text style={styles.pairingGasLabel}>{row.title}</Text>
              {row.transmitter && <Text style={styles.pairingTransmitter}>{t('addProfile.transmitter')}</Text>}
            </View>
            <View style={styles.pairingTarget}>
              <Text style={styles.pairingArrow}>→</Text>
              <Text style={styles.pairingTargetText} numberOfLines={largeText ? undefined : 1}>
                {row.target}
              </Text>
            </View>
          </Pressable>
          {row.pressure !== null && (
            <ChangeRow
              label={t('field.pressure')}
              value={row.pressure.value}
              yours={row.pressure.yours}
              styles={styles}
            />
          )}
          {row.keeps !== null && <Text style={styles.addProfileLine}>{row.keeps}</Text>}
        </Fragment>
      ))}
    </>
  );
}

/** *From the computer's settings*: per setting, the computer's pill and the diver's (or *Leave empty*). */
export function SettingsGroup({
  rows,
  styles,
  disabled,
  onChoose,
}: {
  rows: SettingRowView[];
  styles: Styles;
  disabled: boolean;
  /** `refuse`: the diver's pill was pressed; otherwise the computer's. */
  onChoose: (key: string, refuse: boolean) => void;
}) {
  return (
    <>
      <View style={styles.fillClusterHeader}>
        <Text style={styles.fillClusterTitle}>{t('addProfile.settings')}</Text>
      </View>
      <Text style={styles.settingsNote}>{t('addProfile.settingsNote')}</Text>
      {rows.map((row) => (
        <View key={row.key} style={styles.settingRow}>
          <Text style={styles.settingLabel}>{row.label}</Text>
          <View style={styles.settingValues}>
            <ValuePill
              row={row.label}
              value={row.computer}
              source="computer"
              chosen={!row.refused}
              disabled={disabled}
              onPress={() => onChoose(row.key, false)}
              styles={styles}
            />
            <ValuePill
              row={row.label}
              value={row.other?.value ?? t('addProfile.leaveEmpty')}
              source={row.other?.source ?? null}
              chosen={row.refused}
              disabled={disabled}
              onPress={() => onChoose(row.key, true)}
              styles={styles}
            />
          </View>
        </View>
      ))}
    </>
  );
}

/**
 * One pill (`valuePill`): the value — a figure in mono, a word in Archivo — and the small word
 * naming its source; *Leave empty* has none. A `Pressable` at §0.5's 48 around the 36 drawn, which
 * a screen reader hears as a button with the row's label, selected when it is the one chosen.
 */
function ValuePill({
  row,
  value,
  source,
  chosen,
  disabled,
  onPress,
  styles,
}: {
  row: string;
  value: string;
  source: 'computer' | 'yoursWord' | 'assumed' | null;
  chosen: boolean;
  disabled: boolean;
  onPress: () => void;
  styles: Styles;
}) {
  const word = source === null ? null : t(`addProfile.${source}`);
  const face = /\d/.test(value) ? styles.valuePillFigure : styles.valuePillWord;
  return (
    <Pressable
      style={styles.valueTarget}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={t('field.labelValue', { label: row, value: word === null ? value : `${value}, ${word}` })}
      accessibilityState={{ selected: chosen, disabled }}
    >
      {/* Held (#5): the chosen pill is the inverted thing and dims; an unchosen one is `surface`
          already, so it fills `border` as a card does. */}
      {(state) => (
        <View style={pressedStyle(styles, chosen ? 'dim' : 'card', [styles.valuePill, chosen && styles.valuePillChosen])(state)}>
          <Text style={[face, chosen && styles.valuePillInkChosen]}>{value}</Text>
          {word !== null && <Text style={[styles.valuePillSource, chosen && styles.valuePillInkChosen]}>{word}</Text>}
        </View>
      )}
    </Pressable>
  );
}

/** One card of the pairing sheet. */
interface PairingOptionView {
  key: string;
  label: string;
  meta: string | null;
  to: Pairing;
  chosen: boolean;
}

/** What gas `gas` can go to (spec §4): each of the dive's cylinders — role, size and mix, the role
 * numbered when even those are alike (R7) — named with the gas already there; a new cylinder; or
 * nowhere. */
function pairingOptions(tanks: readonly Tank[], pairing: readonly Pairing[], gas: number): PairingOptionView[] {
  const now = pairing[gas] ?? SKIP;
  const names = cylinderNames(tanks.map((tank) => tank.role), tanks);
  const cylinders = tanks.map((tank, index): PairingOptionView => {
    const holder = pairing.findIndex((p) => p.kind === 'cylinder' && p.index === index);
    const role = names[index]?.role ?? formatTankRole(tank.role, index);
    return {
      key: `cylinder-${index}`,
      label: joined([role, formatVolume(tank.sizeL), formatGasMix(tank.o2Pct, tank.hePct)]),
      meta: holder === -1 ? null : t('addProfile.gasHere', { n: holder + 1 }),
      to: { kind: 'cylinder', index },
      chosen: now.kind === 'cylinder' && now.index === index,
    };
  });
  return [
    ...cylinders,
    {
      key: 'add',
      label: t('addProfile.addCylinder'),
      meta: t('addProfile.addCylinderMeta'),
      to: { kind: 'add' },
      chosen: now.kind === 'add',
    },
    {
      key: 'skip',
      label: t('addProfile.dontUse'),
      meta: t('addProfile.dontUseMeta'),
      to: SKIP,
      chosen: now.kind === 'skip',
    },
  ];
}

/**
 * **The pairing sheet** (strip 4, frame 2), in the record sheet's grammar (`RecordActionsSheet`):
 * the scrim closes it, the header names the gas — *Gas 3 · EAN80* *goes to* — and a card per
 * choice, the current one checked; Cancel at the foot. Mounted only while it is up: nothing waits
 * for it to finish leaving, so the record sheet's reason to keep its `Modal` mounted is not this
 * one's.
 */
export function PairingSheet({
  gas,
  tanks,
  gases,
  pairing,
  styles,
  onPick,
  onClose,
}: {
  gas: number;
  tanks: readonly Tank[];
  gases: readonly Tank[];
  pairing: readonly Pairing[];
  styles: Styles;
  onPick: (to: Pairing) => void;
  onClose: () => void;
}) {
  const card = useSheetCard(styles);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        // pressable-parity: scrim
        style={styles.recordSheetScrim}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
      />
      <View style={[styles.recordSheet, card]} accessibilityViewIsModal>
        <View style={styles.recordSheetHeader}>
          <Text style={styles.recordSheetTitle}>{gasTitle(gases[gas], gas)}</Text>
          <Text style={styles.recordSheetMeta} numberOfLines={1}>
            {t('addProfile.goesTo')}
          </Text>
        </View>
        <View style={styles.pairingSheetOptions}>
          {pairingOptions(tanks, pairing, gas).map((option) => (
            <Pressable
              key={option.key}
              style={pressedStyle(styles, 'card', styles.pairingOption)}
              onPress={() => onPick(option.to)}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              accessibilityHint={option.meta ?? undefined}
              accessibilityState={{ selected: option.chosen }}
            >
              <View style={styles.pairingOptionText}>
                <Text style={styles.recordSheetActionLabel}>{option.label}</Text>
                {option.meta !== null && <Text style={styles.recordSheetActionMeta}>{option.meta}</Text>}
              </View>
              <View style={styles.pairingOptionCheck}>
                {option.chosen && (
                  <SymbolView
                    name={symbolName(PAIRING_CHOSEN_GLYPH)}
                    size={18}
                    tintColor={styles.pairingOptionInk.color}
                  />
                )}
              </View>
            </Pressable>
          ))}
        </View>
        <Pressable
          style={pressedStyle(styles, 'card', styles.recordSheetCancel)}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.cancel')}
        >
          <Text style={styles.recordSheetCancelLabel}>{t('common.cancel')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
