// Where the research data lives. It is a separate private repo (ponor-research), because it holds
// other people's page text that this public repo must never carry.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function researchRepo({ argv, env, cwd }) {
  const i = argv.indexOf('--repo');
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  if (env.PONOR_RESEARCH_DIR) return env.PONOR_RESEARCH_DIR;
  // The git common dir is the main checkout's .git even from a worktree, so the sibling folder is
  // the same wherever the script runs from.
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd,
    encoding: 'utf8',
  }).trim();
  return path.join(path.dirname(path.dirname(common)), 'ponor-research');
}

/**
 * A queue key, the only thing the scripts take a site by: it goes into file names and shell commands.
 * An OpenStreetMap element, or our own id for a marked place that has none (#148).
 */
export const SITE_KEY = /^(osm:(node|way|relation)\/[0-9]+|site:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

// A key like 'osm:node/123' is not a safe file name; ':' and '/' become '_'.
export function fileOf(key) {
  return key.replace(/[:/]/g, '_');
}

// The pages a researcher could not read for one site, a JSON line each (#129). The reader writes it,
// the finish folds it into the result.
export const readsFile = (workDir, key) => path.join(workDir, `${fileOf(key)}.reads.jsonl`);

export function repoPaths(repo) {
  return {
    queue: path.join(repo, 'queue.jsonl'),
    regions: path.join(repo, 'regions.json'),
    sites: path.join(repo, 'sites'),
    work: path.join(repo, 'work'),
    marked: path.join(repo, 'work', 'marked.jsonl'),
    cache: path.join(repo, '.cache', 'pages'),
    state: path.join(repo, 'state'),
    failures: path.join(repo, 'state', 'failures.jsonl'),
  };
}
