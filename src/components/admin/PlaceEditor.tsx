import { useMemo, useState, type ReactElement } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';

import type { NearbyPlace } from '../../cloud/admin';
import { ALT_NAMES_MAX, DESCRIPTION_CAP, ONE_LINE_CAP } from '../../domain/catalogueCaps';
import { toFormNumber } from '../../domain/diveFormSchema';
import type { MapPoint } from '../../domain/mapSites';
import type { PlaceKind } from '../../domain/placePicker';
import { fieldsUnlike, placeFieldKey, SUGGESTIBLE_WIRE_NAMES } from '../../domain/suggestion';
import {
  AGENCY_VALUES,
  ENTRY_VALUES,
  SALINITY_VALUES,
  SERVICE_VALUES,
  SITE_TYPE_VALUES,
  SUITABLE_FOR_VALUES,
  WATER_BODY_VALUES,
  type DiveSite,
} from '../../domain/types';
import { wordsOf } from '../../domain/words';
import {
  countryName,
  formatCoordinates,
  formatPlaceToken,
  formatSalinity,
  formatSuitableFor,
  formatWaterBody,
  NO_FIGURE,
} from '../../format/display';
import { parseAltitudeMetres, unitLabel } from '../../format/units';
import { t, useT, type TranslationKey } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { drawnIcon } from '../ConditionIcon';
import { FormField } from '../FormField';
import { OptionChips } from '../OptionChips';
import { TokenChips } from '../TokenChips';
import { type CompareCell, nowCell } from '../../format/adminFormat';
import { AdminMap, neighbourMarks } from './AdminMap';
import { CompareCellView } from './AdminRows';
import { PlacingPane } from './PlacingPane';

/**
 * **The place editor** (#56): every suggestible field of a site or a centre, drawn with the phone's own
 * field components over a plain object of the server's wire names — the phone's `PlaceForm` is tied to
 * the local database, so only its pure parts are reused. Saving hands back **only what changed**
 * (`fieldsUnlike`, the one rule of "the same value"):
 *
 * - a field emptied goes as `null` (a set emptied too: the server turns that into `[]`);
 * - **the position goes as a pair or not at all, and is never cleared** — the editor has no control that
 *   could clear it (the server refuses a removed position, `22023`);
 * - **the country is a code in a text field**, its name beside it: the browser cannot look one up from a
 *   position (`platform/geocode.ts`), so moving the pin never sends `country`, only an edit of the field;
 * - depth and altitude are typed in metres, the admin area's one unit system (`FieldRows` draws them so);
 * - a name is never emptied: Save stays shut while it is blank;
 * - a key in `values` this build has no control for is shown as raw text and never sent.
 */

type Draft = Record<string, unknown>;

/** The ones typed as a figure: depth, altitude, the year a wreck sank. */
const FIGURE_FIELDS: ReadonlySet<string> = new Set(['max_depth_m', 'altitude_m', 'wreck_sunk_year']);
const SET_FIELDS: ReadonlySet<string> = new Set(['entry', 'site_types', 'services', 'agencies']);
const CHOICE_FIELDS: ReadonlySet<string> = new Set(['water_body', 'salinity', 'suitable_for']);

/** What the control starts on for a stored value: text as text, a figure as typed, a set as its words. */
function toDraft(wire: string, value: unknown): unknown {
  if (wire === 'alt_names' || SET_FIELDS.has(wire)) return wordsOf(value);
  if (FIGURE_FIELDS.has(wire)) return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  if (CHOICE_FIELDS.has(wire)) return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  return typeof value === 'string' ? value : '';
}

/** What a control's value is as the server holds it, or `undefined` for a figure that does not read. */
function toWire(wire: string, draft: unknown): unknown {
  if (wire === 'alt_names' || SET_FIELDS.has(wire)) {
    const words = wordsOf(draft);
    return words.length === 0 ? null : words;
  }
  if (CHOICE_FIELDS.has(wire)) return typeof draft === 'string' && draft !== '' ? draft : null;
  const text = typeof draft === 'string' ? draft.trim() : '';
  if (text === '') return null;
  if (wire === 'max_depth_m') {
    const metres = toFormNumber(text);
    return metres === null || metres < 0 ? undefined : metres;
  }
  if (wire === 'altitude_m') return parseAltitudeMetres(text, 'metric') ?? undefined;
  if (wire === 'wreck_sunk_year') return /^\d{1,4}$/.test(text) ? Number(text) : undefined;
  return text;
}

/** The suggestible fields of a place's row, by wire name — the part of a `fields` object this editor edits. */
export function suggestibleOf(kind: PlaceKind, fields: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const wire of SUGGESTIBLE_WIRE_NAMES[kind]) if (Object.hasOwn(fields, wire)) out[wire] = fields[wire];
  return out;
}

const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** A server value drawn as text, for a key the build has no control for. */
const nowRaw = (value: unknown): string | null => (value === null || value === undefined ? null : rawText(value));

function rawText(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value) ?? '';
}

export function PlaceEditor({
  kind,
  values,
  onSave,
  onCancel,
  saveLabel,
  busy,
  line,
  nearby = [],
  only,
  compareWith,
}: {
  kind: PlaceKind;
  /** The place's fields under the server's wire names, as `sync_site` renders them. */
  values: Record<string, unknown>;
  /** Only the wire names the admin changed. */
  onSave: (changed: Record<string, unknown>) => void;
  onCancel: () => void;
  saveLabel: string;
  busy: boolean;
  /** A quiet line beside the buttons (*Phones take it on their next sync.*). */
  line?: string;
  /** The place's neighbours, for the map card and the placing pane. */
  nearby?: readonly NearbyPlace[];
  /** Wire names: controls only for these, and `onSave` sends only these (a suggestion's own keys). `latitude`/`longitude` stand for the position. */
  only?: readonly string[];
  /** With `only`: the place's values now, drawn read-only beside each control as *Field · Now · Yours*. */
  compareWith?: Record<string, unknown>;
}) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const wires = useMemo(
    () =>
      SUGGESTIBLE_WIRE_NAMES[kind].filter(
        (wire) => wire !== 'latitude' && wire !== 'longitude' && (only === undefined || only.includes(wire)),
      ),
    [kind, only],
  );
  const showsPosition = only === undefined || only.includes('latitude') || only.includes('longitude');
  // The values the editor opened on, once: a refetch under an open editor must not move what it measures against.
  const [opened] = useState(values);
  const [draft, setDraft] = useState<Draft>(() => Object.fromEntries(wires.map((wire) => [wire, toDraft(wire, values[wire])])));
  const [position, setPosition] = useState<MapPoint | null>(() => {
    const latitude = numberOf(values.latitude);
    const longitude = numberOf(values.longitude);
    return latitude === null || longitude === null ? null : { latitude, longitude };
  });
  const [placing, setPlacing] = useState(false);
  const marks = useMemo(() => neighbourMarks(kind, nearby), [kind, nearby]);

  const set = (wire: string, value: unknown) => setDraft((was) => ({ ...was, [wire]: value }));
  const text = (wire: string) => (typeof draft[wire] === 'string' ? (draft[wire] as string) : '');
  const words = (wire: string) => (Array.isArray(draft[wire]) ? (draft[wire] as string[]) : []);

  // What the edited form says, and what the opening values said by the same reading, side by side.
  const edited: Record<string, unknown> = {};
  const was: Record<string, unknown> = {};
  let invalid = false;
  for (const wire of wires) {
    const next = toWire(wire, draft[wire]);
    if (next === undefined) {
      invalid = true;
      continue;
    }
    edited[wire] = next;
    was[placeFieldKey(kind, wire)] = toWire(wire, toDraft(wire, opened[wire])) ?? null;
  }
  if (wires.includes('name') && toWire('name', draft.name) === null) invalid = true;
  if (position !== null && showsPosition) {
    edited.latitude = position.latitude;
    edited.longitude = position.longitude;
  }
  was.latitude = numberOf(opened.latitude);
  was.longitude = numberOf(opened.longitude);
  const changed = fieldsUnlike(kind, edited, was as unknown as DiveSite);
  const canSave = !busy && !invalid && Object.keys(changed).length > 0;

  const unknown = Object.keys(values).filter(
    (key) => !SUGGESTIBLE_WIRE_NAMES[kind].includes(key) && (only === undefined || only.includes(key)),
  );

  if (placing) {
    const start = position ?? marks[0]?.point ?? null;
    if (start !== null) {
      return (
        <PlacingPane
          point={start}
          nearby={marks}
          onUse={(point) => {
            setPosition(point);
            setPlacing(false);
          }}
          onCancel={() => setPlacing(false)}
        />
      );
    }
  }

  const label = (wire: string) => t(`admin.field.${wire}` as TranslationKey);
  const row = (...cells: ReactElement[]) => (
    <View style={styles.adminEditorRow} key={cells.map((cell) => cell.key).join('+')}>
      {cells.map((cell) => (
        <View style={styles.adminEditorCell} key={cell.key}>
          {cell}
        </View>
      ))}
    </View>
  );
  const line_ = (wire: string, extra: Partial<React.ComponentProps<typeof FormField>> = {}) => (
    <FormField
      key={wire}
      label={label(wire)}
      value={text(wire)}
      onChange={(next) => set(wire, next)}
      scheme={scheme}
      autoCorrect={false}
      spellCheck={false}
      emptyWord={null}
      editable={!busy}
      maxLength={ONE_LINE_CAP}
      {...extra}
    />
  );
  const figure = (wire: string, keyboardType: 'decimal-pad' | 'numbers-and-punctuation' | 'number-pad', unit?: string) =>
    line_(wire, { keyboardType, mono: true, unit, maxLength: undefined });

  const country = (
    <View key="country">
      {line_('country', { onChange: (next) => set('country', next.toUpperCase()), maxLength: 2, placeholder: t('admin.editor.countryHint') })}
      {countryName(text('country')) !== null && <Text style={styles.adminNoteLabel}>{countryName(text('country'))}</Text>}
    </View>
  );

  const move = (inline: boolean) =>
    (position !== null || marks.length > 0) && (
      <Pressable
        key="move"
        style={pressedStyle(styles, 'pill', inline ? styles.secondaryAction : styles.adminEditorMove)}
        onPress={() => setPlacing(true)}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={t('admin.editor.movePin')}
      >
        <Text style={inline ? styles.secondaryActionLabel : styles.adminEditorMoveLabel}>{t('admin.editor.movePin')}</Text>
      </Pressable>
    );

  /** One fixed-choice field: the stored word, a press that picks it or, held, clears it. A word this build
   * does not offer stays what the field holds until the admin picks another (store and flag). */
  function choice<T extends string>(
    wire: string,
    options: readonly T[],
    displayLabel: (option: T) => string,
    extra: { layout?: 'tiles'; icon?: ReturnType<typeof drawnIcon> } = {},
  ) {
    const held = draft[wire];
    return (
      <OptionChips<T>
        key={wire}
        label={label(wire)}
        value={typeof held === 'string' ? (held as T) : null}
        options={options}
        displayLabel={displayLabel}
        onChange={(chosen) => set(wire, chosen === '' ? null : chosen)}
        scheme={scheme}
        disabled={busy}
        {...extra}
      />
    );
  }

  const tokens = (wire: 'entry' | 'site_types' | 'services' | 'agencies') => {
    const group = wire === 'site_types' ? 'siteTypes' : wire;
    const options = { entry: ENTRY_VALUES, site_types: SITE_TYPE_VALUES, services: SERVICE_VALUES, agencies: AGENCY_VALUES }[wire];
    return (
      <TokenChips
        key={wire}
        label={label(wire)}
        values={words(wire)}
        options={options}
        displayLabel={(option) => formatPlaceToken(group, option)}
        onChange={(next) => set(wire, next)}
        scheme={scheme}
        disabled={busy}
        {...(wire === 'entry' || wire === 'site_types' ? { layout: 'tiles' as const, icon: drawnIcon(wire === 'entry' ? 'entry' : 'siteType') } : {})}
      />
    );
  };

  const otherNames = (
    <View key="alt_names">
      {words('alt_names').map((other, index) => (
        <FormField
          key={index}
          label={label('alt_names')}
          value={other}
          onChange={(next) => set('alt_names', words('alt_names').map((name, at) => (at === index ? next : name)))}
          scheme={scheme}
          autoCorrect={false}
          spellCheck={false}
          emptyWord={null}
          editable={!busy}
          maxLength={ONE_LINE_CAP}
        />
      ))}
      {words('alt_names').length < ALT_NAMES_MAX && (
        <Pressable
          style={pressedStyle(styles, 'pill', styles.secondaryAction)}
          onPress={() => set('alt_names', [...words('alt_names'), ''])}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={t('admin.editor.addName')}
        >
          <Text style={styles.secondaryActionLabel}>{t('admin.editor.addName')}</Text>
        </Pressable>
      )}
    </View>
  );

  const description = (
    <FormField
      key="description"
      label={label('description')}
      value={text('description')}
      onChange={(next) => set('description', next)}
      scheme={scheme}
      multiline
      emptyWord={null}
      editable={!busy}
      maxLength={DESCRIPTION_CAP}
    />
  );

  const buttons = (
    <View style={styles.adminPlacingActions}>
      <Pressable
        style={pressedStyle(styles, 'pill', styles.action)}
        onPress={() => onSave(changed)}
        disabled={!canSave}
        accessibilityRole="button"
        accessibilityLabel={saveLabel}
        accessibilityState={{ disabled: !canSave }}
      >
        <Text style={styles.actionLabel}>{saveLabel}</Text>
      </Pressable>
      <Pressable
        style={pressedStyle(styles, 'pill', styles.secondaryAction)}
        onPress={onCancel}
        accessibilityRole="button"
        accessibilityLabel={t('admin.dialog.cancel')}
      >
        <Text style={styles.secondaryActionLabel}>{t('admin.dialog.cancel')}</Text>
      </Pressable>
      <View style={{ flex: 1 }} />
      {line !== undefined && <Text style={styles.adminHeadLine}>{line}</Text>}
    </View>
  );

  if (only !== undefined) {
    const controls: Record<string, ReactElement> = {
      name: line_('name'),
      country,
      max_depth_m: figure('max_depth_m', 'decimal-pad', unitLabel('depth', 'metric')),
      altitude_m: figure('altitude_m', 'numbers-and-punctuation', unitLabel('altitude', 'metric')),
      water_body: choice('water_body', WATER_BODY_VALUES, (option) => formatWaterBody(option) ?? option, { layout: 'tiles', icon: drawnIcon('waterBody') }),
      salinity: choice('salinity', SALINITY_VALUES, (option) => formatSalinity(option) ?? option),
      entry: tokens('entry'),
      site_types: tokens('site_types'),
      suitable_for: choice('suitable_for', SUITABLE_FOR_VALUES, (option) => formatSuitableFor(option) ?? option),
      wreck_name: line_('wreck_name'),
      wreck_sunk_year: figure('wreck_sunk_year', 'number-pad'),
      alt_names: otherNames,
      description,
      address: line_('address'),
      opening_hours: line_('opening_hours'),
      website: line_('website', { keyboardType: 'url', autoCapitalize: 'none' }),
      email: line_('email', { keyboardType: 'email-address', autoCapitalize: 'none' }),
      phone: line_('phone', { keyboardType: 'phone-pad' }),
      services: tokens('services'),
      agencies: tokens('agencies'),
    };
    const was_ = compareWith ?? {};
    const nowOf = (wire: string) => nowCell(kind, wire, was_);
    const compareRow = (key: string, rowLabel: string, now: CompareCell, yours: ReactElement) => (
      <View key={key} style={styles.adminFieldRow}>
        <Text style={styles.adminFieldLabel}>{rowLabel}</Text>
        <CompareCellView cell={now} muted />
        <View style={{ flex: 1 }}>{yours}</View>
      </View>
    );
    return (
      <View style={{ gap: 14 }}>
        <View style={styles.adminCompareHead}>
          <Text style={styles.adminCompareHeadFirst}>{t('admin.suggestion.field')}</Text>
          <Text style={styles.adminCompareHeadCell}>{t('admin.suggestion.now')}</Text>
          <Text style={styles.adminCompareHeadCell}>{t('admin.suggestion.yours')}</Text>
        </View>
        {wires.map((wire) => compareRow(wire, label(wire), nowOf(wire), controls[wire] ?? <View />))}
        {showsPosition &&
          compareRow(
            'position',
            label('position'),
            nowOf('position'),
            <View style={{ gap: 8 }}>
              <Text style={styles.adminFieldMono}>
                {formatCoordinates(position?.latitude ?? null, position?.longitude ?? null) ?? NO_FIGURE}
              </Text>
              {position !== null && (
                <View style={styles.adminEditorMapCard}>
                  <AdminMap kind={kind} pin={position} nearby={nearby} />
                  {move(false)}
                </View>
              )}
              {position === null && move(true)}
            </View>,
          )}
        {unknown.map((key) =>
          compareRow(key, key, { text: nowRaw(was_[key]) }, <Text style={styles.adminFieldValue}>{rawText(values[key])}</Text>),
        )}
        {buttons}
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {showsPosition && position !== null && (
        <View style={styles.adminEditorMapCard}>
          <AdminMap kind={kind} pin={position} nearby={nearby} />
          {move(false)}
        </View>
      )}
      <View style={styles.adminEditorPosition}>
        <Text style={styles.adminFieldLabel}>{label('position')}</Text>
        <Text style={styles.adminFieldMono}>{formatCoordinates(position?.latitude ?? null, position?.longitude ?? null) ?? NO_FIGURE}</Text>
        {position === null && move(true)}
      </View>
      {kind === 'site' ? (
        <>
          {row(line_('name'), country)}
          {row(figure('max_depth_m', 'decimal-pad', unitLabel('depth', 'metric')), figure('altitude_m', 'numbers-and-punctuation', unitLabel('altitude', 'metric')))}
          {choice('water_body', WATER_BODY_VALUES, (option) => formatWaterBody(option) ?? option, { layout: 'tiles', icon: drawnIcon('waterBody') })}
          {choice('salinity', SALINITY_VALUES, (option) => formatSalinity(option) ?? option)}
          {tokens('entry')}
          {tokens('site_types')}
          {choice('suitable_for', SUITABLE_FOR_VALUES, (option) => formatSuitableFor(option) ?? option)}
          {row(line_('wreck_name'), figure('wreck_sunk_year', 'number-pad'))}
          {otherNames}
        </>
      ) : (
        <>
          {row(line_('name'), country)}
          {row(line_('address'), line_('opening_hours'))}
          {row(line_('website', { keyboardType: 'url', autoCapitalize: 'none' }), line_('email', { keyboardType: 'email-address', autoCapitalize: 'none' }))}
          {row(line_('phone', { keyboardType: 'phone-pad' }))}
          {tokens('services')}
          {tokens('agencies')}
        </>
      )}
      {description}
      {unknown.map((key) => (
        <View key={key} style={styles.adminEditorRaw}>
          <Text style={styles.adminFieldLabel}>{key}</Text>
          <Text style={styles.adminFieldValue}>{rawText(values[key])}</Text>
        </View>
      ))}
      {buttons}
    </View>
  );
}
