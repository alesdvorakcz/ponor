// Can the scripts the agents run start at all? A checkout whose node_modules is older than a
// dependency (a pull, then no `npm install`) crashes them on load. That is this machine's problem and
// no site's, so next.mjs asks before it claims a site and fail.mjs before it logs a failure.
import path from 'node:path';

const AGENT_SCRIPTS = ['./page.mjs', './check.mjs', './finish.mjs'];
const ROOT = path.join(import.meta.dirname, '..', '..');

/** Null when every script the agents run loads; otherwise what failed and what to do, in one line. */
export async function preflight() {
  for (const script of AGENT_SCRIPTS) {
    try {
      await import(script);
    } catch (error) {
      const first = String(error?.message ?? error).split('\n')[0];
      return `The research scripts cannot start: ${first}. Run \`npm install\` in ${ROOT}, then start the batch again.`;
    }
  }
  return null;
}
