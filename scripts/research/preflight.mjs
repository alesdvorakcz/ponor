// Can the scripts the agents run start at all? A checkout whose node_modules is older than a
// dependency (a pull, then no `npm install`) crashes them on load. That is this machine's problem and
// no site's, so next.mjs asks before it claims a site and fail.mjs before it logs a failure.
import path from 'node:path';

const AGENT_SCRIPTS = ['./page.mjs', './check.mjs', './regions.mjs', './finish.mjs'];
const ROOT = path.join(import.meta.dirname, '..', '..');

/**
 * Null when every script the agents run loads; otherwise which one failed, why, and what to do, in
 * one line. `load` stands in for import() in tests.
 */
export async function preflight({ load = (script) => import(script) } = {}) {
  for (const script of AGENT_SCRIPTS) {
    try {
      await load(script);
    } catch (error) {
      const first = String(error?.message ?? error).split('\n')[0];
      const name = path.basename(script);
      // npm install first for any load error: a package bumped by a pull fails with other words than
      // a missing one (an export it no longer has, a new subpath). What it does not mend, a script
      // that fails to parse or a schema Ajv refuses, is the named script's to fix.
      return `The research scripts cannot start: ${name} fails to load (${first}). Run \`npm install\` in ${ROOT}; if it still fails, fix ${name}. Then start the batch again.`;
    }
  }
  return null;
}
