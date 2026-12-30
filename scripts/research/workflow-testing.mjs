// What the tests of the two workflows share (workflow.test.mjs, centre-workflow.test.mjs). A workflow
// runs only inside Claude Code's runtime, so its body is run here against stand-ins for what that gives it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.join(import.meta.dirname, '..', '..');
export const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

export function metaLiteral(text) {
  const m = /^export const meta = (\{[\s\S]*?\n\})\n/m.exec(text);
  assert.ok(m, 'the workflow starts with `export const meta = {` and closes it on a line of its own');
  return m[1];
}

/** An agent's file as its YAML frontmatter and its body. */
export function agentFile(name) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(`.claude/agents/${name}.md`));
  assert.ok(m, `${name}.md has YAML frontmatter`);
  const front = Object.fromEntries(
    m[1].split('\n').map((line) => /^(\w+):\s*(.*)$/.exec(line)).filter(Boolean).map((x) => [x[1], x[2].trim()]),
  );
  return { front, body: m[2] };
}

// As the runtime does: each item runs through every stage on its own, and a throw drops it to null.
const pipeline = (items, ...stages) =>
  Promise.all(
    items.map(async (item, i) => {
      let prev = item;
      for (const stage of stages) {
        try {
          prev = await stage(prev, item, i);
        } catch {
          return null;
        }
      }
      return prev;
    }),
  );

/** Runs a workflow's source with `answer(prompt, opts)` in place of its agents; what it returned, asked and logged. */
export async function runBody(source, { args, answer }) {
  const calls = [];
  const logs = [];
  const agent = async (prompt, opts = {}) => {
    calls.push({ prompt, opts });
    return answer(prompt, opts);
  };
  const body = source.replace(/^export const meta =/m, 'const meta =');
  const AsyncFunction = (async () => {}).constructor;
  const run = new AsyncFunction('agent', 'pipeline', 'phase', 'log', 'args', body);
  const result = await run(agent, pipeline, () => {}, (message) => logs.push(message), args);
  return { result, calls, logs };
}
