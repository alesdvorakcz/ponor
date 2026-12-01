// Loading an Overpass response, shared by the measurement, the import and the research queue.
import { readFileSync } from 'node:fs';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const USER_AGENT = 'ponor-osm-measure/1.0';
const TIMEOUT_MS = 600_000;

// The scripts are CLIs: a failed load ends the run with a message, it is not recovered from.
export const fail = (message) => {
  console.error(`Overpass: ${message}`);
  process.exit(1);
};

/**
 * The remark of a query Overpass stopped (a timeout, out of memory), or null. Such an answer still
 * holds what was found so far, so the remark is the only sign that it is partial.
 */
export const runtimeError = (data) =>
  typeof data?.remark === 'string' && data.remark.includes('runtime error') ? data.remark : null;

/**
 * `--input <file>` in `argv` reads a saved response; otherwise `dive-features.overpassql` is
 * posted to Overpass (takes 2–3 minutes).
 */
export const loadOverpass = async (argv = process.argv) => {
  const inputAt = argv.indexOf('--input');
  if (inputAt !== -1) {
    const file = argv[inputAt + 1];
    if (file === undefined) {
      console.error('--input needs a file: node scripts/osm/measure.mjs --input saved.json');
      process.exit(1);
    }
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  const query = readFileSync(new URL('./dive-features.overpassql', import.meta.url), 'utf8');
  const response = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error) => fail(`request failed: ${error.message}`));
  if (!response.ok) fail(`answered HTTP ${response.status}`);
  return response.json();
};

/** A node's own coordinates, a way's or relation's centre, or null. */
export const position = (element) =>
  element.lat !== undefined
    ? { latitude: element.lat, longitude: element.lon }
    : element.center
      ? { latitude: element.center.lat, longitude: element.center.lon }
      : null;
