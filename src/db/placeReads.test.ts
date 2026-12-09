import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import * as ts from 'typescript';

/**
 * **Every read of a place for the diver goes through the diver's version** (#55) — the census that
 * holds it there.
 *
 * `db/catalogue.ts` keeps the reads of a place *as held* — the query builders the live hooks
 * subscribe to, and the held lists the export reads — beside the reads that lay the diver's version
 * over it. A screen that reached for the held ones would show the public name where the diver wrote
 * their own, and nothing on screen would say so. So the names below may appear only in the files
 * that are allowed to read a place as held, each with its reason; anything else that wants a place
 * reads it through a hook or a one-shot read, which overlay.
 *
 * Read off the syntax tree rather than the text, so a comment that names one (the dive form's
 * docblocks do) is not a use, and an aliased or namespaced one is.
 */

const HELD_READS: ReadonlySet<string> = new Set([
  'diveSiteRowsQuery',
  'diveSiteRowQuery',
  'diveCenterRowsQuery',
  'diveCenterRowQuery',
  'listHeldDiveSites',
  'listHeldDiveCenters',
]);

/** Where a place is read as held, and why. Everything else reads the diver's version. */
const MAY_READ_HELD: Record<string, string> = {
  'db/catalogue.ts': 'The owner: it builds these reads, and its one-shot reads overlay them.',
  'db/useDiveSites.ts': 'Subscribes to the held rows and lays the diver’s versions over them in a memo.',
  'db/useDiveCenters.ts': 'Subscribes to the held rows and lays the diver’s versions over them in a memo.',
  'db/useDiveSite.ts': 'Subscribes to the held row and lays the diver’s version over it in a memo.',
  'db/useDiveCenter.ts': 'Subscribes to the held row and lays the diver’s version over it in a memo.',
  'db/usePlaceRow.ts': 'Subscribes to the held row and lays the diver’s version over it in a memo.',
  'db/usePlaceVersion.ts':
    'The place as held beside the diver’s version: the public values a field is measured against, what the Suggest page saves against, and Edit’s own place.',
  'db/exportSource.ts': 'The export’s own catalogue rows are the places as held; the versions go beside them.',
};

/** The folders whose files draw a place for the diver, and so must never read one as held. */
const ON_SCREEN = ['app', 'screens', 'components', 'domain', 'navigation', 'hooks'];

const SOURCE_ROOT = join(__dirname, '..');

/** Every app source under `dir`: the tests and the test-only folders left out. */
const appSources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return ['testing', '__mocks__', '__fixtures__'].includes(entry.name) ? [] : appSources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });

/** The held reads a source text names in code — an identifier, so not a comment. */
function heldReadsInText(file: string, text: string): string[] {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && HELD_READS.has(node.text)) found.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...found].sort();
}

const heldReadsIn = (file: string) => heldReadsInText(file, readFileSync(file, 'utf8'));

const pathOf = (file: string) => relative(SOURCE_ROOT, file).split(sep).join('/');

describe('who reads a place as held (#55)', () => {
  const files = appSources(SOURCE_ROOT);
  const readers = new Map(files.flatMap((file) => {
    const names = heldReadsIn(file);
    return names.length === 0 ? [] : [[pathOf(file), names] as const];
  }));

  it('no file that draws a place reads one as held', () => {
    const onScreen = files.filter((file) => ON_SCREEN.includes(pathOf(file).split('/')[0] ?? ''));
    // Floored, so a walk that found nothing cannot pass for a clean one.
    expect(onScreen.length).toBeGreaterThan(150);
    expect(onScreen.flatMap((file) => heldReadsIn(file).map((name) => `${pathOf(file)}: ${name}`))).toEqual([]);
  });

  it('only the files named here read a place as held, each for its reason', () => {
    expect([...readers.keys()].sort()).toEqual(Object.keys(MAY_READ_HELD).sort());
    expect(Object.values(MAY_READ_HELD).filter((why) => why.trim().length < 20)).toEqual([]);
  });

  it('sees a held read where there is one, aliased or not', () => {
    // The scanner's own witness: the hooks are known to use them, and a rename or an alias is still a use.
    expect(readers.get('db/useDiveSites.ts')).toEqual(['diveSiteRowsQuery']);
    expect(readers.get('db/exportSource.ts')).toEqual(['listHeldDiveCenters', 'listHeldDiveSites']);
    const probe = [
      "import { diveSiteRowQuery as row } from '../db/catalogue';",
      "import * as catalogue from '../db/catalogue';",
      'catalogue.listHeldDiveSites(db);',
      '// diveCenterRowsQuery, in a comment, is not a use',
    ].join('\n');
    expect(heldReadsInText('probe.ts', probe)).toEqual(['diveSiteRowQuery', 'listHeldDiveSites']);
  });
});
