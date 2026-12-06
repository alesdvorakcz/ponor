import { parseFunctionSql, readMigrationFile, readMigrations, splitStatements, splitTopLevel } from '../testing/migrationSql';

/**
 * **File 10 holds the review of new places: who is trusted, and what a pushed place becomes** (#54).
 *
 * `supabase/migrations/20260902090900_review.sql` keeps two tables no client may reach
 * (`contributors`, the admin's word on a diver; `review_settings`, how many approvals make one
 * trusted), the trust rule (`is_trusted`, run as its owner because it counts every diver's places),
 * the two doors a signed-in diver has to it (`caller_is_trusted`, `my_standing`) and the trigger that
 * reads a pushed `status` as a wish (`place_review_status`). Like the other parity suites this
 * executes nothing: `supabase/tests/review.sql` runs the SQL on a throwaway Postgres. This file holds
 * the text to the properties that make a definer function and a closed table safe.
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
  'public.is_trusted': 'uuid',
  'public.caller_is_trusted': '',
  'public.my_standing': '',
  'public.place_review_status': '',
  'public.sync_hidden_place_ids': 'text, uuid[]',
};

function fn(name: string) {
  const found = sql.functions.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No ${name} in ${FILE}`);
  return found;
}

function column(table: string, name: string): string | undefined {
  return schema.tables.find((candidate) => candidate.name === table)?.columns.find((c) => c.name === name)?.definition;
}

describe('file 10 keeps the review on the server (#54)', () => {
  it('declares the five functions, each with an empty search_path', () => {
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
    expect(fn('public.my_standing').body).toBe("select jsonb_build_object('trusted', public.caller_is_trusted());");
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

  it('grants caller_is_trusted, my_standing and sync_hidden_place_ids to a signed-in diver, and nothing else to anyone', () => {
    // `is_trusted` takes any diver's id, so it is granted to nobody; the trigger function needs no
    // grant to fire. `caller_is_trusted` is granted because the trigger calls it as the diver, and
    // `sync_hidden_place_ids` because push_changes does (#54).
    expect(statements.filter((statement) => statement.startsWith('grant '))).toEqual([
      'grant execute on function public.caller_is_trusted() to authenticated',
      'grant execute on function public.my_standing() to authenticated',
      'grant execute on function public.sync_hidden_place_ids(text, uuid[]) to authenticated',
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
    const body = fn('public.is_trusted').body;
    for (const table of PLACE_TABLES) {
      expect(body).toContain(`from public.${table} as p where p.created_by = p_user and p.approved_at is not null and p.approved_via = 'review'`);
    }
    expect(body).toContain("when 'always' then true when 'never' then false");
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

  it('approves a trusted share and nothing else', () => {
    expect(trigger.body.match(/new\.approved_at := now\(\)/g)).toHaveLength(1);
    expect(trigger.body).toContain("elsif public.caller_is_trusted() then new.status := 'active'; new.approved_at := now(); new.approved_via := 'trusted';");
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
