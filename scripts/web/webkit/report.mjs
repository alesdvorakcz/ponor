// Summarises one run of `harness.swift` (#151). Usage: node scripts/web/webkit/report.mjs <out.json>
//
// The line that matters is the first: how long the page's main thread took at worst to answer from
// outside, which is how long a click would have waited. Before #151, Safari's first launch reached
// 14.8 s four times; with the fix it stays under 0.1 s. A synchronous call that never answered
// (`lost`) is the deadlock itself: expo-sqlite gives up on it after 15 s.
import { readFileSync } from 'node:fs';

const run = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const page = run.page ?? {};
const sync = page.sync ?? {};
const latency = run.inputLatency ?? [];
const worst = latency.reduce((max, [, ms]) => Math.max(max, ms), 0);
const slow = latency.filter(([, ms]) => ms > 200).map(([t, ms]) => `${t.toFixed(1)} s: ${Math.round(ms)} ms`);
const rpc = page.rpc ?? [];

console.log(`main thread, worst answer from outside: ${Math.round(worst)} ms${slow.length ? ` (over 200 ms at ${slow.join(', ')})` : ''}`);
console.log(`synchronous calls: ${sync.count ?? 0}, ${Math.round(sync.total ?? 0)} ms in all`);
console.log(`calls that never answered: ${(sync.lost ?? []).length}`);
for (const [at, ms, key] of sync.lost ?? []) console.log(`  at ${at} ms, given up after ${ms} ms: ${key}`);
console.log(`app's first text: ${page.appText ?? '—'} ms`);
if (rpc.length > 0) {
  const last = rpc.at(-1);
  console.log(`RPC calls: ${rpc.length}, first at ${rpc[0].start} ms, last answered at ${last.answered ?? last.failed ?? '—'} ms`);
}
for (const [at, kind, text] of page.errors ?? []) console.log(`console ${kind} at ${at} ms: ${text}`);
if (run.error) console.log(`harness: ${run.error}`);
