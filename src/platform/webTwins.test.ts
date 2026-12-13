import fs from 'node:fs';
import path from 'node:path';

/**
 * **A browser's twin never imports the phone's file it stands in for.** `thing.web.ts` that says
 * `from './thing'` reads, in the browser, as importing itself: Metro resolves `./thing` to the
 * `.web` file there. Jest and TypeScript resolve it to the phone's, so nothing here notices, and an
 * export built for production may not either, until something reads the value.
 * `cloud/authRedirect.web.ts` re-exported a constant that way, and the web app would not start in
 * development (*Maximum call stack size exceeded*, found 2026-12-13). What both need goes in a third
 * file; a type may still come from the twin, because `import type` is gone before Metro looks.
 */
const SRC = path.join(__dirname, '..');

const twins = fs
  .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.web\.tsx?$/.test(file) && !/\.test\./.test(file));

describe('the browser’s twins', () => {
  it('are found', () => {
    expect(twins.length).toBeGreaterThan(5);
  });

  it.each(twins)('%s takes nothing but types from the file it stands in for', (file) => {
    const text = fs.readFileSync(path.join(SRC, file), 'utf8');
    const own = path.basename(file).replace(/\.web\.tsx?$/, '');
    const statements = [...text.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+'([^']+)'/gm)];
    const fromItself = statements.filter(([statement, source]) => source === `./${own}` && !/^(import|export)\s+type\b/.test(statement));
    expect(fromItself.map(([statement]) => statement)).toEqual([]);
  });
});
