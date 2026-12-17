import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { StyleSheet } from 'react-native';
import ts from 'typescript';

import { PAGE_COLUMN } from '../hooks/useWideLayout';
import { makeStyles } from './styles';

/**
 * **Every page reads at one measure** (#143, DESIGN.md §0.6): in a pane wider than 640 its content
 * stands in a 640 column in the middle. The column is on what a screen's root holds and never on
 * the root: the scroll view stays as wide as the page, so a wheel beside the column still scrolls
 * it, and its CONTENT is the column.
 *
 * This reads the screens' own source, because what it guards against is a screen nobody told: one
 * added later draws fine on a phone and runs edge to edge on a laptop.
 */
const SCREENS = join(__dirname, '..', 'screens');
/** Two screens read at another measure: the admin area has a layout of its own (#56), and a map takes the whole pane. */
const OTHER_MEASURE = ['AdminScreen.tsx', 'MapScreen.tsx'];
const FILES = readdirSync(SCREENS).filter((file) => /Screen\.tsx$/.test(file) && !OTHER_MEASURE.includes(file));
/** A screen's page drawn by a component, read as a screen is: every dive at a site or with a centre (#166). */
const PAGES = [join('..', 'components', 'place', 'PlaceDivesPage.tsx')];
/** The shell of the hub's pages (#163): it draws their root, so its own column is read here as a screen's is. */
const SHELLS = [join(__dirname, '..', 'components', 'SettingsPage.tsx')];

/** The styles that carry the column, asked of the sheet rather than written down here. */
const COLUMNED = new Set(
  Object.entries(makeStyles('dark'))
    .filter(([, style]) => StyleSheet.flatten(style as never)?.['maxWidth' as never] === PAGE_COLUMN)
    .map(([name]) => name),
);

const SCROLLS = new Set(['ScrollView', 'RevealingScrollView', 'FlatList', 'SectionList']);

/** What may stand outside the column, each with its reason. A component by its name, a view by its style. */
const OUTSIDE: Record<string, string> = {
  ActionsSheet: 'a sheet, over the page',
  BackControl: 'moved to its own file (#163): its root wears `formBack`, which is the column',
  FocusChainProvider: 'draws nothing of its own',
  PairingSheet: 'a sheet, over the page',
  PickerMap: 'its own root wears `pickerMap`, which is the column',
  PlaceCardOverlay: 'a place’s card over the picker (#161): its scrim dims the whole page, and its card stands in `pickerCardColumn`, which is the column',
  EmptyState: 'stands in a column of its own, in its own suite',
  wideDetailColumn: 'the open dive beside the list: its own page, read in its own screen',
};

/** Views as wide as the page whose children are read instead. */
const THROUGH = new Set(['wideListColumn', 'divesListArea', 'capsuleLayer']);

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
const tagOf = (node: ts.JsxElement | ts.JsxSelfClosingElement): Tag => (ts.isJsxElement(node) ? node.openingElement : node);

function attribute(tag: Tag, name: string): string {
  const found = tag.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === name);
  return found?.getText() ?? '';
}
const stylesIn = (text: string) => [...text.matchAll(/\bstyles\.(\w+)/g)].map(([, name]) => name!);

/** Every element an expression can draw, through `&&`, a ternary, a map, a fragment and a name. */
function drawn(node: ts.Node | undefined, file: ts.SourceFile, seen = new Set<ts.Node>()): (ts.JsxElement | ts.JsxSelfClosingElement)[] {
  if (node === undefined || seen.has(node)) return [];
  seen.add(node);
  const go = (next: ts.Node | undefined) => drawn(next, file, seen);
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) return [node];
  if (ts.isJsxFragment(node)) return node.children.flatMap(go);
  if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) return go(node.expression);
  if (ts.isBinaryExpression(node)) return go(node.right);
  if (ts.isConditionalExpression(node)) return [...go(node.whenTrue), ...go(node.whenFalse)];
  if (ts.isCallExpression(node)) return node.arguments.flatMap((a) => (ts.isArrowFunction(a) ? returned(a, file, seen) : []));
  if (ts.isIdentifier(node)) return go(declared(node.text, file));
  return [];
}

/** What a function can return, as elements. */
function returned(fn: ts.FunctionLikeDeclaration, file: ts.SourceFile, seen = new Set<ts.Node>()): (ts.JsxElement | ts.JsxSelfClosingElement)[] {
  if (fn.body === undefined) return [];
  if (!ts.isBlock(fn.body)) return drawn(fn.body, file, seen);
  const out: (ts.JsxElement | ts.JsxSelfClosingElement)[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isReturnStatement(node)) out.push(...drawn(node.expression, file, seen));
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  visit(fn.body);
  return out;
}

/** A `const` of this file by its name: the last one, which is the screen's own. */
function declared(name: string, file: ts.SourceFile): ts.Node | undefined {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === name) found = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
const component = (name: string, file: ts.SourceFile) =>
  file.statements.find((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === name);

/** Why this element breaks the rule, or nothing. */
function outside(node: ts.JsxElement | ts.JsxSelfClosingElement, file: ts.SourceFile): string[] {
  const tag = tagOf(node);
  const name = tag.tagName.getText();
  const own = stylesIn(attribute(tag, SCROLLS.has(name) ? 'contentContainerStyle' : 'style'));
  if (own.some((style) => COLUMNED.has(style)) || name in OUTSIDE || own.some((style) => style in OUTSIDE)) return [];
  if (own.some((style) => THROUGH.has(style)) && ts.isJsxElement(node)) {
    return node.children.flatMap((child) => drawn(child, file)).flatMap((inner) => outside(inner, file));
  }
  const local = component(name, file);
  if (local !== undefined) return returned(local, file).flatMap((inner) => outside(inner, file));
  const line = file.getLineAndCharacterOfPosition(tag.getStart()).line + 1;
  return [`${file.fileName}:${line} <${name}> ${own.join(', ') || 'no style'}`];
}

/** What a page draws beside its root that stands outside the column. `FormPage` (#154) draws its root, the
 * scroll and the footer itself, so a screen answers for what it hands over: the content's style, and
 * what stands over the scroll and over the footer. A `SettingsPage` (#163) is handed nothing but what
 * stands in its scroll's content, whose column is the shell's own and is read in its file (`SHELLS`). */
function strays(root: ts.JsxElement, file: ts.SourceFile): string[] {
  const tag = root.openingElement;
  if (tag.tagName.getText() === 'SettingsPage') return [];
  if (tag.tagName.getText() !== 'FormPage') {
    return root.children.flatMap((child) => drawn(child, file)).flatMap((node) => outside(node, file));
  }
  const handed = (name: string) => {
    const found = tag.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);
    return drawn(found?.initializer, file).flatMap((node) => outside(node, file));
  };
  const content = stylesIn(attribute(tag, 'contentStyle')).some((style) => COLUMNED.has(style)) ? [] : [`${file.fileName} <FormPage> contentStyle`];
  return [...content, ...handed('top'), ...handed('notice')];
}

/** The components that draw a screen's root for it. */
const PAGE_COMPONENTS = new Set(['FormPage', 'SettingsPage']);

/** Every element that is a screen's root: it wears `styles.screen`, by itself or through `root`, or is a page component
 * that draws one. */
function roots(file: ts.SourceFile): ts.JsxElement[] {
  const found: ts.JsxElement[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node)) {
      const style = attribute(node.openingElement, 'style');
      if (PAGE_COMPONENTS.has(node.openingElement.tagName.getText()) || /\bstyles\.screen\b/.test(style) || (/\{root\}/.test(style) && /\bstyles\.screen\b/.test(declared('root', file)?.getText() ?? ''))) found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const read = (name: string, source: string) => ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

it('finds the screens and their roots', () => {
  expect(FILES.length).toBeGreaterThan(17);
  for (const name of [...FILES, ...PAGES]) {
    expect([name, roots(read(name, readFileSync(join(SCREENS, name), 'utf8'))).length > 0]).toEqual([name, true]);
  }
});

it('stands everything a screen draws in the column', () => {
  const found = [...[...FILES, ...PAGES].map((name) => join(SCREENS, name)), ...SHELLS].flatMap((path) => {
    const file = read(path, readFileSync(path, 'utf8'));
    return roots(file).flatMap((root) => strays(root, file));
  });
  expect([...new Set(found)]).toEqual([]);
});

// The shell answers for the pages that hand it their rows, so it is read as a screen is: a root, and
// a scroll whose content is the column.
it('reads the shell of the hub’s pages as a screen', () => {
  for (const path of SHELLS) {
    const file = read(path, readFileSync(path, 'utf8'));
    expect([path, roots(file).length]).toEqual([path, 1]);
  }
  const bare = read('x.tsx', 'const x = <View style={styles.screen}><ScrollView contentContainerStyle={styles.screen}>{children}</ScrollView></View>;');
  expect(roots(bare).flatMap((root) => strays(root, bare))).toHaveLength(1);
});

// The guard's own witnesses: lines the next screen could hold.
it.each([
  ['a bare view', '<View style={styles.mapHead} />'],
  ['a scroll view whose content is bare', '<ScrollView style={styles.settingsContent}><Text /></ScrollView>'],
  ['a bare branch of a ternary', '{open ? <View style={styles.formFooter} /> : <View />}'],
  ['a component of its own that draws a bare view', '<Head />'],
])('sees %s', (_name, jsx) => {
  const file = read('x.tsx', `function Head() { return <View />; }\nconst x = <View style={styles.screen}>${jsx}</View>;`);
  expect(roots(file).flatMap((root) => strays(root, file))).toHaveLength(1);
});

it.each([
  ['content that is bare', 'contentStyle={styles.screen}'],
  ['a bare way out', 'contentStyle={styles.settingsContent} top={<View />}'],
  ['a bare notice', 'contentStyle={styles.settingsContent} notice={failed && <View />}'],
])('sees %s on a form page', (_name, props) => {
  const file = read('x.tsx', `const x = <FormPage ${props}><View /></FormPage>;`);
  expect(roots(file).flatMap((root) => strays(root, file))).toHaveLength(1);
});
