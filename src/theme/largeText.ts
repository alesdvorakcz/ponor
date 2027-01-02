import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { fonts } from './fonts';
import { type Styles } from './styles';

/**
 * **From this many times the ordinary text size a row puts its value under its label** (#200; DESIGN.md
 * §0.6). It stands between the largest of iOS's seven ordinary sizes (1.353) and the first of its five
 * accessibility sizes (1.786), and under Android's 1.5: measured over 24 rows in both languages, no value
 * breaks a word at an ordinary size, and from the first accessibility size on some do. A browser never
 * gets here: react-native-web says 1 whatever the page's zoom.
 */
export const LARGE_TEXT = 1.4;

/** The page's own column (`styles.ts` keeps it inside its builder). A test holds the two equal. */
export const CONTENT_INSET = 16;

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
  // *Water by month* (#43): a figure is wider than a twelfth of the line, so six months take one each.
  monthStripHead: { flexDirection: 'column', alignItems: 'flex-start', gap: LINE_GAP },
  monthStripLabelUnled: { paddingLeft: 0 },
  waterMonthCells: { flexWrap: 'wrap', gap: 0, rowGap: ROW_AIR },
  waterMonthCell: { flex: 0, width: '16.66%' },
  // *Blocked divers* (#43): who, then *Unblock* under them.
  blockedRow: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', gap: 8 },
  centerLinkMark: { alignSelf: 'center' },
  newPlacePositionValue: { justifyContent: 'space-between' },
  newPlacePositionCoords: value,
  newPlaceCountry: value,
  newPlaceCountryNone: value,
  // --- tiles (#261) ------------------------------------------------------------------------------
  // One that is pressed becomes a chip with its drawing before the word, as wide as the word: `ChoiceGrid`
  // lays them out in the chips' own wrapping row. Three to a line broke every word.
  formTile: {
    flex: 0,
    maxWidth: '100%',
    minHeight: 48,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  formTileShort: { minHeight: 48 },
  formTileText: { ...leading, flexShrink: 1 },
  formTileWords: { alignItems: 'flex-start', gap: LINE_GAP, flexShrink: 1 },
  formTileNote: leading,
  // One that is read takes the line: the drawing, then the value over its name.
  conditionTileRow: { flexDirection: 'column' },
  conditionTile: { flex: 0, flexDirection: 'row', alignItems: 'center', gap: 14 },
  conditionTileWords: { flexShrink: 1 },
  conditionTileSpacer: { display: 'none' },
  statsTileRow: { flexDirection: 'column' },
  statsTile: { flex: 0 },
  // --- a dive, in a list and on its page (#261) --------------------------------------------------
  diveRowTop: { flexDirection: 'column', alignItems: 'flex-start', gap: LINE_GAP },
  diveRowMain: { flex: 0 },
  diveSite: { flex: 0 },
  diveRowBottom: { flexWrap: 'wrap', columnGap: 12, rowGap: 6 },
  depthValue: leading,
  // At the leading edge, like every line over it: the row stands the depth on its last line (#267).
  detailHero: { flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
  detailHeroMain: { flex: 0 },
  tripHeader: { flexDirection: 'column', alignItems: 'flex-start', flexWrap: 'nowrap', rowGap: LINE_GAP },
  tripTitle: { flexGrow: 0, flexBasis: 'auto' },
  tripDateRange: { ...leading, marginLeft: 0 },
  // The line under *Dives* and under *Map* keeps clear of the buttons beside the title, and at these sizes
  // it stands below them.
  divesSummary: { paddingRight: CONTENT_INSET },
  mapSummary: { paddingRight: CONTENT_INSET },
  mapHeaderFocused: { paddingRight: CONTENT_INSET },
  // --- the rest that stood side by side (#261) ---------------------------------------------------
  formGroupHeader: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', gap: LINE_GAP, paddingVertical: 8, paddingRight: CONTENT_INSET + 24 },
  formGroupTitle: { flex: 0 },
  formGroupHintBlock: { maxWidth: '100%', alignItems: 'flex-start' },
  formGroupHint: leading,
  formGroupHintCaption: leading,
  formGroupMark: { position: 'absolute', top: 0, right: CONTENT_INSET, bottom: 0, justifyContent: 'center' },
  centerFill: { paddingHorizontal: CONTENT_INSET },
  // A button's words may take two lines here, and each is in the middle as the one was.
  actionLabel: { textAlign: 'center' },
  secondaryActionLabel: { textAlign: 'center' },
  placeStateCardButtonLabel: { textAlign: 'center' },
  ownVersionUseLabel: { textAlign: 'center' },
  accountOfferButtonLabel: { textAlign: 'center' },
  confirmSheetActionLabel: { textAlign: 'center' },
  confirmSheetCancelLabel: { textAlign: 'center' },
  // ...and the filtered one's ground stands 6 in from the box: a name in the page's own ink has to stay on it.
  regionPillName: { paddingVertical: 12 },
  // The Map's pills wrap inside the sheet and keep their › on it; the picker's hint is a card once it has lines.
  mapPillBox: { maxWidth: '100%' },
  mapPill: { maxWidth: '100%' },
  mapPillLabel: { flexShrink: 1 },
  pickerMapHint: { borderRadius: 18 },
  // A day that can be put in order: what it is, then *Reorder*.
  dayStrip: { flexDirection: 'column', alignItems: 'flex-start', gap: 0 },
  dayStripText: { flex: 0 },
  regionPill: { flexDirection: 'column', alignItems: 'flex-start', gap: 0, paddingVertical: 8 },
};

/**
 * **Letters that stop growing** (#261), in points on the screen. A title is large already: at the largest
 * size it broke *certification* and *Potápěčské*, and iOS slows its own large titles down as well. What
 * stands over a page or beside it and never scrolls away stops earliest, as the bars of iOS do.
 */
const TITLE_MOST = 52;
const DEPTH_MOST = 82;
const BUTTON_MOST = 46;
const KEYS_BAR_MOST = 32;
const HEADER_MOST = 28;
/** A place's name on the Map's sheet and on the picker's card, which share their line with *Close*. */
const MAP_NAME_MOST = 40;
const MOST: { readonly [K in keyof Styles]?: number } = {
  // Two digits in a sixth of the narrowest phone's line, 48 wide (#43).
  monthStripFigure: 38,
  depthValueHero: DEPTH_MOST,
  // A page with nothing on it says so in one sentence, which is its title: *Zaznamenejte* broke in it.
  messageText: TITLE_MOST,
  actionLabel: BUTTON_MOST,
  secondaryActionLabel: BUTTON_MOST,
  placeStateCardButtonLabel: BUTTON_MOST,
  ownVersionUseLabel: BUTTON_MOST,
  accountOfferButtonLabel: BUTTON_MOST,
  confirmSheetActionLabel: BUTTON_MOST,
  confirmSheetCancelLabel: BUTTON_MOST,
  mapSheetTitle: MAP_NAME_MOST,
  mapPickCardName: MAP_NAME_MOST,
  railRowLabel: HEADER_MOST,
  railRowLabelSelected: HEADER_MOST,
  keyboardBarDoneLabel: KEYS_BAR_MOST,
  // It stands on the foot of a picture 129 pt tall at the least, and grows up towards the bar (#267).
  pictureMissingText: HEADER_MOST,
  detailActionLabel: HEADER_MOST,
  detailBackLabel: HEADER_MOST,
  formBackLabel: HEADER_MOST,
  newPlaceBackLabel: HEADER_MOST,
  pickerBackLabel: HEADER_MOST,
  regionsBackLabel: HEADER_MOST,
  mapSheetCloseLabel: HEADER_MOST,
  mapPickCardCloseLabel: HEADER_MOST,
};

/** A title, by what it looks like: 20 and up in the heavy Archivo. None has to be named to be held. */
function isTitle(style: TextStyle): boolean {
  return (style.fontSize ?? 0) >= 20 && (style.fontFamily === fonts['sans-semibold'] || style.fontFamily === fonts['sans-bold']);
}

/** `style` with its letters no larger than `most` on the screen, and its line closing up with them. */
function heldTo(most: number, style: TextStyle, textSize: number): TextStyle | null {
  const { fontSize, lineHeight } = style;
  if (fontSize === undefined || fontSize * textSize <= most) return null;
  const held = most / textSize;
  return lineHeight === undefined ? { fontSize: held } : { fontSize: held, lineHeight: (lineHeight * held) / fontSize };
}

/**
 * The sheet at `textSize`, a large one: the ordinary sheet with `CHANGES` laid over it, and the letters that
 * stop growing stopped.
 *
 * **A pressure's box** grows with the text, as the picker's search field does. At the ordinary sizes it is 62 by 36
 * and its figure never grows past it; at these it cut `200` down to `2`. Four figures wide (a pressure in
 * psi), and the letters' own line with the ordinary box's air round it.
 */
export function atLargeText(sheet: Styles, textSize: number): Styles {
  const large: Record<string, unknown> = { ...sheet };
  const lay = (key: string, change: ViewStyle | TextStyle) => {
    large[key] = StyleSheet.flatten([large[key] as TextStyle, change]);
  };
  for (const [key, change] of Object.entries(CHANGES)) lay(key, change);
  lay('pressureSlot', { width: 44 * textSize, height: 20 * textSize + 12 });
  lay('pickerSearch', { height: Math.max(48, 20 * textSize + 6) });
  for (const key of Object.keys(sheet)) {
    const style = StyleSheet.flatten(sheet[key as keyof Styles]) as TextStyle;
    const most = MOST[key as keyof Styles] ?? (isTitle(style) ? TITLE_MOST : undefined);
    const held = most === undefined ? null : heldTo(most, style, textSize);
    if (held !== null) lay(key, held);
  }
  return large as Styles;
}
