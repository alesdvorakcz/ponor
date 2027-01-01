import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { type Styles } from './styles';

/**
 * **From this many times the ordinary text size a row puts its value under its label** (#200; DESIGN.md
 * §0.6). It stands between the largest of iOS's seven ordinary sizes (1.353) and the first of its five
 * accessibility sizes (1.786), and under Android's 1.5: measured over 24 rows in both languages, no value
 * breaks a word at an ordinary size, and from the first accessibility size on some do. A browser never
 * gets here: react-native-web says 1 whatever the page's zoom.
 */
export const LARGE_TEXT = 1.4;

/** The air a stacked row keeps over its label and under its value, so large letters stay off the rules. */
const ROW_AIR = 10;
/** Between the label's line and the value's. */
const LINE_GAP = 2;

/** A row whose label and value stood on one line: the label keeps the first, the value takes the next. */
const stacked: ViewStyle = { flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', gap: LINE_GAP };
/** What filled the rest of the row's line: as tall as it is, as wide as the row. */
const ownLine: ViewStyle = { flex: 0, justifyContent: 'flex-start' };
const leading: TextStyle = { textAlign: 'left' };
/** A value of 15 pt at the leading edge, on the 20 line a place's name has: every value now may take several. */
const value: TextStyle = { ...leading, lineHeight: 20 };
/** A place's fact: on a line of its own in the column, or giving way to the ↗ it shares that line with. */
const factValue: TextStyle = { ...value, flex: 0, flexShrink: 1 };

/**
 * **What the sheet says differently at a large text size**, key by key. Everything not named here is the
 * ordinary sheet's own, so a row that is right at every size needs no line.
 */
export const CHANGES: { readonly [K in keyof Styles]?: ViewStyle | TextStyle } = {
  // --- a form's row, and every page that borrows it ---------------------------------------------
  formFieldRow: { ...stacked, paddingVertical: ROW_AIR },
  formFieldLine: { paddingVertical: ROW_AIR },
  formFieldEnd: { flex: 0, justifyContent: 'space-between' },
  formFieldValue: ownLine,
  formFieldNotSet: value,
  formFieldPicker: { minHeight: 0, alignItems: 'flex-start' },
  formFieldPickerText: value,
  formFieldPickerWords: value,
  formFieldPlace: { minHeight: 0, paddingVertical: 0, alignItems: 'flex-start' },
  formFieldPlaceName: value,
  formFieldPlaceCaption: leading,
  formValueCaption: leading,
  formCylinderValue: value,
  formCylinderValueMuted: value,
  formCylinderHead: { ...stacked, paddingVertical: ROW_AIR },
  formCylinderSummary: leading,
  pressurePair: { ...ownLine, flexWrap: 'wrap', columnGap: 8, rowGap: 6 },
  // What stands under a row stands under its value.
  formFieldError: { alignItems: 'flex-start' },
  formFieldErrorText: leading,
  suggestionWas: leading,
  // --- Settings ---------------------------------------------------------------------------------
  // Its rows moved a value down on their own since #163, at the trailing edge and by a wrap that
  // measured. They take this rule instead: the label and the value are two lines of a column.
  settingsValueRow: { flexWrap: 'nowrap' },
  settingsValueEnd: { justifyContent: 'space-between' },
  settingsValueEndWrap: { marginLeft: 0 },
  settingsValueText: { ...value, marginLeft: 0 },
  accountReadRow: { ...stacked, paddingVertical: ROW_AIR },
  accountEmail: value,
  // --- a dive's page ----------------------------------------------------------------------------
  // Each value as wide as it is: a depth is right-aligned in its own text, on this row and every list's.
  detailRow: { ...stacked, alignItems: 'flex-start' },
  // Gives way to the ⓘ after it or the drawing before it: beside a value it never had to.
  detailLabel: { flexShrink: 1 },
  detailValue: value,
  detailValueText: value,
  detailValueStack: { alignItems: 'flex-start' },
  detailValueCaption: leading,
  detailValueEnd: { alignSelf: 'stretch', justifyContent: 'space-between' },
  detailRowMark: { alignSelf: 'center' },
  // The slot is a column's, and a stacked value has none to keep: at these sizes the glyph is wider
  // than the slot and ran into the figure.
  detailValueMark: { width: 'auto', marginRight: 6 },
  changeValue: { alignItems: 'flex-start' },
  changeValueYours: leading,
  pairingRow: stacked,
  // A computed figure's sheet: its name, then the figure.
  infoHead: { flexDirection: 'column', alignItems: 'flex-start', gap: LINE_GAP },
  // A sheet's working: the figure's column is 82 wide, and a figure at these sizes is not.
  infoLine: { flexDirection: 'column', alignItems: 'flex-start', gap: LINE_GAP },
  infoLineFigure: { ...leading, width: 'auto' },
  infoLineNote: { flex: 0 },
  // --- Stats, a site, a centre, a new place -----------------------------------------------------
  statsValue: value,
  statsCountryRow: stacked,
  statsCountryCount: value,
  rmvSparkline: { marginStart: 0, alignSelf: 'flex-start' },
  siteFactRowLine: { ...stacked, justifyContent: 'flex-start' },
  siteFactValue: factValue,
  centerFactValue: factValue,
  centerFactFigure: factValue,
  factHiddenValue: factValue,
  factLabel: { flexShrink: 1 },
  variantLine: { ...leading, paddingLeft: 0 },
  centerLinkRow: stacked,
  centerLinkMark: { alignSelf: 'center' },
  newPlacePositionValue: { justifyContent: 'space-between' },
  newPlacePositionCoords: value,
  newPlaceCountry: value,
  newPlaceCountryNone: value,
};

/** The sheet at a large text size: the ordinary one with `CHANGES` laid over it. */
export function atLargeText(sheet: Styles): Styles {
  const changed = Object.entries(CHANGES).map(([key, change]) => [key, StyleSheet.flatten([sheet[key as keyof Styles], change])]);
  return { ...sheet, ...Object.fromEntries(changed) };
}

/**
 * A pressure's box at a large text size. At the ordinary ones it is 62 by 36 and its figure never grows
 * past it; at these it cut `200` down to `2`. Four figures wide (a pressure in psi), and the letters' own
 * line with the ordinary box's air round it.
 */
export function pressureSlotAt(fontScale: number): ViewStyle {
  return { width: 44 * fontScale, height: 20 * fontScale + 12 };
}
