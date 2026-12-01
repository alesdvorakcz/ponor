// Can the scripts the agents run start at all? A checkout whose node_modules is older than a
// dependency (a pull, then no `npm install`) crashes them on load. That is this machine's problem and
// no site's, so next.mjs asks before it claims a site and fail.mjs before it logs a failure.
import path from 'node:path';

const AGENT_SCRIPTS = ['./page.mjs', './check.mjs', './finish.mjs'];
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
      // Only a missing package is mended by npm install; a script that fails to parse, or whose
      // schema Ajv refuses at load, needs the script fixed.
      const todo = /^Cannot find package /.test(first)
        ? `Run \`npm install\` in ${ROOT}`
        : 'Fix the script';
      return `The research scripts cannot start: ${path.basename(script)} fails to load (${first}). ${todo}, then start the batch again.`;
    }
  }
  return null;
}
