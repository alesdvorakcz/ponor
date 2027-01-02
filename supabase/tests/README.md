# SQL tests for the Supabase migrations

A local harness for the server side of #54 and #55 (and anything after them): it builds a
database from the migrations in a throwaway Postgres and runs plain-SQL test cases
against it. **CI does not run it**; a PR that changes `supabase/` records its run
in the PR body.

## Setup

```sh
docker run -d --name ponor-pg14 -p 55414:5432 -e POSTGRES_PASSWORD=pg postgis/postgis:16-3.4
```

## Run

```sh
supabase/tests/run.sh fresh supabase/tests/own_versions.sql
supabase/tests/run.sh fresh supabase/tests/review.sql
supabase/tests/run.sh fresh supabase/tests/function_grants.sql
supabase/tests/run.sh fresh supabase/tests/moderation.sql
supabase/tests/run.sh fresh supabase/tests/admin.sql
supabase/tests/run.sh fresh supabase/tests/mail.sql
supabase/tests/run.sh fresh supabase/tests/start_over.sql
supabase/tests/run.sh fresh supabase/tests/names.sql
supabase/tests/run.sh fresh supabase/tests/website.sql
supabase/tests/run.sh fresh supabase/tests/center_sites.sql
supabase/tests/run.sh fresh supabase/tests/site_pictures.sql
supabase/tests/run.sh fresh supabase/tests/reviews.sql
supabase/tests/run.sh fresh supabase/tests/review_moderation.sql
supabase/tests/run.sh upgrade supabase/tests/review_moderation.sql
```

**Only the newest section's `upgrade` is current; every `fresh` is.** An upgrade proves a section
against the files of its own PR: it pastes the section onto `origin/main` and compares the result with
a fresh install of the working tree. Once a later section changes the files, an earlier section pasted
onto the newer `main` no longer gives that fresh install, and its run fails on the comparison, rightly.
So the `SECTION=54`, `55`, `56`, `57`, `60` and `14` upgrade runs are records of their PRs (each PR body
has its run): since #14 added file 14 none of the first five can pass, and once #14 was on `main` its own
partial paste could no longer be told from the whole. `SECTION=194`'s replaced them, `SECTION=147`'s
replaced it, `SECTION=229`'s replaced that one, `SECTION=181`'s replaced it in turn, `SECTION=196`'s replaced that, `SECTION=181b`'s replaced it, which changed file 16 alone, and
`SECTION=267`'s replaced that, `SECTION=43`'s replaced that one, which added
file 19 and changed files 2, 4 and 10, `SECTION=274`'s replaced it, which changed file 16 alone, and
`SECTION=43b`'s replaces that: #43's second part adds file 20 and changes files 12, 13 and 19.

Two environment variables choose what runs: `PONOR_PG_CONTAINER` (default `ponor-pg14`, the container
Setup starts) is the throwaway container, and `SECTION` (default `43b`, the newest section, so a bare
`upgrade` is the current one) is the issue whose *Applying #<SECTION>* the upgrade pastes. The
databases and state files are named after it: `ponor<SECTION>_fresh`, `ponor<SECTION>_upgrade`.

`fresh` drops and creates database `ponor<SECTION>_fresh`, applies `shim.sql` (fake
`auth.uid()` / `auth.users`, roles `anon` + `authenticated`, Supabase's schema grants
and default privileges, so revokes are tested for real, the two stamps of `auth.users` that file 14's
trigger listens to, and an empty `cron.job` for *Applying #57*'s and *#14*'s checks of the schedule: the
image has no `pg_cron`, `pg_net` or Vault, so files 12 and 14 schedule nothing, and `moderation.sql` and
`mail.sql` make their own stand-ins for `pg_net` and Vault), then every
`supabase/migrations/*.sql` in name order, each in one transaction, then the test
file. It stops on the first failure, names the file, and exits non-zero.

`upgrade` builds `ponor<SECTION>_upgrade` the way the owner's project is. For every section but 54:
`shim.sql`, the migration files as they are on `origin/main` (`PONOR_BASE` names another ref; they are
the files present there), `seed_upgrade_<SECTION>.sql` if it exists, then every `sql` block of
`supabase/README.md`'s *Applying #<SECTION>*, in order and as written there (a
`-- the whole of migrations/<file>` line becomes that file). A block that is a query is run and
shown; any other must be one transaction (`begin;` … `commit;`) and is pasted twice, and `state.sql`
and `snapshot.sql` show the second changed no row and nothing in the schema. The section's queries
— its checks — then run once more after a partial paste, on a database of their own,
`ponor<SECTION>_partial`, built the same way but with the section's blocks pasted without the files
they paste whole that the base has (a file new in the section stays, as if pasted alone; when every
file is new, as in #181, nothing of the section is pasted there). The checks
must answer otherwise than after the whole section, so a check that cannot tell a partial paste fails
the run. (Until #60 the partial paste put those files back as the base has them on the upgraded
database, rolled back; that cannot undo a revoke, since an older file's `revoke … from public`
restores nothing, so a section that only revokes could never pass it.) Then the schema dump is
compared with fresh's, and the test file runs.

`SECTION=54` keeps the extra steps #54 needed: files 1–9 on the base, the places `seed_upgrade.sql`
writes, the list query's `listed_at` going into the existing-places block with two places taken off
the list, `between_blocks.sql` after block 3 (an old build's push once the trigger is in), block 5
before block 4, which must refuse, block 5 without its guard followed by `wrong_order.sql` (what the
guard prevents), three careless pastes of the existing-places block (each refused and shown to change
nothing), `check_upgrade.sql` reading what became of the seeded places, and the whole section pasted
once more over the test's places, which must change nothing.

Both modes dump the schema (`state.sql`) before the test file, to
`${PONOR_STATE_DIR:-$TMPDIR}/ponor<SECTION>_<mode>.state`. `upgrade` compares its dump with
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
