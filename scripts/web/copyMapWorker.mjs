// Puts MapLibre's worker where the browser's map asks for it: `public/maplibre-gl-worker.mjs`,
// served from the app's own origin (#26). `src/components/DiveMap.web.tsx` says why: MapLibre 6
// finds its worker through `import.meta.url`, which a Metro bundle does not have, so the app names
// the file instead (`setWorkerUrl`). Copied rather than committed, so it is always the installed
// package's own worker, the same version as the script that starts it. Run after every install
// (`postinstall`); `public/` is what Expo serves in development and copies into an export.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
mkdirSync(join(root, 'public'), { recursive: true });
copyFileSync(
  join(root, 'node_modules', 'maplibre-gl', 'dist', 'maplibre-gl-worker.mjs'),
  join(root, 'public', 'maplibre-gl-worker.mjs'),
);
