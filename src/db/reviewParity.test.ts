import { parseFunctionSql, readMigrationFile, readMigrations, splitStatements, splitTopLevel } from '../testing/migrationSql';

/**
 * **File 10 holds the review of new places: who is trusted, and what a pushed place becomes** (#54).
 *
 * `supabase/migrations/20260902090900_review.sql` keeps two tables no client may reach
 * (`contributors`, the admin's word on a diver; `review_settings`, how many approvals make one
 * trusted), the trust rule (`is_trusted`, run as its owner because it counts every diver's places),
 * the two doors a signed-in diver has to it (`caller_is_trusted`, `my_standing`), the trigger that
 * reads a pushed `status` as a wish (`place_review_status`), the push's two helpers
 * (`sync_hidden_place_ids`, `file_late_edit`), and the admin's side: six functions run
 * in Studio (approve, reject, merge, apply or reject a suggestion, erase) and the `review_queue` view.
 * Like the other parity suites this executes nothing: `supabase/tests/review.sql` runs the SQL on a
 * throwaway Postgres. This file holds the text to the properties that make a definer function and a
 * closed table safe.
 */

const FILE = '20260902090900_review.sql';
const sql = parseFunctionSql(readMigrationFile(FILE));
const statements = sql.statements.map((statement) => statement.toLowerCase());
const schema = readMigrations();
const everywhere = schema.statements.map((statement) => statement.toLowerCase());

const CLOSED = ['contributors', 'review_settings'];
const PLACE_TABLES = ['dive_sites', 'dive_centers'];

/** Each function file 10 declares, with its argument types as a revoke or grant names them. */
const FUNCTIONS: Record<string, string> = {
  'public.approvals_through_review': 'uuid',
  'public.is_trusted': 'uuid',
  'public.caller_is_trusted': '',
  'public.my_standing': '',
  'public.place_review_status': '',
  'public.sync_hidden_place_ids': 'text, uuid[]',
  'public.file_late_edit': 'text, uuid, jsonb',
  'public.approve_place': 'text, uuid',
  'public.reject_place': 'text, uuid, text',
  'public.merge_place': 'text, uuid, uuid',
  'public.apply_place_edit': 'text, uuid, jsonb',
  'public.reject_place_edit': 'text, uuid',
  'public.erase_place': 'text, uuid',
};

/** The admin's six (Studio's, and #56's wrappers call them as their owner): each takes the kind first, `site` or `centre`. */
const ADMIN = [
  'public.approve_place',
  'public.reject_place',
  'public.merge_place',
  'public.apply_place_edit',
  'public.reject_place_edit',
  'public.erase_place',
];

function fn(name: string) {
  const found = sql.functions.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No ${name} in ${FILE}`);
  return found;
}

/**
 * One function of file 12 (#57), read on its own: that file also holds a schema, tables and a view,
 * which the function reader is not taught, so the function's own statement is cut out of it first.
 */
function moderationFn(name: string) {
  const text = readMigrationFile('20260902091100_moderation.sql');
  const start = text.indexOf(`create or replace function ${name}(`);
  const end = text.indexOf('\n$$;', start);
  const found = start === -1 || end === -1 ? undefined : parseFunctionSql(text.slice(start, end + 4)).functions[0];
  if (found?.name !== name) throw new Error(`No ${name} in file 12`);
  return found;
}

function column(table: string, name: string): string | undefined {
  return schema.tables.find((candidate) => candidate.name === table)?.columns.find((c) => c.name === name)?.definition;
}

function columnsOf(table: string): string[] {
  const found = schema.tables.find((candidate) => candidate.name === table);
  if (!found) throw new Error(`No create table for ${table}`);
  return found.columns.map((c) => c.name);
}

/** The assignments of each `update public.<table> as p set … where p.id = …` in `body`, in order. */
function setLists(body: string, table: string): string[][] {
  const head = `update public.${table} as p set `;
  const lists: string[][] = [];
  for (let at = body.indexOf(head); at !== -1; at = body.indexOf(head, at + head.length)) {
    const start = at + head.length;
    lists.push(splitTopLevel(body.slice(start, body.indexOf(' where p.id = ', start))));
  }
  return lists;
}

/** File 6's allow-list for a kind, read out of `suggestible_fields` rather than copied. */
function suggestible(kind: 'site' | 'centre'): string[] {
  const body = parseFunctionSql(readMigrationFile('20260902090500_catalogue_rpcs.sql')).functions.find(
    (candidate) => candidate.name === 'public.suggestible_fields',
  )?.body;
  const list = new RegExp(`p_kind = '${kind}' then return array\\[([^\\]]*)\\]`).exec(body ?? '')?.[1];
  if (list === undefined) throw new Error(`No suggestible_fields list for ${kind}`);
  return [...list.matchAll(/'([a-z_]+)'/g)].map((match) => match[1] as string);
}

describe('file 10 keeps the review on the server (#54)', () => {
  it('declares its thirteen functions, each with an empty search_path', () => {
    expect(sql.functions.map((declared) => declared.name).sort()).toEqual(Object.keys(FUNCTIONS).sort());
    for (const declared of sql.functions) {
      expect(`${declared.name}: ${declared.attributes}`).toContain("set search_path = ''");
    }
  });

  it('runs the trust rule as its owner, and the push-side functions as the caller', () => {
    // `is_trusted` counts every diver's places and reads `contributors`, which no client may read:
    // it has to run as the owner, and `caller_is_trusted` is the narrow door to it (the caller's own
    // answer, never anybody else's). The trigger and `my_standing` need no rights of their own.
    expect(fn('public.is_trusted').attributes).toContain('security definer');
    expect(fn('public.caller_is_trusted').attributes).toContain('security definer');
    expect(fn('public.caller_is_trusted').body).toBe('select public.is_trusted(auth.uid());');
    expect(fn('public.my_standing').attributes).toContain('security invoker');
    expect(fn('public.my_standing').body).toBe(
      'declare v_uid uuid := (select auth.uid()); v_profile public.profiles%rowtype; begin ' +
        'if v_uid is not null and not exists (select 1 from public.profiles as p where p.id = v_uid) then ' +
        'insert into public.profiles (id) values (v_uid) on conflict (id) do nothing; end if; ' +
        'select p.* into v_profile from public.profiles as p where p.id = v_uid; ' +
        "return jsonb_build_object('trusted', public.caller_is_trusted(), 'suspended', moderation.caller_suspended(), " +
        "'username', v_profile.username, 'name', v_profile.display_name, " +
        "'share', v_profile.share, 'shows_name', v_profile.shows_name, 'shows_dives', v_profile.shows_dives); end;",
    );
  });

  it('reads file 12 only from plpgsql, which finds a name when it runs (#57)', () => {
    // A fresh build runs the files in order, and a `language sql` body is checked when it is
    // created: one that named `moderation.*`, `reports` or `edit_place` (file 12) would fail the
    // build. `is_trusted` is plpgsql too, for `contributors.suspended_at`, which a project from before
    // #57 gains by `alter table`.
    const naming = sql.functions
      .filter((declared) => /\bmoderation\.|\bpublic\.(reports|edit_place)\b/.test(declared.body))
      .map((declared) => declared.name);
    expect(naming.sort()).toEqual([
      'public.apply_place_edit',
      'public.erase_place',
      'public.file_late_edit',
      'public.merge_place',
      'public.my_standing',
      'public.place_review_status',
    ]);
    for (const name of [...naming, 'public.is_trusted']) {
      expect(`${name}: ${fn(name).attributes}`).toContain('language plpgsql');
    }
    expect(fn('public.place_review_status').attributes).toContain('security invoker');
    expect(fn('public.place_review_status').attributes).toMatch(/^returns trigger\b/);
  });

  it('revokes every function from public, anon and authenticated by name', () => {
    // By name, not only `from public`: on Supabase the project's default privileges grant both
    // client roles EXECUTE on every new function, and `from public` does not take that away (#60).
    for (const [name, args] of Object.entries(FUNCTIONS)) {
      expect(statements).toContain(`revoke all on function ${name}(${args}) from public, anon, authenticated`);
    }
  });

  it('grants caller_is_trusted, my_standing and the push\'s two helpers to a signed-in diver, and nothing else to anyone', () => {
    // `is_trusted` takes any diver's id, so it is granted to nobody; the trigger function needs no
    // grant to fire. `caller_is_trusted` is granted because the trigger calls it as the diver, and
    // `sync_hidden_place_ids` and `file_late_edit` because push_changes does (#54).
    expect(statements.filter((statement) => statement.startsWith('grant '))).toEqual([
      'grant execute on function public.caller_is_trusted() to authenticated',
      'grant execute on function public.my_standing() to authenticated',
      'grant execute on function public.sync_hidden_place_ids(text, uuid[]) to authenticated',
      'grant execute on function public.file_late_edit(text, uuid, jsonb) to authenticated',
    ]);
    expect(everywhere.filter((statement) => /^grant\b/.test(statement) && statement.includes('public.is_trusted('))).toEqual([]);
  });

  it.each(CLOSED)('closes %s: row-level security on, everything revoked, no policy, no grant', (table) => {
    expect(statements).toContain(`alter table public.${table} enable row level security`);
    expect(statements).toContain(`revoke all on table public.${table} from anon, authenticated`);
    expect(everywhere.filter((statement) => /^create policy\b/.test(statement) && statement.includes(` on public.${table} `))).toEqual([]);
    expect(everywhere.filter((statement) => /^grant\b/.test(statement) && statement.includes(`public.${table} `))).toEqual([]);
  });

  it("keeps a diver's trust with their account, and the count's fallback equal to its default", () => {
    expect(column('contributors', 'user_id')).toBe('uuid primary key references auth.users (id) on delete cascade');
    expect(column('contributors', 'trust')).toBe('text');
    const fallback = /coalesce\(\(select r\.trusted_after_approvals from public\.review_settings as r order by r\.id limit 1\), (\d+)\)/.exec(
      fn('public.is_trusted').body,
    )?.[1];
    expect(column('review_settings', 'trusted_after_approvals')).toBe(`integer not null default ${fallback}`);
    expect(fallback).toBe('3');
  });

  it('counts approvals through review on both place tables, and lets the admin override the count', () => {
    // The count has one owner, read by the rule and by the admin's queue alike.
    const count = fn('public.approvals_through_review').body;
    for (const table of PLACE_TABLES) {
      expect(count).toContain(`from public.${table} as p where p.created_by = p_user and p.approved_at is not null and p.approved_via = 'review'`);
    }
    const body = fn('public.is_trusted').body;
    expect(body).toContain("when 'always' then true when 'never' then false");
    expect(body).toContain('else public.approvals_through_review(p_user) >=');
    expect(body).not.toContain('approved_via');
    // A suspension (#57) outranks the admin's trust and the count: read first, it answers false.
    expect(body).toMatch(/c\.suspended_at is not null into v_trust, v_suspended .*? if v_suspended then return false; end if; return case v_trust when 'always'/);
    expect(sql.statements.filter((statement) => statement.includes(".approved_via = 'review'"))).toHaveLength(1);
  });
});

describe('the trigger is what decides a client-written status (#54)', () => {
  const trigger = fn('public.place_review_status');
  const rls = splitStatements(readMigrationFile('20260902090200_rls.sql'));

  it.each(PLACE_TABLES)('%s: the status a signed-in diver is granted meets the trigger on every write', (table) => {
    // `status` is granted for the push to carry the wish (file 3), and the grant reaches the table
    // through REST too; without the trigger a diver could write `active` on their own place.
    const grant = rls.find((statement) => new RegExp(`^grant insert \\(.*\\) on table public\\.${table} to authenticated$`).test(statement));
    const lists = /^grant insert \(([^)]*)\), update \(([^)]*)\)/.exec(grant ?? '');
    expect(splitTopLevel(lists?.[1] ?? '')).toContain('status');
    expect(splitTopLevel(lists?.[2] ?? '')).toContain('status');
    expect(statements).toContain(
      `create or replace trigger ${table}_review_status before insert or update on public.${table} for each row execute function public.place_review_status()`,
    );
  });

  it("passes the owner's writes through, and starts from the held row's review columns", () => {
    // Studio, the imports and the admin's functions write as the owner: their status stands. A
    // client's write keeps whatever the server holds in the four review columns.
    expect(trigger.body).toMatch(/^begin if current_user <> 'authenticated' then return new; end if;/);
    for (const name of ['approved_at', 'approved_via', 'rejected_at', 'rejection_note']) {
      expect(trigger.body).toContain(`new.${name} := old.${name};`);
      expect(trigger.body).toContain(`new.${name} := null;`);
    }
    expect(trigger.body).toContain("if old.approved_at is not null or old.status in ('merged', 'hidden') then new.status := old.status; return new; end if;");
  });

  it('reads a tombstone as no share, before the wish: the held status, or private, never approved', () => {
    const tombstone =
      "if new.deleted_at is not null then if tg_op = 'UPDATE' then new.status := old.status; else new.status := 'private'; end if; return new; end if;";
    const wish = trigger.body.indexOf("if new.status = 'private' or new.location is null then");
    expect(wish).toBeGreaterThan(-1);
    expect(trigger.body).toContain(tombstone);
    expect(trigger.body.indexOf(tombstone)).toBeLessThan(wish);
  });

  it('approves a trusted share without a listed word, and nothing else', () => {
    expect(trigger.body.match(/new\.approved_at := now\(\)/g)).toHaveLength(1);
    expect(trigger.body).toContain(
      "elsif public.caller_is_trusted() then if moderation.place_flagged(to_jsonb(new)) then new.status := 'pending'; " +
        "else new.status := 'active'; new.approved_at := now(); new.approved_via := 'trusted'; end if;",
    );
  });

  it('reads the wish in the order of spec §5.2: keep, suspended, rejected, trusted, anyone (#57)', () => {
    // A suspended diver's share is kept to them before anything else is asked, so neither a
    // rejection nor trust (which a suspension also takes away) can send it anywhere else.
    const order = [
      "if new.status = 'private' or new.location is null then new.status := 'private';",
      "elsif moderation.caller_suspended() then new.status := 'private';",
      "elsif new.rejected_at is not null then new.status := 'pending';",
      'elsif public.caller_is_trusted() then',
      "else new.status := 'pending'; end if; return new; end;",
    ].map((step) => trigger.body.indexOf(step));
    expect(order.filter((at) => at === -1)).toEqual([]);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe('the push asks which pushed places the diver may not see (#54)', () => {
  const hidden = fn('public.sync_hidden_place_ids');
  const rls = splitStatements(readMigrationFile('20260902090200_rls.sql'));

  it('runs as its owner, because RLS is what hides those places from the caller', () => {
    expect(hidden.attributes).toContain('security definer');
    expect(hidden.attributes).toMatch(/^returns uuid\[\]/);
    expect(hidden.args).toBe('p_table text, p_ids uuid[]');
  });

  it.each(PLACE_TABLES)("%s: answers exactly the handed ids file 3's SELECT policy hides from the caller", (table) => {
    // The policy shows a place once it has been public, or before that to its creator. Its
    // complement, with a null creator (an account deleted while the place waited) hidden too: the
    // policy reads `created_by = auth.uid()` as not true for it.
    expect(rls).toContain(
      `create policy ${table}_select_signed_in on public.${table} for select to authenticated ` +
        'using (approved_at is not null or created_by = (select auth.uid()))',
    );
    expect(hidden.body).toContain(
      `from public.${table} as p where p.id = any (p_ids) and p.approved_at is null and p.created_by is distinct from (select auth.uid())`,
    );
  });

  it('refuses a table it does not know rather than answering nothing', () => {
    expect(hidden.body).toContain("raise exception 'sync_hidden_place_ids: unknown table %', p_table using errcode = '22023';");
  });
});

/**
 * **No client role writes the suggestion tables** (the owner's call of 2026-12-07), so the push files
 * a late edit through `file_late_edit`, which runs as its owner. Granted to every signed-in diver, it
 * must file nothing the push would not: a place the caller sees and may not update, the allow-list,
 * no removed position, under the caller's name. `supabase/tests/review.sql` calls it directly.
 */
describe('the push files its late edits through file_late_edit (#54)', () => {
  const late = fn('public.file_late_edit');
  const rls = splitStatements(readMigrationFile('20260902090200_rls.sql'));
  const KINDS = [
    { kind: 'site', table: 'dive_sites', edits: 'site_edits', target: 'site_id' },
    { kind: 'centre', table: 'dive_centers', edits: 'center_edits', target: 'center_id' },
  ] as const;

  it('runs as its owner, for a signed-in caller, and refuses a kind it does not know', () => {
    expect(late.attributes).toContain('security definer');
    expect(late.attributes).toMatch(/^returns void\b/);
    expect(late.args).toBe('p_kind text, p_place_id uuid, p_fields jsonb');
    expect(late.body).toMatch(
      /^declare v_uid uuid := \(select auth\.uid\(\)\); .*?begin if v_uid is null then raise exception 'file_late_edit: no authenticated user' using errcode = '28000'; end if; if coalesce\(p_kind, ''\) not in \('site', 'centre'\) then raise exception 'file_late_edit: unknown kind %', p_kind using errcode = '22023'; end if;/,
    );
  });

  it('holds the fields to what a suggestion may say, as the suggest functions do', () => {
    expect(late.body).toContain(
      "if jsonb_typeof(p_fields) is distinct from 'object' or p_fields = '{}'::jsonb then raise exception",
    );
    expect(late.body).toContain(
      "if p_fields ? 'latitude' and jsonb_typeof(p_fields -> 'latitude') = 'null' or p_fields ? 'longitude' and jsonb_typeof(p_fields -> 'longitude') = 'null' then raise exception 'file_late_edit: a suggestion cannot remove a position' using errcode = '22023';",
    );
    expect(late.body).toContain('where k.key <> all (public.suggestible_fields(p_kind));');
    expect(late.body).toMatch(/if v_unknown is not null then raise exception [^;]* using errcode = '42703';/);
  });

  it.each(KINDS)("$kind: files only on a place file 3 shows the caller and its UPDATE policy refuses them", ({ table }) => {
    // Seen: the signed-in SELECT policy, so a call tells a diver nothing RLS hides. Held: the push's
    // rule, the UPDATE policy's own-row clause turned round, so a place they may edit is not a late
    // edit. Both read from file 3 rather than restated.
    const seen = /using \((.*)\)$/.exec(rls.find((statement) => statement.startsWith(`create policy ${table}_select_signed_in `)) ?? '')?.[1];
    const statuses = /and status in \(([^)]*)\)\)/.exec(rls.find((statement) => statement.startsWith(`create policy ${table}_update_creator `)) ?? '')?.[1];
    expect(seen).toBe('approved_at is not null or created_by = (select auth.uid())');
    expect(statuses).toBe("'pending', 'private'");
    expect(late.body).toContain(
      `v_held := exists (select 1 from public.${table} as p where p.id = p_place_id ` +
        'and (p.approved_at is not null or p.created_by = v_uid) ' +
        `and (p.approved_at is not null or p.status not in (${statuses ?? ''})));`,
    );
    expect(late.body).toContain(
      "if not v_held then raise exception 'file_late_edit: no % % held for the caller', p_kind, p_place_id using errcode = '23503'; end if;",
    );
  });

  it.each(KINDS)("$kind: files a late edit under the caller, with no note, and writes nothing else", ({ edits, target }) => {
    expect(late.body).toContain(
      `insert into public.${edits} (${target}, suggested_by, fields, note, origin) values (p_place_id, v_uid, p_fields, null, 'late edit') returning id into v_edit;`,
    );
    const columns = schema.tables.find((candidate) => candidate.name === edits)?.columns.map((c) => c.name) ?? [];
    expect([target, 'suggested_by', 'fields', 'note', 'origin'].filter((name) => !columns.includes(name))).toEqual([]);
  });

  it("files nothing for a suspended caller, whose edit is only their own version (#57)", () => {
    // The inserts sit inside the one branch a suspended caller does not take, so `v_edit` stays null
    // and file 11 writes the version with nothing waiting.
    expect(late.body).toMatch(
      /if not moderation\.caller_suspended\(\) then if p_kind = 'site' then insert into public\.site_edits .*? end if; end if; perform public\.write_late_version\(/,
    );
  });

  it('writes the two suggestion tables and nothing else', () => {
    expect([...late.body.matchAll(/\b(insert into|update|delete from) public\.([a-z_]+)/g)].map((match) => match[2])).toEqual([
      'site_edits',
      'center_edits',
    ]);
  });

  it("makes the late edit the caller's own version, waiting on it, in the version's word for a centre (#55)", () => {
    expect(late.body).toContain(
      "perform public.write_late_version(v_uid, case p_kind when 'centre' then 'center' else p_kind end, p_place_id, p_fields, v_edit);",
    );
  });
});

/**
 * **The admin's actions keep a diver's own version right** (#55). The version's `waiting` marks are
 * the server's word: applying or declining a suggestion takes its marks off its sender's version
 * (file 11's `clear_version_marks`), before the place is written so the fold trigger meets no stale
 * mark; a merge moves the merged place's versions to the survivor (`move_place_versions`).
 * `supabase/tests/own_versions.sql` runs them.
 */
describe("the admin's functions keep a diver's version right (#55)", () => {
  const CLEAR = 'if v_by is not null then perform public.clear_version_marks(v_by, v_place, p_edit_id); end if;';

  it.each([
    ['site_edits', 'site_id'],
    ['center_edits', 'center_id'],
  ] as const)('apply_place_edit reads the sender of %s and clears their marks before it writes the place', (edits, target) => {
    const body = fn('public.apply_place_edit').body;
    expect(body).toContain(
      `select e.${target}, e.fields, e.status, e.suggested_by into v_place, v_proposed, v_status, v_by from public.${edits} as e where e.id = p_edit_id;`,
    );
    expect(body).toContain(CLEAR);
    // The place is written by file 12's `edit_place` (#57), whose write fires the fold.
    expect(body.indexOf(CLEAR)).toBeGreaterThan(-1);
    expect(body.indexOf(CLEAR)).toBeLessThan(body.indexOf('perform public.edit_place('));
  });

  it.each([
    ['site_edits', 'site_id'],
    ['center_edits', 'center_id'],
  ] as const)('reject_place_edit reads the sender of %s and clears their marks', (edits, target) => {
    const body = fn('public.reject_place_edit').body;
    expect(body).toContain(
      `select e.status, e.${target}, e.suggested_by into v_status, v_place, v_by from public.${edits} as e where e.id = p_edit_id;`,
    );
    expect(body).toContain(CLEAR);
  });

  it('merge_place closes the merged place\'s open reports (#57) and moves the versions, the links (#196), the pictures (#267) and the reviews (#43) after the merge', () => {
    const body = fn('public.merge_place').body;
    expect(body).toMatch(
      / end if; update public\.reports as r set status = 'acted', closed_at = now\(\), updated_at = now\(\) where r\.kind = p_kind and r\.target_id = p_id and r\.status = 'open'; perform public\.move_place_versions\(p_id, p_into\); perform public\.move_center_site_links\(p_kind, p_id, p_into\); if p_kind = 'site' then perform public\.move_site_pictures\(p_id, p_into\); end if; perform public\.move_reviews\(p_kind, p_id, p_into\); end;$/,
    );
  });
});

describe("the admin's functions (Studio's, wrapped by #56)", () => {
  it.each(ADMIN)('%s runs as its owner, is granted to nobody and refuses a kind it does not know first', (name) => {
    // Owner-only is the whole access rule of the originals: revoked by name above, and no grant anywhere (#56's wrappers call them as their owner).
    const declared = fn(name);
    expect(declared.attributes).toContain('security definer');
    expect(declared.attributes).toMatch(/^returns void\b/);
    expect(declared.args).toMatch(/^p_kind text, /);
    const short = name.replace(/^public\./, '');
    expect(declared.body).toMatch(
      new RegExp(`^(declare .*? )?begin if coalesce\\(p_kind, ''\\) not in \\('site', 'centre'\\) then raise exception '${short}: unknown kind %', p_kind using errcode = '22023'; end if;`),
    );
    expect(everywhere.filter((statement) => /^grant\b/.test(statement) && statement.includes(`${name}(`))).toEqual([]);
  });

  it('stamps updated_at on every row it changes, a suggestion included, so phones pull it', () => {
    const updates = ADMIN.flatMap((name) =>
      [...fn(name).body.matchAll(/update public\.[a-z_]+ as [a-z] set [^;]*;/g)].map((match) => `${name}: ${match[0]}`),
    );
    // approve, reject, merge, apply, reject_place_edit and erase write one row per kind — apply the
    // suggestion, its place through file 12's `edit_place` (#57) — and merge also closes reports.
    expect(updates).toHaveLength(13);
    expect(updates.filter((update) => !update.includes('updated_at = now()'))).toEqual([]);
  });

  it('approves through review, and clears the rejection only the creator was told, its time and its note (Review Focus 3)', () => {
    const body = fn('public.approve_place').body;
    for (const table of PLACE_TABLES) {
      expect(body).toContain(
        `update public.${table} as p set status = 'active', approved_at = now(), approved_via = 'review', rejected_at = null, rejection_note = null, updated_at = now() where p.id = p_id;`,
      );
    }
    expect(body).toContain('if not v_located then raise exception');
  });

  it.each(['public.approve_place', 'public.reject_place'])('%s acts on a place in review only: pending, never approved, not deleted (R10b)', (name) => {
    // A place its creator deleted while it waited keeps `pending` (a tombstone is never a wish), so
    // the status alone would let a deleted place be published.
    const body = fn(name).body;
    expect(body).toContain('p.status, p.approved_at, p.deleted_at,');
    expect(body).toContain(
      `if v_status <> 'pending' or v_approved_at is not null or v_deleted_at is not null then raise exception '${name.replace(/^public\./, '')}: the % % is not in review (%)'`,
    );
  });

  it("refuses a rejection note past the column's cap, and erases a place nobody holds", () => {
    // A note longer than file 8 keeps would be cut without a word; the admin is told instead.
    const body = fn('public.reject_place').body;
    const cap = /new\.rejection_note := left\(new\.rejection_note, (\d+)\)/.exec(readMigrationFile('20260902090700_text_caps.sql'))?.[1];
    expect(cap).toBe('500');
    expect(body).toContain(`if length(v_note) > ${cap ?? ''} then raise exception`);
    expect(body).toContain("using errcode = '22001'");
    expect(body).toContain('if v_creator is null then perform public.erase_place(p_kind, p_id); return; end if;');
    for (const table of PLACE_TABLES) {
      expect(body).toContain(
        `update public.${table} as p set status = 'private', rejected_at = now(), rejection_note = v_note, updated_at = now() where p.id = p_id;`,
      );
    }
  });

  it('merges only into a public place of the same kind, and approves nothing', () => {
    // A survivor every phone receives is the only one two divers can both follow; a merge is not an
    // approval, so it never counts toward trust.
    const body = fn('public.merge_place').body;
    for (const table of PLACE_TABLES) {
      expect(body).toContain(
        `from public.${table} as p where p.id = p_into and p.approved_at is not null and p.status = 'active' and p.deleted_at is null`,
      );
      expect(body).toContain(`update public.${table} as p set status = 'merged', merged_into = p_into, updated_at = now() where p.id = p_id;`);
    }
    expect(body).toContain('if p_id = p_into then raise exception');
    expect(body).not.toMatch(/approved_(at|via) =/);
  });

  it("applies only what a suggestion may say, to the columns it names, and never removes a position", () => {
    // One write, two doors (#57): `apply_place_edit` checks its suggestion and that the place is
    // `active`, then writes through file 12's `edit_place`, the admin's own edit, which holds the rules.
    expect(fn('public.apply_place_edit').body).toContain('perform public.edit_place(p_kind, v_place, coalesce(p_fields, v_proposed));');
    expect(fn('public.apply_place_edit').body).not.toMatch(/update public\.dive_(sites|centers) /);
    const edit = moderationFn('public.edit_place');
    expect(edit.attributes).toContain('security definer');
    expect(everywhere.filter((statement) => /^grant\b/.test(statement) && statement.includes('public.edit_place('))).toEqual([]);
    const body = edit.body;
    expect(body).toContain('where k.key <> all (public.suggestible_fields(p_kind))');
    expect(body).toContain(
      "if p_fields ? 'latitude' and jsonb_typeof(p_fields -> 'latitude') = 'null' or p_fields ? 'longitude' and jsonb_typeof(p_fields -> 'longitude') = 'null' then raise exception",
    );
    for (const [table, kind] of [['dive_sites', 'site'], ['dive_centers', 'centre']] as const) {
      // Laid over the place as `sync_site` renders it, so a field not named keeps its value.
      expect(body).toContain(`select public.sync_site(to_jsonb(p), p.location) || p_fields into v_row from public.${table} as p where p.id = p_id;`);
      const written = (setLists(body, table)[0] ?? []).map((assignment) => assignment.split(' = ')[0]).sort();
      const fields = suggestible(kind).filter((field) => field !== 'latitude' && field !== 'longitude');
      expect(written).toEqual([...fields, 'location', 'updated_at'].sort());
    }
  });

  it.each(PLACE_TABLES)('erase_place: %s — every row that points at the place goes, and the row keeps no fact (R9)', (table) => {
    const body = fn('public.erase_place').body;
    expect(body).toContain('if v_approved_at is not null or v_creator is not null then raise exception');
    // Read from the schema: a table that comes to point at a place is one the erase has to answer
    // for. The place's own `merged_into` is the one reference kept: nothing points at a place that
    // was never public, since `merge_place` refuses such a survivor.
    const pointing = schema.tables.flatMap((candidate) =>
      candidate.columns
        .filter((c) => c.definition.includes(`references public.${table} (id)`))
        .map((c) => [candidate.name, c.name] as const),
    );
    expect(pointing.filter(([name]) => name !== table).length).toBeGreaterThan(0);
    for (const [name, pointer] of pointing) {
      if (name === table) {
        expect(pointer).toBe('merged_into');
        continue;
      }
      expect(body).toMatch(new RegExp(`delete from public\\.${name} as (\\w) where [^;]*\\b\\1\\.${pointer} = p_id`));
    }
    // Every column but the id, `created_at`, the status and `merged_into` is cleared — a set to
    // `'[]'`, its default — and the row is a tombstone stamped now. `created_by` and `approved_at`
    // are null already: the function refuses a place with either.
    const cleared = setLists(body, table)[0] ?? [];
    const kept = ['id', 'created_at', 'status', 'merged_into', 'created_by', 'approved_at'];
    expect(cleared.map((assignment) => assignment.split(' = ')[0]).sort()).toEqual(
      columnsOf(table).filter((name) => !kept.includes(name)).sort(),
    );
    for (const assignment of cleared) {
      const [name = '', value] = assignment.split(' = ');
      const expected = ['updated_at', 'deleted_at'].includes(name)
        ? 'now()'
        : column(table, name)?.includes("default '[]'::jsonb")
          ? "'[]'::jsonb"
          : 'null';
      expect(`${name} = ${value ?? ''}`).toBe(`${name} = ${expected}`);
    }
  });
});

describe('the review queue (#54)', () => {
  const views = everywhere.filter((statement) => /^create (or replace )?view\b/.test(statement));
  const view = views.find((statement) => statement.startsWith('create or replace view public.review_queue ')) ?? '';

  it('is one of three views, reads as whoever reads it, and is closed to every client', () => {
    // A view runs as its owner unless told otherwise, past RLS: `security_invoker` is the second
    // guard behind the revoke (#60), and no grant names it.
    expect(views.map((statement) => /^create (?:or replace )?view (\S+)/.exec(statement)?.[1])).toEqual([
      // File 19's: it filters for the caller and is read by that file's functions alone (reviewsParity.test.ts).
      'public.visible_reviews',
      // File 20's: the reviews an admin may read, never one at a place that is its creator's alone (#54).
      'public.admin_reviews',
      // File 20's since #43, which gave it reviews: a view binds its tables when it is created.
      'public.review_queue',
    ]);
    expect(view).toMatch(/^create or replace view public\.review_queue with \(security_invoker = true\) as /);
    expect(everywhere).toContain('revoke all on table public.review_queue from anon, authenticated');
    expect(everywhere.filter((statement) => /^grant\b/.test(statement) && statement.includes('review_queue'))).toEqual([]);
  });

  it('lists the places in review oldest first, each with its creator\'s approvals and what lies within 2 km', () => {
    for (const [alias, table] of [['s', 'dive_sites'], ['c', 'dive_centers']] as const) {
      expect(view).toContain(`from public.${table} as ${alias} where ${alias}.status = 'pending' and ${alias}.approved_at is null and ${alias}.deleted_at is null`);
      expect(view).toContain(`public.approvals_through_review(${alias}.created_by)`);
      expect(view).toContain(`from public.${table} as n where n.id <> ${alias}.id and n.deleted_at is null and (n.status = 'pending' or n.status = 'active' and n.approved_at is not null) and extensions.st_dwithin(n.location, ${alias}.location, 2000)`);
    }
    expect(view).toMatch(/order by q\.item, q\.created_at, q\.kind, q\.place_id$/);
  });

  it('lists the open suggestions with the place\'s current values beside the proposed ones', () => {
    for (const [edits, table, alias, key] of [
      ['site_edits', 'dive_sites', 's', 'site_id'],
      ['center_edits', 'dive_centers', 'c', 'center_id'],
    ] as const) {
      expect(view).toContain(`from public.${edits} as e join public.${table} as ${alias} on ${alias}.id = e.${key} where e.status = 'open'`);
      expect(view).toContain(`jsonb_object_agg(k.key, public.sync_site(to_jsonb(${alias}), ${alias}.location) -> k.key)`);
    }
  });
});

describe('a review in the queue (#43)', () => {
  const view = everywhere.find((statement) => statement.startsWith('create or replace view public.review_queue ')) ?? '';

  it('is there once, however many reports it has, and not when it is hidden, taken back or a suspended diver\'s', () => {
    expect(view).toContain("from public.admin_reviews as r where r.state <> 'hidden' and not exists (select 1 from public.contributors as s where s.user_id = r.user_id and s.suspended_at is not null)");
    expect(view).toContain("where o.kind = 'review' and o.target_id = w.id and o.status = 'open' order by o.created_at, o.id limit 1");
    expect(view).toContain("where w.reports > 0 or w.state = 'held' or w.update_held_at is not null");
  });

  it('is never one its writer took back or one at a private place, wherever an admin reads it', () => {
    const allowed = everywhere.find((statement) => statement.startsWith('create or replace view public.admin_reviews ')) ?? '';
    expect(allowed).toMatch(/^create or replace view public\.admin_reviews with \(security_invoker = true\) as /);
    expect(allowed).toContain('where not r.taken_back');
    expect(allowed).toContain("s.id = r.place_id and s.status <> 'private' and (s.approved_at is not null or s.deleted_at is null)");
    expect(allowed).toContain("c.id = r.place_id and c.status <> 'private' and (c.approved_at is not null or c.deleted_at is null)");
    expect(everywhere).toContain('revoke all on table public.admin_reviews from anon, authenticated');
    const reads = parseFunctionSql(readMigrationFile('20260902091200_admin.sql')).functions.find((declared) => declared.name === 'public.admin_diver');
    expect(reads?.body).toContain('from public.admin_reviews as r where r.user_id = p_user');
    expect(reads?.body).not.toContain('public.reviews');
  });

  it('is counted in the morning mail as it is listed', () => {
    expect(moderationFn('public.admin_summary').body).toContain("count(*) filter (where q.item = 'review'), count(*) filter (where q.item = 'review' and q.flagged)");
  });

  it('is hidden only with a reason, and every call asks who is calling first', () => {
    const file = parseFunctionSql(readMigrationFile('20260902091900_review_moderation.sql')).functions.filter((declared) => declared.name.startsWith('public.admin_'));
    expect(file.map((declared) => declared.name)).toEqual(['public.admin_review', 'public.admin_hide_review', 'public.admin_show_review', 'public.admin_dismiss_review']);
    for (const declared of file) {
      expect(`${declared.name}: ${declared.attributes}`).toContain('security definer');
      expect(declared.body).toMatch(/^(declare .*? )?begin perform public\.require_admin\(\);/);
    }
    expect(file[1]?.body).toContain("if v_reason is null then raise exception 'admin_hide_review: its writer is told why' using errcode = '22023'; end if;");
  });
});

describe('the daily summary (#57)', () => {
  it('is scheduled, like the mail warning (#14), only where pg_cron and pg_net are both on, and no other do block is', () => {
    // The parsers skip a `do` body (src/testing/migrationSql.ts), so the two blocks are pinned whole
    // here: a third one, or anything more in either, fails until somebody reads it.
    expect(everywhere.filter((statement) => /^do\b/.test(statement))).toEqual([
      "do $$ begin if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') " +
        "and exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net') then " +
        "perform cron.schedule('ponor-admin-summary', '0 6 * * *', 'select public.send_admin_summary()'); " +
        'end if; end $$',
      "do $$ begin if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') " +
        "and exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net') then " +
        "perform cron.schedule('ponor-mail-warning', '*/15 * * * *', 'select public.send_mail_warning()'); " +
        'end if; end $$',
    ]);
  });

  it("counts what the queue lists, and both functions are the owner's, run as their owner", () => {
    const summary = moderationFn('public.admin_summary');
    const send = moderationFn('public.send_admin_summary');
    for (const f of [summary, send]) {
      expect(f.attributes).toContain('security definer');
      expect(f.attributes).toContain("set search_path = ''");
    }
    expect(summary.attributes).toContain('stable');
    expect(summary.body).toContain('from public.review_queue as q');
    expect(everywhere).toContain('revoke all on function public.admin_summary() from public, anon, authenticated');
    expect(everywhere).toContain('revoke all on function public.send_admin_summary() from public, anon, authenticated');
    expect(everywhere.filter((statement) => /^grant\b/.test(statement) && statement.includes('summary'))).toEqual([]);
  });

  it('hands what it says to send_admin_mail, which looks for Vault and pg_net before it names them, and posts once, to Resend, with the three secrets', () => {
    expect(moderationFn('public.send_admin_summary').body).toContain(
      "public.send_admin_mail(v_summary ->> 'subject', v_summary ->> 'text')",
    );
    const body = moderationFn('public.send_admin_mail').body;
    const lookedUp = body.indexOf("pg_catalog.to_regclass('vault.decrypted_secrets') is null");
    const netLookedUp = body.indexOf("where n.nspname = 'net' and p.proname = 'http_post'");
    expect(lookedUp).toBeGreaterThan(-1);
    expect(netLookedUp).toBeGreaterThan(lookedUp);
    expect(body.indexOf('from vault.decrypted_secrets')).toBeGreaterThan(netLookedUp);
    expect(body.match(/net\.http_post\(/g)).toHaveLength(1);
    expect(body.indexOf('net.http_post(')).toBeGreaterThan(body.indexOf('from vault.decrypted_secrets'));
    expect(body).toContain("url := 'https://api.resend.com/emails'");
    for (const secret of ['ponor_summary_to', 'ponor_summary_from', 'ponor_mail_api_key']) {
      expect(body).toContain(`s.name = '${secret}'`);
    }
    expect(body).toContain('if v_to is null or v_from is null or v_key is null then');
  });
});
