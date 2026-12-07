# SQL tests for the Supabase migrations

A local harness for the server side of #54 (and anything after it): it builds a
database from the migrations in a throwaway Postgres and runs plain-SQL test cases
against it. **CI does not run it**; a PR that changes `supabase/` records its run
in the PR body.

## Setup

```sh
docker run -d --name ponor-pg54 -p 55454:5432 -e POSTGRES_PASSWORD=pg postgis/postgis:16-3.4
```

## Run

```sh
supabase/tests/run.sh fresh supabase/tests/review.sql
supabase/tests/run.sh upgrade supabase/tests/review.sql
```

`fresh` drops and creates database `ponor54_fresh`, applies `shim.sql` (fake
`auth.uid()` / `auth.users`, roles `anon` + `authenticated`, Supabase's schema grants
and default privileges, so revokes are tested for real), then every
`supabase/migrations/*.sql` in name order, each in one transaction, then the test
file. It stops on the first failure, names the file, and exits non-zero.

`upgrade` builds `ponor54_upgrade` the way the owner's project is: `shim.sql`, files
1–9 as they are on `origin/main` (`PONOR54_BASE` names another ref), the places
`seed_upgrade.sql` writes, then every `sql` block of `supabase/README.md`'s *Applying
#54*, in order and as written there — a `-- the whole of migrations/<file>` line becomes
that file, the list query's `listed_at` goes into the existing-places block, and two
places are taken off the list. Each paste runs twice, and `state.sql` and `snapshot.sql`
show the second changed no row and nothing in the schema. On the way, each rolled back or
refused and shown to change nothing: `between_blocks.sql` after block 3 (an old build's
push once the trigger is in); block 5 before block 4, which must refuse, and block 5
without its guard followed by `wrong_order.sql` (what the guard prevents); and three
careless pastes of the existing-places block. Then `check_upgrade.sql` reads what became
of the seeded places, the test file runs, and the whole section is pasted once more over
the test's places, which must change nothing.

Both modes dump the schema (`state.sql`) before the test file, to
`${PONOR54_STATE_DIR:-$TMPDIR}/ponor54_<mode>.state`. `upgrade` compares its dump with
fresh's and fails if they differ, so run `fresh` first.

## Writing cases

One block per case, preceded by an `\echo case: <name>` line. psql prints it, and run.sh shows the captured output when a file fails, so the last `case:` line above the error names the failing case (psql never prints SQL comments, so a `-- case:` comment would not). A name with an apostrophe goes in single quotes with the apostrophe doubled, `\echo 'case: a diver''s place'`: psql reads an unquoted one as the start of a quoted string and cuts the name there. Give each assert a specific message too:

```sql
\echo case: guests cannot read pending sites
do $$ begin
  perform test.as_guest();
  assert (select count(*) from public.dive_sites) = 0, 'guest sees rows';
  perform test.as_owner();
end $$;
```

`review.sql` defines the helpers `test.as_user(uuid)`, `test.as_guest()` and
`test.as_owner()`. They are plain functions: `set role` inside a function persists
for the session, so call them with `perform` / `select`. Always end a case with
`test.as_owner()` (also on the way out of a failed assert the session stops anyway).
