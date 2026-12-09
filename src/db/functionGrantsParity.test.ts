import fs from 'fs';
import path from 'path';

import { matchParen, migrationFiles, readMigrationFile, splitStatements, splitTopLevel } from '../testing/migrationSql';

/**
 * **Who may call each server function** (#60), read across every migration file and every paste
 * in `supabase/README.md`.
 *
 * A function Postgres creates is executable by PUBLIC, and on Supabase also by `anon` and
 * `authenticated` by name: the project's default privileges grant both client roles EXECUTE on
 * every new function in `public`. A `revoke … from public` takes away PUBLIC's and leaves those two
 * standing, so it closes nothing to a client. The owner's project showed it twice: `anon` held
 * EXECUTE on `cap_text_set` after file 8 went up (2026-12-01), and a call to `push_changes` with
 * the publishable key reached the function's own check for a session (2026-12-06). So every
 * function is revoked from all three by name, in the file that creates it, and granted back to
 * exactly the roles that need it. The per-file suites pin each file's grants; this one holds the
 * revoke rule for every file, a file added later included, and keeps a guest's grants to one list.
 *
 * Like the other parity suites it executes nothing. That the revokes take EXECUTE away is proven
 * on a throwaway Postgres with Supabase's default privileges (`supabase/tests/`, the PR records the
 * run), and on the project by *Applying #60*'s check.
 */

const README = path.join(__dirname, '..', '..', 'supabase', 'README.md');

/** The one form a revoke on a function takes: every role that may hold EXECUTE, by name. */
const REVOKED_FROM = 'from public, anon, authenticated';

/**
 * **What a guest may call** (§5, #28 and #91), in file order: file 4's catalogue download and the
 * three functions it renders rows with, file 6's three catalogue reads and the six helpers they
 * call as the invoker, and file 9's `site_details`. Everything else is a signed-in diver's or the
 * server's own.
 */
const GUEST_CALLABLE = [
  'public.iso_z',
  'public.sync_row',
  'public.sync_site',
  'public.pull_catalogue',
  'public.name_fold',
  'public.name_match_floor',
  'public.folded_names',
  'public.alt_names_fold',
  'public.alt_name_similarity',
  'public.best_alt_name',
  'public.search_sites',
  'public.search_centers',
  'public.similar_sites',
  'public.site_details',
];

interface Declared {
  readonly file: string;
  readonly name: string;
  /** `public.sync_reject_unknown_keys(text, jsonb, text[])`, as a revoke or a grant names it. */
  readonly signature: string;
}

/** The argument types of a declared argument list: names and defaults dropped. */
function typesOf(args: string): string {
  return splitTopLevel(args)
    .map((arg) => arg.replace(/\s+default\s+.*$/i, '').trim().split(/\s+/).slice(1).join(' '))
    .join(', ');
}

const declared: Declared[] = [];
const revokes: { readonly file: string; readonly statement: string }[] = [];
const grants: { readonly file: string; readonly statement: string }[] = [];

for (const file of migrationFiles()) {
  for (const statement of splitStatements(readMigrationFile(file)).map((s) => s.toLowerCase())) {
    const header = /^create (?:or replace )?function (public\.[a-z_][a-z0-9_]*)\s*\(/.exec(statement);
    const name = header?.[1];
    if (header !== null && name !== undefined) {
      const open = header[0].length - 1;
      declared.push({ file, name, signature: `${name}(${typesOf(statement.slice(open + 1, matchParen(statement, open)))})` });
    }
    if (/^revoke\b.*\bon function\b/.test(statement)) revokes.push({ file, statement });
    if (/^grant\b.*\bon function\b/.test(statement)) grants.push({ file, statement });
  }
}

/** Every statement of every ```sql block in supabase/README.md: what the owner pastes. */
function readmePastes(): string[] {
  const text = fs.readFileSync(README, 'utf8');
  const blocks = [...text.matchAll(/^```sql\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? '');
  if (blocks.length === 0) throw new Error(`No sql blocks in ${README}`);
  return blocks.flatMap((block) => splitStatements(block)).map((statement) => statement.toLowerCase());
}

describe('who may call each server function (#60)', () => {
  it('reads every function the migration files create', () => {
    // A reader that found nothing would pass every check below, so it must find the files' functions.
    expect(declared.length).toBeGreaterThan(40);
    expect(new Set(declared.map((d) => d.file)).size).toBeGreaterThan(4);
    expect(declared.map((d) => d.name)).toEqual(expect.arrayContaining(GUEST_CALLABLE));
  });

  it('revokes every function from public, anon and authenticated by name, in the file that creates it', () => {
    const missing = declared.filter(
      (d) => !revokes.some((r) => r.file === d.file && r.statement === `revoke all on function ${d.signature} ${REVOKED_FROM}`),
    );
    expect(missing.map((d) => `${d.file}: ${d.signature}`)).toEqual([]);
  });

  it('never revokes a function from fewer roles, in a file or in a paste', () => {
    // `from public` alone, or `from public, anon`, reads as closed and leaves a client role EXECUTE.
    const fewer = [
      ...revokes.map((r) => `${r.file}: ${r.statement}`),
      ...readmePastes()
        .filter((statement) => /^revoke\b.*\bon function\b/.test(statement))
        .map((statement) => `supabase/README.md: ${statement}`),
    ].filter((statement) => !statement.endsWith(` ${REVOKED_FROM}`));
    expect(fewer).toEqual([]);
  });

  it('revokes only functions the files create, and each once', () => {
    const named = revokes.map((r) => /on function (\S+\(.*\)) from /.exec(r.statement)?.[1]);
    expect(named.filter((signature) => !declared.some((d) => d.signature === signature))).toEqual([]);
    expect(named.length).toBe(new Set(named).size);
  });

  it('grants a guest the catalogue reads and nothing else (§5)', () => {
    const toAnon = grants
      .filter((g) => /\bto anon\b/.test(g.statement))
      .map((g) => /on function (public\.[a-z_][a-z0-9_]*)\(/.exec(g.statement)?.[1]);
    expect(toAnon).toEqual(GUEST_CALLABLE);
    // Through PUBLIC a grant would reach `anon` without naming it.
    expect(grants.filter((g) => /\bto public\b/.test(g.statement))).toEqual([]);
  });
});
