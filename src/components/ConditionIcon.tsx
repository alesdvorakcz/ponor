import { type ReactNode } from 'react';
import { type ColorValue } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { gearTypeOf } from '../domain/gear';
import {
  CONDITION_SCALE_VALUES,
  CONFIGURATION_VALUES,
  ENTRY_VALUES,
  SITE_TYPE_VALUES,
  SUIT_VALUES,
  VISIBILITY_VALUES,
  WATER_BODY_VALUES,
  WEATHER_VALUES,
} from '../domain/types';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { CONDITION_ICONS, type ConditionIconName, type IconElement } from './icons/conditionIconData';

export type { ConditionIconName } from './icons/conditionIconData';

/** The main stroke and the finer one, in the 40-unit grid's own units (DESIGN.md §0.6). */
const LINE_WIDTH = 2;
const DETAIL_WIDTH = 1.35;

/** A dash pattern divided by the scale it is drawn at, so the dashes keep their length too. */
function scaledDash(dash: string | undefined, scale: number): string | undefined {
  if (dash === undefined) return undefined;
  return dash
    .split(/\s+/)
    .map((part) => String(Number(part) / scale))
    .join(' ');
}

function draw(elements: IconElement[], ink: ColorValue, ground: ColorValue, scale: number): ReactNode[] {
  return elements.map((element, index) => {
    switch (element.role) {
      case 'line':
      case 'detail':
        return (
          <Path
            key={index}
            d={element.d}
            fill="none"
            stroke={ink}
            strokeWidth={(element.role === 'line' ? LINE_WIDTH : DETAIL_WIDTH) / scale}
            strokeDasharray={scaledDash(element.dash, scale)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'knock':
        return <Path key={index} d={element.d} fill={ground} />;
      case 'dot':
        return <Circle key={index} cx={element.cx} cy={element.cy} r={element.r} fill={ink} />;
      case 'group':
        return (
          <G key={index} transform={element.transform}>
            {draw(element.children, ink, ground, scale * element.scale)}
          </G>
        );
    }
  });
}

export interface ConditionIconProps {
  name: ConditionIconName;
  /** The ink of the label beside it, handed in by whoever knows whether the tile is chosen (§0.6). */
  ink: ColorValue;
  /**
   * The colour the icon sits on. A knock is filled with it so lines behind a shape disappear, which
   * is why a chosen (inverted) tile has to pass its own ground here, not the screen's.
   */
  ground: ColorValue;
  /** Points on screen; the drawing is always the 40-unit grid scaled to it. */
  size?: number;
}

/**
 * One of Ponor's own drawn icons (issue #6): the data in `icons/conditionIconData.ts`, painted by
 * role. **This is the only place stroke widths, caps and knocks are decided**, so a drawing can never
 * come out in a different hand from its neighbours.
 *
 * Decorative to a screen reader by construction: §0.6 makes an icon a supplement to its label, so
 * whatever draws it also draws the word, and the word is what is announced.
 */
export function ConditionIcon({ name, ink, ground, size = 40 }: ConditionIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {draw(CONDITION_ICONS[name], ink, ground, 1)}
    </Svg>
  );
}

/**
 * **The figure glyph that leads a depth row's label** (issue #6), on the dive form and the dive
 * detail alike: which depth a coloured number is, said with a drawing as well as a word. Never a
 * curve (§0.4) — the figure is a mark for the field, not a profile.
 *
 * One owner of its size (`figureGlyph`, theme/styles.ts), its ink (the rows' label ink — never the
 * depth band's, which belongs to the figure it labels, §0.1) and its ground (the screen it sits on),
 * so the four depth rows cannot drift apart (PR #66 review). The dive detail's altitude row (#63)
 * wears the same glyph, so it takes the same owner — and so do the site page's *Conditions* rows
 * (#93), which lead *Visibility* and *Current* with the field icons the condition set already draws
 * (`visibility`, `current`, `current.none`) beside the thermometer and the calendar.
 */
export function FigureGlyph({
  figure,
  scheme,
}: {
  figure: 'maxDepth' | 'avgDepth' | 'altitude' | 'waterTemp' | 'months' | 'visibility' | 'current' | 'current.none';
  scheme: ColorScheme;
}) {
  const styles = makeStyles(scheme);
  const name: ConditionIconName =
    figure === 'visibility' || figure === 'current' || figure === 'current.none' ? figure : `figure.${figure}`;
  return (
    <ConditionIcon
      name={name}
      ink={styles.figureGlyph.color as ColorValue}
      ground={styles.screen.backgroundColor as ColorValue}
      size={styles.figureGlyph.width}
    />
  );
}

/**
 * The site page's three mark glyphs (#93): *unclear*, *prohibited* and *sensitive*, drawn as the
 * board draws them — a ring and one inner sign on a 22-unit grid, stroked 1.6 in the ink (`fg`).
 * Not in the 40-unit icon data: that grid's 2.0 line would redraw them heavier than the board.
 * Size and ink are `markGlyph`'s (theme/styles.ts).
 */
export function MarkGlyph({ mark, scheme }: { mark: 'unclear' | 'prohibited' | 'sensitive'; scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  const ink = styles.markGlyph.color as ColorValue;
  const stroke = { fill: 'none', stroke: ink, strokeWidth: 1.6, strokeLinecap: 'round' } as const;
  return (
    <Svg
      width={styles.markGlyph.width}
      height={styles.markGlyph.height}
      viewBox="0 0 22 22"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Circle cx={11} cy={11} r={9} fill="none" stroke={ink} strokeWidth={1.6} />
      {mark === 'unclear' ? (
        <>
          <Path d="M8.3 8.6 C8.3 6.9 9.5 6 11 6 C12.6 6 13.7 7 13.7 8.4 C13.7 10.2 11 10.4 11 12.4" {...stroke} />
          <Circle cx={11} cy={15.6} r={1.1} fill={ink} />
        </>
      ) : mark === 'prohibited' ? (
        <Path d="M4.8 4.8 L17.2 17.2" {...stroke} />
      ) : (
        <>
          <Path d="M11 10 V15.5" {...stroke} />
          <Circle cx={11} cy={6.8} r={1.1} fill={ink} />
        </>
      )}
    </Svg>
  );
}

/** The two depth rows' glyph — `FigureGlyph` under the names the form and the detail already use. */
export function DepthGlyph({ depth, scheme }: { depth: 'max' | 'avg'; scheme: ColorScheme }) {
  return <FigureGlyph figure={depth === 'max' ? 'maxDepth' : 'avgDepth'} scheme={scheme} />;
}

/**
 * A gear item's drawing at the row size (`settingsGearIcon`, or `settingsGearIconRetired` for a retired
 * item, theme/styles.ts), for Settings' *My gear* list: `FigureGlyph`'s shape, so one owner decides its
 * size, its ink and its ground.
 */
export function GearGlyph({ type, scheme, retired = false }: { type: string | null; scheme: ColorScheme; retired?: boolean }) {
  const styles = makeStyles(scheme);
  const icon = retired ? styles.settingsGearIconRetired : styles.settingsGearIcon;
  return (
    <ConditionIcon
      name={gearIcon(type)}
      ink={icon.color as ColorValue}
      ground={styles.screen.backgroundColor as ColorValue}
      size={icon.width}
    />
  );
}

export type IconField = 'entry' | 'waterBody' | 'weather' | 'waves' | 'visibility' | 'current' | 'surge' | 'configuration' | 'suit' | 'siteType' | 'feature';

/**
 * The `icon` render prop a tile row hands `OptionChips` or `TokenChips`: each option's drawing in
 * the ink and on the ground that tile wears, or nothing for a words-only value. One owner, so the
 * dive form and the site page cannot wire a field to a different rule.
 */
export function drawnIcon(field: IconField) {
  return function DrawnIcon(option: string | number, ink: ColorValue, ground: ColorValue): ReactNode {
    const name = conditionIconFor(field, option);
    return name === null ? null : <ConditionIcon name={name} ink={ink} ground={ground} />;
  };
}

/**
 * **Which values have a drawing, and which one** (DESIGN.md §0.6's table).
 *
 * `null` is an answer, not a gap: entry *other* and suit *none* are words by design (no shape to
 * draw), and a token this build does not know (a newer client's value, §10's store-and-flag) or a
 * scale level out of range has no drawing either. Every caller shows the word whatever this says.
 *
 * Visibility, current and surge have **one icon for the field**, the level in words, with the dashed
 * *None* for current and surge: the departure §10 records.
 */
export function conditionIconFor(field: IconField, value: string | number | null | undefined): ConditionIconName | null {
  if (value === null || value === undefined) return null;
  const is = (values: readonly (string | number)[]) => values.includes(value);
  switch (field) {
    case 'entry':
      return is(ENTRY_VALUES) && value !== 'other' ? (`entry.${value}` as ConditionIconName) : null;
    case 'suit':
      return is(SUIT_VALUES) && value !== 'none' ? (`suit.${value}` as ConditionIconName) : null;
    case 'waterBody':
      return is(WATER_BODY_VALUES) ? (`waterBody.${value}` as ConditionIconName) : null;
    case 'weather':
      return is(WEATHER_VALUES) ? (`weather.${value}` as ConditionIconName) : null;
    case 'configuration':
      return is(CONFIGURATION_VALUES) ? (`configuration.${value}` as ConditionIconName) : null;
    case 'siteType':
      return is(SITE_TYPE_VALUES) ? (`siteType.${value}` as ConditionIconName) : null;
    case 'feature':
      if (value === 'night' || value === 'training') return value;
      return is(SITE_TYPE_VALUES) ? (`siteType.${value}` as ConditionIconName) : null;
    case 'waves':
      return is(CONDITION_SCALE_VALUES) ? (`waves.${value}` as ConditionIconName) : null;
    case 'visibility':
      return is(VISIBILITY_VALUES) ? 'visibility' : null;
    case 'current':
    case 'surge':
      if (!is(CONDITION_SCALE_VALUES)) return null;
      return value === 0 ? `${field}.none` : field;
  }
}

/** The drawing for a piece of gear: its type's, and `gear.other` for a type this build does not know (#58). */
export function gearIcon(type: string | null): ConditionIconName {
  return `gear.${gearTypeOf({ type })}`;
}
