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
 * revoke rule for every file, a file added later included, keeps a guest's grants and a diver's to
 * one list each, and refuses any grant that would open functions without naming them.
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
 * call as the invoker, file 9's `site_details`, file 14's `mail_limit_reached` (#14): whoever
 * makes an account or asks for a new password is signed in to nothing yet, file 16's six
 * `website_*` (#181), which the public website asks without a session, and file 19's three reads of
 * reviews (#43): a guest reads what everybody reads. Everything else is a
 * signed-in diver's or the server's own.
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
  'public.mail_limit_reached',
  'public.website_index',
  'public.website_places',
  'public.website_site',
  'public.website_centre',
  'public.website_search',
  'public.website_look',
  'public.place_reviews',
  'public.review_list',
  'public.diver_reviews',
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

/**
 * **What only a signed-in diver may call**: file 4's push, pull, start over (#194) and the two helpers the push calls
 * as the diver; file 6's suggestions and account deletion; file 12's `report_place` (#57); file 8's
 * `cap_text_set`, which its triggers call as the pushing diver; file 10's four (#54) and file 11's
 * three (#55). Every function on none of the three lists (`ADMIN_CALLABLE` below is the third) is the server's own: no client role may call it — file
 * 12's admin functions and its daily summary (#57) among them. (`moderation.place_flagged` and
 * `caller_suspended` are granted to the diver in their own schema, which the API does not expose.)
 */
const DIVER_CALLABLE = [
  'public.sync_json_array',
  'public.sync_reject_unknown_keys',
  'public.push_changes',
  'public.pull_changes',
  'public.start_over',
  'public.suggestible_fields',
  'public.suggest_site_edit',
  'public.suggest_center_edit',
  'public.report_place',
  'public.delete_account',
  'public.cap_text_set',
  'public.caller_is_trusted',
  'public.caller_is_admin',
  'public.my_standing',
  'public.sync_hidden_place_ids',
  'public.file_late_edit',
  'public.place_value_equal',
  'public.version_home',
  'public.move_late_versions',
  // #147: the diver's two ways to change who they are to others, and the fold their write computes an
  // index over (file 15).
  'public.set_username',
  'public.set_name',
  'public.username_fold',
  // #43: what a diver shares and how they sign, a centre's review and an update, their own reviews, and
  // whom they block; and what `start_over` calls as the diver (file 19).
  'public.set_sharing',
  'public.save_center_review',
  'public.delete_center_review',
  'public.delete_my_center_reviews',
  'public.save_review_update',
  'public.my_reviews',
  'public.block_diver',
  'public.unblock_diver',
  'public.my_blocks',
];

/**
 * **What only the admin may call** (#56, file 13): the `admin_*` functions the web app's admin area
 * calls with a signed-in diver's session, each of which runs `require_admin` first and answers 42501
 * to anyone not in `admins`. They are granted to `authenticated` like a diver's, and the guard in
 * the body is what tells the admin from a diver. Every task that adds one appends its name here
 * (and to `test.admin_calls()` in supabase/tests/function_grants.sql). `require_admin` itself is on
 * no list: it is granted to nobody, and the admin functions call it as their owner.
 */
const ADMIN_CALLABLE: string[] = [
  'public.admin_close_review_note',
  'public.admin_mark_research',
  'public.admin_set_diver_note',
  'public.admin_set_trust',
  'public.admin_set_trusted_after',
  'public.admin_unmark_research',
  'public.admin_apply_place_edit',
  'public.admin_approve_place',
  'public.admin_close_report',
  'public.admin_edit_place',
  'public.admin_hide_place',
  'public.admin_merge_place',
  'public.admin_reinstate_diver',
  'public.admin_reject_place',
  'public.admin_reject_place_edit',
  'public.admin_suspend_diver',
  'public.admin_unhide_place',
  'public.admin_queue',
  'public.admin_research_notes',
  'public.admin_place',
  'public.admin_search_places',
  'public.admin_divers',
  'public.admin_keep_name',
  'public.admin_remove_name',
  'public.admin_new_username',
  'public.admin_diver',
  // #43: a review opened, hidden with a reason, shown, and its reports answered (file 20).
  'public.admin_review',
  'public.admin_hide_review',
  'public.admin_show_review',
  'public.admin_dismiss_review',
];

const declared: Declared[] = [];
const revokes: { readonly file: string; readonly statement: string }[] = [];
const grants: { readonly file: string; readonly statement: string }[] = [];
/** Every statement of every migration file, lowercased, with the file it is in. */
const everyStatement: { readonly file: string; readonly statement: string }[] = [];

for (const file of migrationFiles()) {
  for (const statement of splitStatements(readMigrationFile(file)).map((s) => s.toLowerCase())) {
    everyStatement.push({ file, statement });
    const header = /^create (?:or replace )?function ((?:public|moderation)\.[a-z_][a-z0-9_]*)\s*\(/.exec(statement);
    const name = header?.[1];
    if (header !== null && name !== undefined) {
      const open = header[0].length - 1;
      declared.push({ file, name, signature: `${name}(${typesOf(statement.slice(open + 1, matchParen(statement, open)))})` });
    }
    if (/^revoke\b.*\bon function\b/.test(statement)) revokes.push({ file, statement });
    if (/^grant\b.*\bon function\b/.test(statement)) grants.push({ file, statement });
  }
}

/** The function names a grant statement names, each as `public.<name>`. */
function grantedNames(statement: string): string[] {
  return [...statement.matchAll(/(public\.[a-z_][a-z0-9_]*)\(/g)].map((match) => match[1] ?? '');
}

/**
 * A grant or default that could hand a client role EXECUTE without naming one function: on every
 * function in a schema, as a default for functions created later, or on a routine or procedure,
 * the two other words Postgres takes for one.
 */
function isBlanketGrant(statement: string): boolean {
  return (
    /^alter default privileges\b/.test(statement) ||
    (/^grant\b/.test(statement) &&
      (/\bon all (functions|routines|procedures) in schema\b/.test(statement) || /\bon (routine|procedure)\b/.test(statement)))
  );
}

/** Every statement of every ```sql block in supabase/README.md: what the owner pastes. */
function readmePastes(): string[] {
  const text = fs.readFileSync(README, 'utf8');
  const blocks = [...text.matchAll(/^```sql\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? '');
  if (blocks.length === 0) throw new Error(`No sql blocks in ${README}`);
  return blocks.flatMap((block) => splitStatements(block)).map((statement) => statement.toLowerCase());
}

describe('who may call each server function (#60)', () => {
  it('reads every function the migration files create, each named in public', () => {
    // A reader that missed a function would pass every check below for it, so a second reader, a
    // line at a time, counts what each file creates; every `create function` sits at a line's start.
    for (const file of migrationFiles()) {
      const lines = readMigrationFile(file)
        .split('\n')
        .filter((line) => /^\s*create\s+(or\s+replace\s+)?function\b/i.test(line));
      // Unqualified, a function would land wherever the search path points, unseen by these checks;
      // `moderation` (#57) is the one other schema, closed to the API but for three grants (#57, #147).
      expect(lines.filter((line) => !/^create (or replace )?function (public|moderation)\.[a-z_][a-z0-9_]*\s*\(/i.test(line))).toEqual([]);
      expect(`${file}: ${declared.filter((d) => d.file === file).length}`).toBe(`${file}: ${lines.length}`);
    }
    expect(declared.length).toBeGreaterThan(40);
    expect(declared.map((d) => d.name)).toEqual(expect.arrayContaining([...GUEST_CALLABLE, ...DIVER_CALLABLE, ...ADMIN_CALLABLE]));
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
    const toAnon = grants.filter((g) => /\bto anon\b/.test(g.statement)).flatMap((g) => grantedNames(g.statement));
    expect(toAnon).toEqual(GUEST_CALLABLE);
    // Through PUBLIC a grant would reach `anon` without naming it.
    expect(grants.filter((g) => /\bto public\b/.test(g.statement))).toEqual([]);
  });

  it('grants a signed-in diver the guest\'s functions and their own, and the admin\'s, and nothing else (§5)', () => {
    const toDiver = grants.filter((g) => /\bauthenticated\b/.test(g.statement)).flatMap((g) => grantedNames(g.statement));
    expect([...toDiver].sort()).toEqual([...GUEST_CALLABLE, ...DIVER_CALLABLE, ...ADMIN_CALLABLE].sort());
    expect(toDiver.length).toBe(new Set(toDiver).size);
    // Every grant on a function names one of the two client roles; any other is on neither list.
    expect(grants.filter((g) => !/ to (anon, )?authenticated$/.test(g.statement))).toEqual([]);
  });

  it('never grants EXECUTE in bulk, as a default, or on a routine or procedure, in a file or in a paste', () => {
    // Each would open functions without naming them, where the lists above cannot see it.
    const blanket = [
      ...everyStatement.filter((s) => isBlanketGrant(s.statement)).map((s) => `${s.file}: ${s.statement}`),
      ...readmePastes()
        .filter(isBlanketGrant)
        .map((statement) => `supabase/README.md: ${statement}`),
    ];
    expect(blanket).toEqual([]);
  });

  it('grants nothing in a paste that the files do not grant', () => {
    // A README paste repeats a file's grants or a part of them; a grant to a client role there on a
    // function off the lists would open it on the project and in no file.
    const pasted = readmePastes().filter((statement) => /^grant\b.*\bon function\b/.test(statement));
    // Named roles only, as in the files: a grant to PUBLIC reaches `anon` without naming it.
    expect(pasted.filter((statement) => !/ to (anon, )?authenticated$/.test(statement))).toEqual([]);
    for (const statement of pasted) {
      const allowed = /\banon\b/.test(statement) ? GUEST_CALLABLE : [...GUEST_CALLABLE, ...DIVER_CALLABLE, ...ADMIN_CALLABLE];
      expect(`${statement}: ${grantedNames(statement).every((name) => allowed.includes(name))}`).toBe(`${statement}: true`);
    }
  });
});
