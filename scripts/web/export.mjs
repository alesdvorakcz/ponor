// Builds the folder that is published as ponor.app: `npm run web:export` (#26, #229). Never
// `expo export` alone, which leaves out all but the first of these steps.
//
//   dist/app/   the app, built to stand at /app: every address in it begins there
//   dist/       what the domain itself answers with (`placeRoot.mjs`)
//
// **`/app` is said here and handed to the build**, which only this command does: `app.config.ts` takes
// it from `PONOR_WEB_BASE`, Expo puts it before the addresses it writes, and the app's own code reads
// it through `src/platform/webBase.ts`. A phone's build and the development server are given none. The
// files that cannot be told, because nothing builds them, name it themselves: `public/_headers`,
// `public/_redirects`, the auth mails and the link in the admin's morning mail (`supabase/`).
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { moveNodeModulesAssets } from './moveNodeModulesAssets.mjs';
import { placeRoot } from './placeRoot.mjs';
import { writeAppFiles } from './writeAppFiles.mjs';

const root = join(import.meta.dirname, '..', '..');
const dist = join(root, 'dist');

rmSync(dist, { recursive: true, force: true });
// What is typed after `--` goes to Expo: `npm run web:export -- --clear`.
const { status } = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', 'dist/app', ...process.argv.slice(2)], {
  cwd: root,
  env: { ...process.env, PONOR_WEB_BASE: '/app' },
  stdio: 'inherit',
});
if (status !== 0) process.exit(status ?? 1);

const rewritten = moveNodeModulesAssets(join(dist, 'app'));
console.log(`Moved the app's assets/node_modules to assets/npm; rewrote ${rewritten} file(s).`);
placeRoot(dist);
console.log(`Listed ${writeAppFiles(dist)} files in app/app-files.json.`);
