import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeStyles, type Styles } from './styles';

/**
 * **What a row does, said before it is pressed — kept true as screens are added** (#5, §0.6).
 *
 * The rule has three owners — `RowMark` draws the marks, `pressedStyle` the held fills,
 * `OutlinePill` an act — and nothing but this file stops the next screen from drawing a Pressable
 * that answers nothing, or a row that opens a page and says nothing about it. Like the other
 * `*Parity` suites it reads source rather than rendering it: the screens' and components' own
 * `.tsx` files, never their tests. Each exemption is named here by file, and beside its Pressable
 * by a marker comment (`// pressable-parity: <reason>`) — never by line, which every edit moves.
 */

const ROOT = join(__dirname, '..', '..');

function tsxUnder(dir: string, deep: boolean): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return deep ? tsxUnder(path, deep) : [];
    return entry.name.endsWith('.tsx') && !entry.name.includes('.test.') ? [path] : [];
  });
}

const FILES = [...tsxUnder('src/screens', false), ...tsxUnder('src/components', true)];
const SOURCE = new Map(FILES.map((file) => [file, readFileSync(join(ROOT, file), 'utf8')]));
const sourceOf = (file: string): string => {
  const text = SOURCE.get(file);
  if (text === undefined) throw new Error(`${file} is not a screen or component`);
  return text;
};

// --- Reading JSX without a parser ---------------------------------------------------------------

function endOfQuote(text: string, at: number): number {
  const quote = text[at];
  let i = at + 1;
  while (i < text.length && text[i] !== quote) i += text[i] === '\\' ? 2 : 1;
  return i + 1;
}

/** Where a comment starts and ends, as `walk` passes it. */
type OnComment = (start: number, end: number) => void;

function endOfTemplate(text: string, at: number, onComment?: OnComment): number {
  let i = at + 1;
  while (i < text.length && text[i] !== '`') {
    if (text[i] === '\\') i += 2;
    else if (text[i] === '$' && text[i + 1] === '{') i = walk(text, i + 2, (ch, depth) => ch === '}' && depth === 0, onComment) + 1;
    else i++;
  }
  return i + 1;
}

/**
 * Steps through code from `at`, past strings, template literals and comments, until `stop` is true
 * of a character at its brace depth; returns that character's index. Enough of JavaScript to find
 * where a JSX opening tag ends, and where a `{…}` child closes. Each comment it steps past is
 * handed to `onComment`, so the comments of a file are found by the same reading as its code.
 */
function walk(
  text: string,
  at: number,
  stop: (ch: string, depth: number, i: number) => boolean,
  onComment?: OnComment,
): number {
  let depth = 0;
  let i = at;
  while (i < text.length) {
    const ch = text[i] as string;
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const stopAt = end < 0 ? text.length : end;
      onComment?.(i, stopAt);
      i = stopAt;
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stopAt = end < 0 ? text.length : end + 2;
      onComment?.(i, stopAt);
      i = stopAt;
    } else if (ch === "'" || ch === '"') {
      i = endOfQuote(text, i);
    } else if (ch === '`') {
      i = endOfTemplate(text, i, onComment);
    } else {
      if (stop(ch, depth, i)) return i;
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      i++;
    }
  }
  return i;
}

/** Every comment of `text`, start and end, read by `walk` — so a `//` or `/*` inside a string is
 * no comment, as it is none to the code. Kept per text: a file is read for several tags. */
const COMMENTS = new Map<string, [number, number][]>();
function commentsOf(text: string): [number, number][] {
  let ranges = COMMENTS.get(text);
  if (ranges === undefined) {
    const found: [number, number][] = [];
    walk(text, 0, () => false, (start, end) => found.push([start, end]));
    ranges = found;
    COMMENTS.set(text, ranges);
  }
  return ranges;
}

/** Whether `at` lies inside a `//` or `/* … *\/` comment. */
function inComment(text: string, at: number): boolean {
  return commentsOf(text).some(([start, end]) => at >= start && at < end);
}

/** The code with its comments taken out, so a sentence about `router.push` is not a call to it. */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

interface PressableElement {
  file: string;
  line: number;
  /** The opening tag, comments and all. */
  tag: string;
  /** The child render function, `{(state) => …}`, when the children are one. */
  renders: string | null;
}

/** Every opening tag of `name` in a file outside comments, with where it starts and ends. */
function tagsIn(file: string, name: string): { at: number; close: number; tag: string }[] {
  return tagsInText(sourceOf(file), name);
}

/** `tagsIn` over any text, so the guard's own reading can be probed with a line written here. */
function tagsInText(text: string, name: string): { at: number; close: number; tag: string }[] {
  return [...text.matchAll(new RegExp(`<${name}(?=[\\s/>])`, 'g'))]
    .filter((match) => !inComment(text, match.index))
    .map((match) => {
      const close = walk(text, match.index + name.length + 1, (ch, depth) => ch === '>' && depth === 0);
      return { at: match.index, close, tag: text.slice(match.index, close + 1) };
    });
}

/** Every `<Pressable` element of a file: its opening tag, and its children when they are a function. */
function pressablesIn(file: string): PressableElement[] {
  const text = sourceOf(file);
  const found: PressableElement[] = [];
  for (const { at, close, tag } of tagsIn(file, 'Pressable')) {
    let renders: string | null = null;
    if (text[close - 1] !== '/') {
      // Past whitespace and JSX comments, a render function is a `{` whose code opens with `(`.
      let child = close + 1;
      for (;;) {
        const rest = /^\s*\{\s*\/\*[\s\S]*?\*\/\s*\}/.exec(text.slice(child));
        if (rest === null) break;
        child += rest[0].length;
      }
      const open = /^\s*\{\s*\(/.exec(text.slice(child));
      if (open !== null) {
        const start = child + open[0].indexOf('{');
        const end = walk(text, start + 1, (ch, depth) => ch === '}' && depth === 0);
        renders = text.slice(start, end + 1);
      }
    }
    found.push({ file, line: text.slice(0, at).split('\n').length, tag, renders });
  }
  return found;
}

const PRESSABLES = FILES.flatMap(pressablesIn);

// --- What a file's presses do -------------------------------------------------------------------

/** A press that opens a page in Ponor or leaves it: the router, the helpers that push a page (Ponor's
 * map page through `showOnMap` among them), and the ones that hand something to another app. */
const OPENS =
  /\brouter\.(push|navigate|replace)\(|\bopen(PlacePicker|PositionPicker|NewGearItem|AddProfile)\(|\bshowOnMap\(|\bopenWebsite\(|\bopenContactUrl\(|\bopenInMaps\(|\bopenAddressInMaps\(|\bmapsSearchUrl\(|\bLinking\.(openSettings|openURL)\(/;

/** Whether a file's code opens a page or another app, and whether it draws a mark that says so —
 * a › or ↗, never a fold's ⌄, which says nothing about where a press goes. */
function leaves(text: string): { opens: boolean; marks: boolean } {
  return {
    opens: OPENS.test(withoutComments(text)),
    marks:
      tagsInText(text, 'RowMark').some(({ tag }) => !/kind="fold"/.test(tag)) ||
      tagsInText(text, 'OutlinePill').some(({ tag }) => /\bmark=/.test(withoutComments(tag))),
  };
}

// --- Every Pressable answers the finger ---------------------------------------------------------

/**
 * **Why a Pressable may draw no held state of its own.** Each reason is a press whose answer is
 * already on screen; a reason that only says "it is small" or "nobody presses it" does not belong.
 */
const EXEMPT = {
  // A sheet's backdrop: the sheet closing is its answer, and a fill would flash the whole screen.
  scrim: 'the backdrop of a sheet',
  // A press that only focuses the input inside it: the focused field's own card is the answer
  // (`FormField`'s card, a pressure slot's box), the same moment a text field shows it.
  focus: 'a box that focuses its input',
  // The accessible half of a row whose whole card fills while it is held: it reports the hold
  // (`onPressIn`/`onPressOut`) and the card draws it, through `pressedStyle`.
  held: 'the half of a row that fills the whole row while held',
} as const;
type Exemption = keyof typeof EXEMPT;

/** Which files may exempt a Pressable, and for which reasons. Short on purpose. */
const EXEMPTIONS: Record<string, readonly Exemption[]> = {
  'src/components/ConfirmSheet.tsx': ['scrim'],
  'src/components/InfoSheet.tsx': ['scrim'],
  'src/components/MapLayersSheet.tsx': ['scrim'],
  'src/components/ActionsSheet.tsx': ['scrim'],
  'src/components/place/PictureSheet.tsx': ['scrim'],
  'src/screens/AddProfileGas.tsx': ['scrim'],
  'src/components/AppRail.tsx': ['scrim'],
  'src/components/picker/PlaceCardOverlay.tsx': ['scrim'],
  'src/components/PagePicker.tsx': ['scrim'],
  'src/components/FormField.tsx': ['focus'],
  'src/screens/DiveFormGasFields.tsx': ['focus'],
  'src/components/DateTimeField.tsx': ['held'],
  'src/screens/DiveFormScreen.tsx': ['held'],
};

const MARKER = /\/\/\s*pressable-parity:\s*(\S+)/;

/**
 * A held state of its own: `style={pressedStyle(…)}` (or `style={(state) => pressedStyle(…)(…)}`,
 * for a row that is also held through another press), or children drawn from the state through it.
 */
function answers(element: PressableElement): boolean {
  if (/\bstyle=\{\s*(\(\w*\)\s*=>\s*)?pressedStyle\(/.test(withoutComments(element.tag))) return true;
  return element.renders !== null && /\bpressedStyle\(/.test(withoutComments(element.renders));
}

describe('every Pressable says what a press does (#5)', () => {
  it('finds the Pressables it guards', () => {
    // A reader that found none would pass everything below.
    expect(PRESSABLES.length).toBeGreaterThan(100);
    expect(PRESSABLES.some((p) => p.file === 'src/components/OutlinePill.tsx' && p.renders !== null)).toBe(true);
  });

  it('gives every Pressable a pressed state', () => {
    const bare: string[] = [];
    const exemptedBy = new Map<string, Set<string>>();
    for (const element of PRESSABLES) {
      const marker = MARKER.exec(element.tag)?.[1];
      const where = `${element.file}:${String(element.line)}`;
      if (marker !== undefined) {
        // An exemption is honest only where the file is allowed it, and only for a Pressable that
        // would otherwise draw nothing — a marker beside one that answers is a stale note.
        if (!(marker in EXEMPT)) bare.push(`${where} gives "${marker}", which is no reason this guard knows`);
        else if (!(EXEMPTIONS[element.file] ?? []).includes(marker as Exemption)) bare.push(`${where} exempts itself as "${marker}"`);
        else if (answers(element)) bare.push(`${where} draws a pressed state and still carries "${marker}"`);
        else if (marker === 'held' && !/\bonPressIn=[\s\S]*\bonPressOut=/.test(element.tag)) bare.push(`${where} is "held" but reports no hold`);
        else exemptedBy.set(element.file, (exemptedBy.get(element.file) ?? new Set()).add(marker));
      } else if (!answers(element)) {
        bare.push(`${where} draws no pressed state`);
      }
    }
    expect(bare).toEqual([]);
    // ...and every exemption the list grants is still taken, so the list cannot outlive its reason.
    for (const [file, reasons] of Object.entries(EXEMPTIONS)) {
      expect([file, [...(exemptedBy.get(file) ?? [])].sort()]).toEqual([file, [...reasons].sort()]);
    }
  });

  // #210: a row that only passes its press on to the control inside it is no control of its own, and
  // it has to say so twice. `accessible={false}` tells a screen reader; react-native-web does not read
  // it and makes every Pressable a stop of the Tab key, so in a browser the row took the focus first
  // and nothing could be typed until Tab was pressed again.
  it('leaves a row that is no control of its own out of the Tab order', () => {
    const passing = PRESSABLES.filter(({ tag }) => /\baccessible=\{false\}/.test(withoutComments(tag)));
    expect(new Set(passing.map(({ file }) => file))).toEqual(
      new Set([
        'src/components/DateTimeField.tsx',
        'src/components/FormField.tsx',
        'src/screens/DiveFormGasFields.tsx',
        'src/screens/DiveFormScreen.tsx',
      ]),
    );
    const stops = passing.filter(({ tag }) => !/\btabIndex=\{-1\}/.test(withoutComments(tag)));
    expect(stops.map(({ file, line }) => `${file}:${String(line)}`)).toEqual([]);
  });

  // #15: react-native-web leaves Enter on a `link` to the browser, which opens only a real one. A row
  // that merely said it was a link could be reached with Tab and then did nothing, so every one of them
  // is given its address by `outsideLink`, which makes it real in a browser.
  it('lets only outsideLink call a row a link', () => {
    const calling = FILES.filter((file) => /\baccessibilityRole=(\{?["']link["'])/.test(withoutComments(sourceOf(file))));
    expect(calling).toEqual([]);
    const leading = PRESSABLES.filter(({ tag }) => /\{\.\.\.outsideLink\(/.test(withoutComments(tag)));
    expect(leading.map(({ file }) => file).sort()).toEqual([
      'src/components/place/PictureSheet.tsx',
      'src/components/site/SourcesSection.tsx',
      'src/screens/AboutScreen.tsx',
      'src/screens/AccountScreen.tsx',
      'src/screens/DiveCenterScreen.tsx',
    ]);
  });

  // One owner of the ground→fill mapping: a screen names the ground it stands on, never a fill.
  it('lets only pressedStyle name a pressed fill', () => {
    const naming = FILES.filter((file) => /\bstyles\.pressed(Row|Card|Pill|Dim)\b/.test(withoutComments(sourceOf(file))));
    expect(naming).toEqual([]);
  });

  // #153: a button that waits says so because the one button does. `ActionButton` asks every caller
  // whether its act can keep the diver waiting; a screen with an inverted button of its own is asked
  // nothing, which is how a button came to wait in silence. The rail's *New dive* is drawn apart:
  // its word and its plus are animated, and it only opens the form.
  it('draws every primary button through ActionButton', () => {
    const naming = FILES.filter((file) => /\bstyles\.action\b/.test(withoutComments(sourceOf(file))));
    expect(naming.sort()).toEqual(['src/components/ActionButton.tsx', 'src/components/AppRail.tsx']);
  });

  /**
   * **Every file that sends a press to a page or out of Ponor draws the mark that says so** —
   * `RowMark`, or an `OutlinePill` with a `mark` — unless it is one of the places #5 leaves
   * unmarked on purpose, each with its reason. A file, not a row: a screen that forgets entirely
   * is the failure this catches; each row's own mark is its screen's suite's to state.
   */
  it('marks every row that leaves for a page or another app', () => {
    const UNMARKED: Record<string, string> = {
      'src/components/AppRail.tsx': 'the rail (#143): the tabs themselves and New dive, controls as the bar’s tabs and the list’s + are',
      'src/screens/DivesScreen.tsx': 'a list (pick 2 B); the capsule’s search glyph, the + and the account offer’s button are controls',
      'src/components/place/PlaceDivesPage.tsx': 'a list: every dive at a place, a site’s or a centre’s (pick 2 B)',
      'src/components/place/CenterSitesSection.tsx': 'a list: the sites a centre goes to (#196, pick 2 B)',
      'src/screens/DiveCentersScreen.tsx': 'a list: the centres directory (pick 2 B)',
      'src/screens/AddedPlacesScreen.tsx': 'a list: what the diver added (#150), each row to its place’s page as in the two directories (pick 2 B)',
      'src/screens/PlacePickerScreen.tsx': 'a list: a place’s row opens its card (#161), whose rows to a page are `MapPickCard`’s and marked there; the map row and the + row are the list’s own acts (pick 2 B)',
      'src/screens/PlacePickerMapScreen.tsx': 'the picker’s map page (#161): a mark’s card’s *See its page ›* is `MapPickCard`’s row and marked there, and a pin’s *Create a site here* is the card’s primary button',
      'src/components/place/PlaceTopWord.tsx': 'a header word (Edit) and the ⋯ sheet’s acts (Suggest a correction, Report)',
      'src/components/review/useReviewActions.tsx': 'the ⋯ sheet’s act (Report this review) and the confirm sheet’s Make an account (#43)',
      'src/screens/PlaceReviewsScreen.tsx': 'its rows to all of each part are `AllRow`s, which draw the › themselves (#43)',
      'src/components/place/PlaceStateSection.tsx': 'a sheet row: the confirm sheet’s Make an account',
      'src/components/place/ShareAll.tsx': 'a sheet row: the confirm sheet’s Make an account (#126)',
      'src/screens/SettingsScreen.tsx': 'the hub (#163): its rows are `SettingsHubRow`s, which draw the › themselves (pinned in its own suite); the account card’s button is a control on the card',
      'src/screens/AdminScreen.tsx': 'the gate’s buttons, Sign in and Back to your logbook: controls on a page of their own, not rows',
      'src/screens/AddProfileScreen.tsx': 'an alert’s Show dive #n replaces the page: the platform’s button, not a row',
    };
    const unsaid: string[] = [];
    for (const file of FILES) {
      const { opens, marks } = leaves(sourceOf(file));
      if (file in UNMARKED) {
        // An entry whose file no longer opens anything, or now draws a mark, has outlived its reason.
        if (!opens || marks) unsaid.push(`${file} is listed as unmarked but ${opens ? 'draws a mark' : 'opens nothing'}`);
      } else if (opens && !marks) {
        unsaid.push(`${file} opens a page or another app and draws no mark`);
      }
    }
    expect(unsaid).toEqual([]);
  });

  // The guard's own witnesses: lines written here that the next screen could hold, each read the
  // way the guard reads a file — so a reader gone blind to one of them fails here, not later.
  it('counts no fold as a word about a page', () => {
    const folds = "<Pressable onPress={() => router.push('/x')}><RowMark kind=\"fold\" scheme={scheme} /></Pressable>";
    expect(leaves(folds)).toEqual({ opens: true, marks: false });
    expect(leaves(folds.replace('kind="fold"', 'kind="page"'))).toEqual({ opens: true, marks: true });
  });

  it('counts every way a press reaches another page or app, the helpers that push included', () => {
    const calls = [
      'router.replace(',
      'openPlacePicker(',
      'openPositionPicker(',
      'openNewGearItem(',
      'openAddProfile(',
      'openAddressInMaps(',
      // The real names of the outside openers (platform/openContact.ts, react-native's Linking), and
      // Ponor's own map page (platform/showOnMap.ts).
      'openContactUrl(',
      'Linking.openURL(',
      'showOnMap(',
    ];
    expect(calls.filter((call) => !leaves(`const go = () => ${call}request);`).opens)).toEqual([]);
  });

  // A pattern for a name nothing exports would pass every file and catch nothing: each opener the
  // guard names is one some module really exports (or react-native's own `Linking`).
  it('names only openers that exist', () => {
    const named = [...OPENS.source.matchAll(/\\b(open\w+|mapsSearchUrl|showOnMap)\\\(/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThanOrEqual(5);
    const code = (dir: string): string[] =>
      readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return code(path);
        return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [readFileSync(join(ROOT, path), 'utf8')] : [];
      });
    const sources = code('src');
    const exported = (name: string) => sources.some((text) => new RegExp(`export (async )?function ${name}\\b`).test(text));
    expect(named.filter((name) => !exported(name!))).toEqual([]);
  });

  // *Contact us* (#57) hands the mail app its address: the guard has to see that press as leaving.
  it('sees About’s Contact us leave Ponor', () => {
    const contact = pressablesIn('src/screens/AboutScreen.tsx').filter(({ tag }) => tag.includes('settings.contactUs'));
    expect(contact).toHaveLength(1);
    expect(leaves(contact[0]!.tag).opens).toBe(true);
  });

  it('reads a // or /* inside a string as no comment', () => {
    // So the Pressable after it is still read...
    const quoted = [
      "const site = 'https://ponor.app'; const go = () => <Pressable onPress={go} />;",
      "const glob = 'src/*.tsx';",
      '<Pressable onPress={go} />',
    ].join('\n');
    expect(tagsInText(quoted, 'Pressable')).toHaveLength(2);
    // ...and a real comment still hides one.
    expect(tagsInText('// <Pressable onPress={go} />\n/* <Pressable onPress={go} /> */', 'Pressable')).toHaveLength(0);
  });
});

// --- Where the mark stands ----------------------------------------------------------------------

type StyleName = keyof Styles;

/**
 * **Every › and ↗, and the row that lays it out** (#5). A mark that follows its text stands 10 pt
 * after it (`pageMark`/`outsideMark` carry the 10); where the row's own `gap` already spaces its
 * children, the wrapper takes the gap back, so it is 10 and not 22. On a row that is only a label
 * (`spread: 'ends'`) the mark stands at the row's trailing edge instead, so `after` is its least
 * distance there, not its distance. A line-size mark stands 6 after a pill's or a mono line's
 * words — inside every pill alike, the *Region* pill's own 8 gap taken back.
 */
const MARK_HOSTS: readonly {
  file: string;
  row: StyleName;
  wrapper?: StyleName;
  size: 'row' | 'line';
  after: number;
  /** The same `<RowMark>` element as the entry above, drawn in a second row. */
  shared?: true;
  /**
   * For a row that spaces its children apart (`justifyContent: 'space-between'`), why the mark still
   * stands after its text: `grows` names the child that takes the free space (a style with `flex: 1`),
   * or `ends` says the row holds only its words and the mark, which stand at its two ends.
   */
  spread?: { grows: readonly StyleName[] } | 'ends';
}[] = [
  { file: 'src/screens/DiveDetailScreen.tsx', row: 'detailValueEnd', wrapper: 'detailRowMark', size: 'row', after: 10 },
  {
    file: 'src/screens/DiveCenterScreen.tsx',
    row: 'centerLinkRow',
    wrapper: 'centerLinkMark',
    size: 'row',
    after: 10,
    spread: { grows: ['centerFactValue', 'centerFactFigure'] },
  },
  { file: 'src/screens/DiveSiteScreen.tsx', row: 'siteRegionRow', size: 'line', after: 6 },
  // A picture's licence and its original (#267): the sheet's row, whose words take the free space.
  { file: 'src/components/place/PictureSheet.tsx', row: 'pictureSheetRow', wrapper: 'pictureSheetMark', size: 'row', after: 10 },
  // *All N dives here* and, since #166, *All N dives with them*: one row for a site's page and a centre's.
  { file: 'src/components/place/PlaceDivesSection.tsx', row: 'allRow', size: 'row', after: 10, spread: 'ends' },
  // #43: who wrote a review, the place on a diver's page, and *All 55 reviews*.
  { file: 'src/components/review/ReviewRows.tsx', row: 'reviewWriter', size: 'line', after: 6 },
  { file: 'src/components/review/ReviewRows.tsx', row: 'reviewPlaceRow', size: 'row', after: 10, spread: 'ends' },
  { file: 'src/components/review/ReviewsSection.tsx', row: 'allRow', size: 'row', after: 10, spread: 'ends' },
  { file: 'src/screens/DiveFormScreen.tsx', row: 'formFieldRow', wrapper: 'rowMarkAfterGap', size: 'row', after: 10, spread: { grows: ['formFieldPlace'] } },
  { file: 'src/screens/NewPlaceScreen.tsx', row: 'formSuggestion', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  { file: 'src/screens/NewPlaceScreen.tsx', row: 'newPlacePositionRow', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  // The *Position* row (#162): the coordinates and their › travel together at the row's end.
  { file: 'src/screens/NewPlaceScreen.tsx', row: 'newPlacePositionValue', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  // A card of the wallet (#163: on Certifications since it left Settings): the › ends the row and the row centres it.
  { file: 'src/screens/CertificationsScreen.tsx', row: 'settingsMarkedRow', size: 'row', after: 10 },
  { file: 'src/screens/GearScreen.tsx', row: 'settingsGearRow', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  // *Location access*, on Preferences since #163: the status and its ↗ in one trailing group.
  { file: 'src/screens/PreferencesScreen.tsx', row: 'settingsValueEnd', size: 'row', after: 10 },
  // *Contact us* (#57), on About since #163: the address and its ↗ in the same trailing group as *Location access*.
  { file: 'src/screens/AboutScreen.tsx', row: 'settingsValueEnd', size: 'row', after: 10 },
  // *Privacy* under it (#15): the ↗ alone, at the end of the row.
  { file: 'src/screens/AboutScreen.tsx', row: 'settingsValueEnd', size: 'row', after: 10 },
  // A new account's line to the same page (#15), a caption's words and the line-size ↗.
  { file: 'src/screens/AccountScreen.tsx', row: 'accountPrivacyRow', wrapper: 'accountPrivacyMark', size: 'line', after: 6 },
  // #147: *Name* and *Username* under *Signed in as*, one `NameRow` drawn twice, each opening its page.
  { file: 'src/screens/AccountDataScreen.tsx', row: 'settingsValueEnd', size: 'row', after: 10 },
  { file: 'src/screens/DiveSitesScreen.tsx', row: 'regionPill', wrapper: 'regionPillMark', size: 'line', after: 6 },
  { file: 'src/screens/MapScreen.tsx', row: 'mapPill', size: 'line', after: 6 },
  // The search page's two lists (#160). What it finds is a list and carries none (pick 2 B).
  { file: 'src/screens/SearchScreen.tsx', row: 'searchBrowseRow', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  { file: 'src/components/MapCard.tsx', row: 'detailMapCard', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  { file: 'src/components/FillInCard.tsx', row: 'detailFillCard', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  { file: 'src/components/site/SourcesSection.tsx', row: 'sourceRow', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  // A diver's page lists the places and suggestions they sent (#56): a text column and its ›.
  { file: 'src/components/admin/DiverContributions.tsx', row: 'adminMiniRow', wrapper: 'rowMarkAfterGap', size: 'row', after: 10 },
  { file: 'src/components/OutlinePill.tsx', row: 'outlinePillShape', size: 'line', after: 6 },
  // The pick card's *See its page ›* and *Show on map ›* (#161): two rows of one style, each ending in its ›.
  { file: 'src/components/MapPickCard.tsx', row: 'mapPickCardLink', size: 'row', after: 10, spread: 'ends' },
  { file: 'src/components/MapPickCard.tsx', row: 'mapPickCardLink', size: 'row', after: 10, spread: 'ends' },
  // A Settings hub row (#163): its value and › travel together, as in *Location access*.
  { file: 'src/components/SettingsHubRow.tsx', row: 'settingsValueEnd', size: 'row', after: 10 },
];

describe('a mark stands where the rule puts it (#5)', () => {
  const styles = makeStyles('light');
  const number = (name: StyleName | undefined, key: 'gap' | 'marginLeft'): number => {
    if (name === undefined) return 0;
    const value = (styles[name] as unknown as Record<string, unknown>)[key];
    return typeof value === 'number' ? value : 0;
  };

  it('knows every row that draws a › or ↗', () => {
    // A `<RowMark` that is not a fold, counted per file: a new one has to join the table below.
    const drawn = (file: string) => tagsIn(file, 'RowMark').filter(({ tag }) => !/kind="fold"/.test(tag)).length;
    const files = new Set([...FILES.filter((file) => drawn(file) > 0), ...MARK_HOSTS.map((host) => host.file)]);
    for (const file of files) {
      expect([file, drawn(file)]).toEqual([file, MARK_HOSTS.filter((host) => host.file === file && host.shared !== true).length]);
    }
    for (const host of MARK_HOSTS) {
      const code = withoutComments(sourceOf(host.file));
      expect([host.file, code.includes(`styles.${host.row}`)]).toEqual([host.file, true]);
      if (host.wrapper !== undefined) expect([host.file, code.includes(`styles.${host.wrapper}`)]).toEqual([host.file, true]);
    }
  });

  // A third child of a space-between row takes the middle of the free space: the dive detail's value
  // sat mid-row between its label and its › (#5). Read off this table rather than the JSX — a row's
  // children are often one `{contents}` — so a mark that joins such a row has to say why it holds.
  it('lets no space-between row part a mark from its text', () => {
    const style = (name: StyleName) => styles[name] as unknown as Record<string, unknown>;
    const unsaid: string[] = [];
    for (const host of MARK_HOSTS) {
      const where = `${host.file} ${String(host.row)}`;
      const spreads = style(host.row).justifyContent === 'space-between';
      if (spreads && host.spread === undefined) unsaid.push(`${where} spreads its children: name what grows, or 'ends'`);
      if (!spreads && host.spread !== undefined) unsaid.push(`${where} does not spread its children, yet says why`);
      if (host.spread === undefined || host.spread === 'ends') continue;
      const code = withoutComments(sourceOf(host.file));
      for (const grows of host.spread.grows) {
        if (!(Number(style(grows).flex) >= 1)) unsaid.push(`${where}: ${String(grows)} does not grow`);
        if (!code.includes(`styles.${String(grows)}`)) unsaid.push(`${where}: ${String(grows)} is not in the file`);
      }
    }
    expect(unsaid).toEqual([]);
  });

  it('stands every mark its distance after its text', () => {
    expect(number('pageMark', 'marginLeft')).toBe(number('outsideMark', 'marginLeft'));
    expect(number('pageMarkLine', 'marginLeft')).toBe(number('outsideMarkLine', 'marginLeft'));
    const placed = MARK_HOSTS.map((host) => ({
      host: `${host.file} ${String(host.row)}`,
      after:
        number(host.row, 'gap') +
        number(host.wrapper, 'marginLeft') +
        number(host.size === 'row' ? 'pageMark' : 'pageMarkLine', 'marginLeft'),
    }));
    expect(placed).toEqual(MARK_HOSTS.map((host) => ({ host: `${host.file} ${String(host.row)}`, after: host.after })));
  });
});
