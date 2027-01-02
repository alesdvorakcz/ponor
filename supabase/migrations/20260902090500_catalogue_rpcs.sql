-- Ponor · M2c, extended by M2j · 6 of 6 — the catalogue RPCs of DESIGN.md §5
--
--   name_fold(text)         §10's "`zelezna` finds `Železná`", server-side (M2j). The one
--                           place a name is folded before it is compared, and the IMMUTABLE
--                           wrapper the trigram indexes below are built over.
--   name_match_floor()      The fuzzy cut-off, written once for both of its readers.
--   folded_names(jsonb), alt_names_fold(jsonb), alt_name_similarity(jsonb, text),
--   best_alt_name(jsonb, text)
--                           #31: a site's other names, folded by one owner for the index
--                           and for every reader — see the block above them.
--   search_sites(...)       §2.3's ONLINE SUPPLEMENT to on-device autocomplete, and §5's
--                           "sites near me". Fuzzy match on the name or any other name
--                           (pg_trgm) and/or a radius around a point (PostGIS), best first,
--                           capped.
--   search_centers(...)     The same for dive centres (M2j). §2.3 promises live search for
--                           "a site or center" and §5's RPC list had only the first half.
--   similar_sites(...)      §5's dedupe: "before saving a new entry, a fuzzy check suggests
--                           near-matches", and the same check re-run against a site that has
--                           just been pushed. One function, both callers — see below. Since
--                           #31 it runs both ways: the name against other names, and the
--                           site's other names against names (a signature change, dropped
--                           and re-created there), and says which other name a match came
--                           through (`matched_name`, beside each row).
--   suggest_site_edit(...)  §5's "everyone else taps *suggest a correction*", landing in the
--                           review queue file 5 creates; suggest_center_edit is the same for a
--                           centre, and suggestible_fields(kind) is the one allow-list (#54).
--   delete_account()        §8's in-app account deletion, "a hard App Store requirement".
--
-- It also carries the GIN trigram indexes: the two over names, which file 2 used to hold, and
-- #31's over a site's other names. They index `name_fold(name)` rather than `name` (and
-- `alt_names_fold(alt_names)`), they have to come after the function they call, and an index
-- over an expression no query compares is one the planner will never reach for — so the fold,
-- unindexed, turns both searches into sequential scans over the whole catalogue.
--
-- **None of this has ever been run against Postgres.** Nobody working in this repository has
-- credentials for the project and none will be added (supabase/README.md, "Keys"). Grammar
-- is checked offline with libpg_query, and what these functions NAME is tied to the schema by
-- src/db/catalogueRpcParity.test.ts. Neither is a server, and four things in this file are
-- unprovable from here in particular; they are called out where they occur.
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHY EVERYTHING HERE IS `security invoker` EXCEPT THREE FUNCTIONS.
--
-- `dive_sites` is a community table with RLS on it, and file 3 decides who may read it: every
-- signed-in user, and since #28 a guest too (`anon`, SELECT only, through policies of its own).
-- M2a had kept it from `anon` on the reasoning that opening it later is two statements and
-- closing it after a scrape impossible; #28 is that opening, made in file 3, where it can be
-- read. **A `security definer` function over that table is how such a decision quietly
-- changes without being made there**: the function would run as its owner, RLS would not apply
-- to it, and every row — a place in review included (#54) — would be readable by anyone who
-- could call it. So the catalogue functions run as the caller, file 3's SELECT
-- policies apply to every statement in them, and the decision stays in file 3. `dive_centers` is the same
-- table under a different name (file 2 gives it the same shape and file 3 the same policy),
-- so `search_centers` inherits the decision rather than reopening it.
--
-- `delete_account` is the first exception. It has to delete a row from
-- `auth.users`, which no client role may touch, so it runs as its owner — and everything
-- that follows from that is treated as a hazard rather than a convenience:
--   · it takes NO ARGUMENTS AT ALL, so there is no parameter through which another diver's
--     account could be named. The account it deletes is `auth.uid()` and can be nothing else.
--   · every statement in it that reads a table carries `= v_uid` in its own `where`, because
--     RLS is not there to add one. A count with a missing `where` would report the whole
--     catalogue back to the caller; a DELETE with one missing would be somebody else's logbook.
--   · it contains exactly one statement that writes anything itself, and that statement names
--     `auth.users`. What happens to the other seven tables is decided by their foreign keys
--     in file 2, not by a list here — see the block above the function. The places nobody else
--     ever saw are erased after it by file 10's `erase_place` (#54), for the ids it collected.
--
-- `suggest_site_edit` and `suggest_center_edit` run as their owner too, since #54 (the owner's
-- call of 2026-12-07): no client role may insert into the suggestion tables (file 5), so the
-- checks below are the only way in. They read the catalogue only to find their target, and that
-- read says what file 3 would: the place the phone named must be one the caller can see (public
-- once, or theirs), and the place filed on must be public now. A hidden place is the same 23503
-- as no place, and the answer is the id the phone sent and nothing else. A suspended caller (#57)
-- gets that same answer and nothing is filed: no check, no row, no waiting mark. The phone drops a
-- row as sent on that answer, on every build, so a suspended diver's queue never stops on a
-- refusal; the suspension is read through file 12's `moderation.caller_suspended`, which comes
-- after this file and is found when the function runs (`plpgsql`).
--
-- Every function is `set search_path = ''` with `public.`, `auth.` and `extensions.` names
-- spelled out; unqualified names are `pg_catalog` built-ins, which are searched implicitly
-- even then. Execute is revoked from PUBLIC, `anon` and `authenticated` by name (#60) and
-- granted back by name — to `authenticated`, and to `anon` for the catalogue reads and their
-- helpers alone (#28), matching file 3 and file 4.
--
-- `volatile` on every function a client calls, as in file 4, and for the same reason:
-- volatility decides which HTTP verbs PostgREST accepts, and supabase-js calls an RPC with
-- POST. The honest marking for the read-only ones would be `stable`; the safe one is the
-- default, and being wrong here is a call that 404s rather than a call that lies.
--
-- **The exceptions are `name_match_floor`, `name_fold` and #31's four other-name helpers, and
-- all are `immutable` because something needs them to be.** The floor is a constant the planner
-- may fold into a query; `name_fold` and `alt_names_fold` are INDEX EXPRESSIONS, and Postgres
-- refuses to build one over anything less than immutable (the other three helpers are what
-- `alt_names_fold` and the score beside it are made of, and which name that score is). None is
-- a function a client ever calls over HTTP, so the PostgREST argument above does not reach
-- them. See the block above `name_fold` for why the marking is honest rather than a convenient
-- lie — it is the one place in these migrations where being wrong would produce wrong answers
-- instead of an error.
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHAT THE `extensions` SCHEMA COSTS, since file 1 installs all three extensions into it and
-- this is the file that actually uses them.
--
-- A FUNCTION is easy: `extensions.similarity(...)`, `extensions.st_dwithin(...)`, qualified
-- outright. An OPERATOR is not, and this is the trap worth naming: `name % query` resolves
-- through the `search_path`, and the `search_path` here is EMPTY. A bare `%` would not
-- resolve at all — the failure is loud, at create time, but only if someone runs the file —
-- so pg_trgm's operator is written the long way, `operator(extensions.%)`. That form is what
-- lets the GIN trigram indexes below (`dive_sites_name_fold_trgm_idx` and its centre twin)
-- actually be used; `similarity(...) >= floor` alone cannot use an index. Since M2j those
-- indexes are over `public.name_fold(name)`, so the LEFT SIDE of every `%` has to be written
-- that same way too — an index the query no longer matches is not an error, only a scan.
--
-- The `%` operator's own cut-off is the session GUC `pg_trgm.similarity_threshold`, whose
-- default is 0.3 — and `public.name_match_floor()` below is written to be exactly that
-- number, so the index pre-filter and this file's contract agree. If that GUC is ever RAISED
-- on this project, the pre-filter narrows past the floor and both functions quietly return
-- less; the remedy is one line (`alter role authenticated set pg_trgm.similarity_threshold =
-- 0.3;`). Deliberately not set inside these functions: a `SET pg_trgm.*` in a function
-- definition depends on the extension's GUC being registered when the statement is parsed,
-- and that is precisely the kind of thing nobody here can test.
--
-- **#31's `%>` is the one exception, and it is a call, not a `SET` clause.** Word similarity's
-- cut-off is a second GUC, `pg_trgm.word_similarity_threshold`, whose default is 0.6 — above
-- the floor, so unlike `%` it would narrow the pre-filter past what the floor promises. So
-- `search_sites` and `similar_sites` set it from `name_match_floor()` with `set_config(…, true)`
-- as their bodies run, which depends on nothing being registered when the file is pasted (an
-- unregistered name is held as a placeholder that pg_trgm takes up when it loads).
--
-- The PostGIS half has the same shape and one unverifiable point. `extensions.st_dwithin` is
-- called qualified, but PostGIS's own SQL body then resolves the `&&` index operator itself;
-- PostGIS 3 schema-qualifies those internally, so this should hold under an empty
-- `search_path`. **This is the statement to watch when the file is first pasted in.** If it
-- raises `operator does not exist`, the one-word fix is `set search_path = extensions` on the
-- three functions that call it — still a pinned path, still not the mutable one Supabase's
-- linter flags.


-- ─── name_fold — how a name is read before it is matched, and the one place that says ─────
--
-- §10, since M1: "`zelezna` finds `Železná`". `domain/search.ts`'s `foldForMatching` is the
-- client's half of that sentence and this is the server's. It exists because the two halves
-- disagreeing is not a cosmetic difference: §2.3 makes live search a SUPPLEMENT to what the
-- device already answers, so a query that finds a site here and not there — or there and not
-- here — is one feature giving two answers, which is §4.1's defining defect wearing a
-- language it is hard to notice in.
--
-- **What was actually wrong, measured rather than assumed.** Trigram similarity is tolerant
-- of an accent by accident and not by design: on the owner's project `similarity('Sarka',
-- 'Šárka')` is 0.333 against `name_match_floor()`'s 0.3. That clears by 0.033 on a
-- five-letter word with ONE accent; *Divoká Šárka* typed as *Divoka Sarka* has two and does
-- not clear at all. So the server was already failing exactly the names §10 named.
--
-- ── WHY THIS IS `IMMUTABLE` WHEN `unaccent` IS NOT, WHICH IS THE WHOLE DIFFICULTY ─────────
--
-- `extensions.unaccent(text)` is **STABLE**, not immutable, because the one-argument form
-- looks its dictionary up through the `search_path` at call time and a dictionary can be
-- redefined. Postgres will not put a STABLE function in an index expression, and without an
-- index this fold turns both search functions into sequential scans over the whole catalogue
-- — which looks perfectly fine on ten sites and is the only thing that matters at ten
-- thousand. So an IMMUTABLE wrapper is not a nicety here; it is the difference between the
-- fold being affordable and not.
--
-- **The marking is honest only because the dictionary is named.** This calls the TWO-argument
-- form with `'extensions.unaccent'::regdictionary` written out, so there is no search_path
-- lookup left to vary: the result can change only if somebody edits the `unaccent.rules` file
-- on the server's disk, or redefines the dictionary with `alter text search dictionary`.
-- Either is a deployment act rather than a query-time dependency, and if one ever happened
-- the remedy is `reindex index public.dive_sites_name_fold_trgm_idx` — the same obligation
-- every expression index in every schema already carries.
-- Marking the one-argument form immutable would be a lie, and lying here would produce wrong
-- ANSWERS rather than an error, because the planner is entitled to believe it.
--
-- **It will not be inlined**, which is the trap this recipe is usually caught by. Postgres
-- inlines simple SQL functions, and an inlined body is only as immutable as what it calls —
-- an index would then stop being used with nothing to say so. Two independent things stop it
-- here: `inline_function` refuses to inline an IMMUTABLE function whose body contains a
-- mutable one (that check exists precisely to protect this pattern), and it refuses any
-- function carrying a `SET` clause, which every function in this file has. Both are facts
-- about Postgres rather than about this SQL, so neither is checkable from here; `explain`
-- on the first real search is what confirms the index is being used.
--
-- ── WHAT THE FOLD IS, PIECE BY PIECE, AND WHERE IT DIFFERS FROM THE CLIENT'S ──────────────
--
--   btrim      — the same trim `foldForMatching` opens with, so `nullif(name_fold(p_query),
--                '')` below is the whole of "is this query empty", in one expression rather
--                than a trim here and a fold there.
--   normalize  — to NFC, so a name that arrived decomposed (a paste out of macOS; some IMEs)
--                is composed before the dictionary is consulted. `unaccent`'s rules are keyed
--                on precomposed characters, so WITHOUT this line a decomposed `Železná` is
--                left completely unfolded and stored beside a precomposed one that folds —
--                two rows the catalogue cannot tell apart and search treats as unrelated.
--                The client's `normalize('NFD')` is the same insurance from the other end.
--   unaccent   — the rule table above.
--   lower      — outermost, because the table maps `Æ` to `AE` and a fold that returned an
--                uppercase letter would not match a lowercased query.
--
-- **The two folds are not the same function and cannot be made so.** The client strips
-- combining marks (U+0300–U+036F); this applies a rule table that also rewrites letters with
-- no decomposition at all — `ø`→`o`, `ß`→`ss`, `æ`→`ae`, `ł`→`l`. They agree on Czech, which
-- is what §10 asked for, and on every accented Latin-1 vowel. `src/domain/search.test.ts`
-- pins each known divergence by name; copying this dictionary into JavaScript would be a
-- second copy of a table Postgres itself refuses to call immutable.
create or replace function public.name_fold(p_text text)
  returns text
  language sql
  immutable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select lower(
           extensions.unaccent('extensions.unaccent'::regdictionary, normalize(btrim(p_text), nfc))
         );
$$;


-- ─── the trigram indexes, over the expression the queries actually compare ────────────────
--
-- Here rather than in file 2 because they reference `name_fold` above and a table file 2
-- creates, and a function has to exist before an index can call it.
--
-- **The old pair indexed the raw name and is dropped**, not left standing. After this file no
-- query compares `name` itself, so those indexes would be maintained on every write and read
-- by nothing. Dropping them is also what makes this file's effect complete on a project that
-- has already had file 2 applied — the owner pastes files 1 and 6 and needs no other change.
--
-- The expression has to be written the same way here and in every `where` below or the
-- planner will not match them, which is the silent half of this change: a mismatch costs no
-- error and no wrong answer, only a sequential scan. That is why both sides say
-- `public.name_fold(...)` and neither spells the fold out inline.
drop index if exists public.dive_sites_name_trgm_idx;
drop index if exists public.dive_centers_name_trgm_idx;

create index if not exists dive_sites_name_fold_trgm_idx
  on public.dive_sites using gin (public.name_fold(name) extensions.gin_trgm_ops);
create index if not exists dive_centers_name_fold_trgm_idx
  on public.dive_centers using gin (public.name_fold(name) extensions.gin_trgm_ops);


-- ─── a site's other names — folded by one owner, for the index and for every reader ──────
--
-- #31 gives a site `alt_names`, a jsonb list of the other names it goes by — *Stone Gate* for
-- *Kamena vrata* — and a diver who knows it by one of them has to find it here as well as on
-- the device (`alsoCalled`, src/domain/search.ts, is that half), and the duplicate check has to
-- meet it there too (`similar_sites`, below, which also folds a NEW site's other names through
-- `folded_names`). Four small functions, each answering one question, so the index and every
-- query read the list the same way:
--
--   folded_names(list)               every name in the list, folded by `name_fold` — the one
--                                    fold — distinct, with blanks dropped. Only strings count:
--                                    a list from another client's build may hold a number or a
--                                    `null`, and the device skips both, so a search here does too.
--                                    Anything that is not an array is no names, rather than an
--                                    error from `jsonb_array_elements` that would fail every
--                                    search reaching the row (#31's review focus 1).
--   alt_names_fold(list)             those names joined with spaces — the INDEX EXPRESSION, so a
--                                    trigram index can hold a whole list as one text.
--   alt_name_similarity(list, query) the best trigram similarity of the query to any ONE of
--                                    them; null for a site with none. What the score reads and
--                                    what the floor is compared with — per name, never against the
--                                    joined text, where the other names would dilute the match.
--   best_alt_name(list, query)       WHICH one that is, as stored and trimmed — what `similar_sites`
--                                    reports when a site came near through an other name (the
--                                    owner's call, 2026-11-17: *Did you mean “Stone Gate” (also
--                                    called Kamena vrata)?*). The one reader besides `folded_names`
--                                    that folds, because `folded_names` keeps only the folds and a
--                                    diver is shown the name as written: so it reads the list with
--                                    the same guards — strings only, a non-list is no names, a
--                                    blank is none — folds each with the same `name_fold` and scores
--                                    it as `alt_name_similarity` does, so its name scores exactly
--                                    that one's best. A tie goes to the name listed first; null for
--                                    a site with none, or for no query.
--
-- **Why a word-similarity pre-filter, `%>`, and not `%`.** The index can only hold the joined
-- names, and plain similarity against a join of three names is the query against all of them at
-- once — a perfect match on one is diluted by the other two. Word similarity asks whether the
-- query matches some stretch of the joined text, which is the question; and it is never below
-- the similarity to the one name that stretch is, so pre-filtering by it at the floor cannot
-- drop a row the per-name check would keep. `search_sites` and `similar_sites` set its cut-off
-- (below).
--
-- All four are IMMUTABLE for `name_fold`'s reason — one is an index expression, the others are
-- what it and the score beside it are made of — and honestly so: they call `name_fold`, the
-- jsonb functions and pg_trgm's `similarity`, all immutable, and `array_to_string`, which
-- Postgres marks STABLE only because some element types print differently by setting; `text`
-- does not. `set search_path = ''` keeps them from being inlined, as it keeps `name_fold`.
create or replace function public.folded_names(p_names jsonb)
  returns text[]
  language sql
  immutable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select coalesce(array_agg(distinct folded order by folded), '{}'::text[])
    from (select public.name_fold(value #>> '{}') as folded
            from jsonb_array_elements(case when jsonb_typeof(p_names) = 'array' then p_names else '[]'::jsonb end)
           where jsonb_typeof(value) = 'string') as names
   where folded <> '';
$$;

create or replace function public.alt_names_fold(p_alt_names jsonb)
  returns text
  language sql
  immutable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select array_to_string(public.folded_names(p_alt_names), ' ');
$$;

create or replace function public.alt_name_similarity(p_alt_names jsonb, p_folded text)
  returns double precision
  language sql
  immutable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select max(extensions.similarity(name, p_folded))::double precision
    from unnest(public.folded_names(p_alt_names)) as name;
$$;

create or replace function public.best_alt_name(p_alt_names jsonb, p_folded text)
  returns text
  language sql
  immutable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select btrim(value #>> '{}')
    from jsonb_array_elements(case when jsonb_typeof(p_alt_names) = 'array' then p_alt_names else '[]'::jsonb end)
           with ordinality as names(value, ordinal)
   where p_folded is not null
     and jsonb_typeof(value) = 'string'
     and public.name_fold(value #>> '{}') <> ''
   order by extensions.similarity(public.name_fold(value #>> '{}'), p_folded) desc, ordinal
   limit 1;
$$;

-- Over the expression `search_sites` compares, written the same way, for the name index's
-- reason above: a mismatch is no error, only a scan.
create index if not exists dive_sites_alt_names_fold_trgm_idx
  on public.dive_sites using gin (public.alt_names_fold(alt_names) extensions.gin_trgm_ops);


-- ─── name_match_floor — the one place the fuzzy cut-off is written down ───────────────────
--
-- §4.1: one owner per rule. This number decides two different things — which sites `search_
-- sites` offers a diver who is typing, and which sites `similar_sites` calls a possible
-- duplicate — and if the two ever disagreed, autocomplete would offer a site that the dedupe
-- check would then refuse to warn about. That is a silent, confusing failure and it is one
-- literal apart, which is exactly the shape of drift §4.1 exists to name.
--
-- 0.3 because that is pg_trgm's own `similarity_threshold` default, so this floor and the
-- `operator(extensions.%)` pre-filter agree by construction rather than by coincidence. Note
-- what trigram similarity does NOT do: two or three characters share almost no trigrams with
-- a longer name, so a diver who has typed `sh` gets nothing back from here. That is correct
-- and is why §2.3 makes the on-device history and catalogue the FIRST answer and this one a
-- supplement — a supplement that stays quiet until the query is long enough to mean something.
--
-- **STILL 0.3 AFTER THE FOLD, and that was a question rather than an omission** (M2j). The
-- fold changes what this number is doing, so it is worth saying what it now does and does not
-- have to absorb. `Sarka` against `Šárka` was 0.333 — the accent cost roughly two thirds of
-- the similarity, and 0.3 was silently paying for that as well as separating a near-match
-- from noise. Folded, the pair is 1.0, and this number is back to its one job.
--
-- So the fold makes 0.3 MORE right, not less, in both directions. Downward: the reason
-- somebody would have argued for lowering it — that real Czech names were falling through —
-- is gone, and lowering it would be actively wrong, because the `%` pre-filter's own cut-off
-- is the session GUC `pg_trgm.similarity_threshold` at 0.3 and a floor beneath that would let
-- this file promise rows the index has already refused to hand it. Upward: two names that
-- differ only by accents are not similar names, they are the same name, so nothing that
-- folding newly admits is a false positive worth raising the bar against. What folding does
-- move is `similar_sites`' sensitivity — `Divoka Sarka` will now be offered as a possible
-- duplicate of `Divoká Šárka`, which is precisely the duplicate §5 asks it to catch.
create or replace function public.name_match_floor()
  returns double precision
  language sql
  immutable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select 0.3::double precision;
$$;


-- ─── search_sites — §2.3's live supplement, and §5's "sites near me" ──────────────────────
--
-- §2.3: "Typing a site or center searches your own history first, then the on-device copy of
-- the community catalogue — both instant and fully offline. **Live search adds anything newer
-- when online.**" So this SUPPLEMENTS the device's own answer and never replaces it, and the
-- consequence for the return shape is the whole design of it: the client has to be able to
-- merge these rows into what it already holds, by `id`, without a second code path.
--
-- **So a row from here is byte-for-byte a row from `pull_changes`** — same `public.sync_site`
-- renderer, same latitude/longitude pair in place of the PostGIS point, same ISO-Z timestamp
-- spelling (§7). One writer for a catalogue row on the client, not one per source (§4.1). It
-- also means these rows are safe to upsert by comparing `updated_at`, exactly like pulled
-- ones — and that the client must NOT advance `last_pulled_at` on the strength of a search,
-- which returns a filtered subset and would step the watermark past everything it filtered out.
--
-- WHAT IT WILL NOT SHOW, and the contrast with `pull_changes` is deliberate. A pull delivers
-- tombstoned, `merged` and `hidden` rows because the device has to be TOLD about them. A
-- search offers a diver something to pick, so it offers only rows that are not tombstoned and
-- whose status a place can be picked in — offering a merged duplicate would re-create the
-- duplicate an admin has just merged away. Those are `active`, and since #54 `pending` and
-- `private` too: file 3's SELECT policy leaves a place in review or kept private to its
-- creator, and their own place has to be found as they type. Nobody else's is.
--
-- THE TWO CRITERIA ARE INDEPENDENT AND AT LEAST ONE IS REQUIRED. A query filters by name; a
-- position filters by radius (and excludes sites with no pin, which cannot be near anything).
-- Both given means both apply, ranked by name first and distance second. Neither given raises
-- rather than returning the catalogue: a function that answers "everything" to an empty
-- question is a mistake waiting for a caller with an empty text field.
create or replace function public.search_sites(
  p_query text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_radius_m double precision default 50000,
  p_limit integer default 20
)
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  -- Folded HERE, once, and compared against a folded name below — §4.1's "both sides go
  -- through it", which is the whole of what makes a fold a rule rather than a convenience.
  -- `name_fold` trims, so this one expression is also the empty-query test it used to need
  -- a separate `btrim` for.
  v_query text := nullif(public.name_fold(p_query), '');
  v_point extensions.geography;
  v_radius_m double precision := least(greatest(coalesce(p_radius_m, 50000), 0), 500000);
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_rows jsonb;
begin
  -- No session is asked for (#28): a guest searches the catalogue too, and what comes back is
  -- what file 3's SELECT policies let the caller read — the guest ones for `anon`.

  if p_latitude is not null and p_longitude is not null then
    -- ST_MakePoint takes (X, Y) = (LONGITUDE, LATITUDE), as in file 4. Backwards is the
    -- classic silent PostGIS bug: every result comes from the wrong hemisphere and nothing
    -- raises, so the order is asserted in src/db/catalogueRpcParity.test.ts.
    v_point := extensions.st_setsrid(
      extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography;
  end if;

  if v_query is null and v_point is null then
    raise exception 'search_sites: needs a query, a position, or both' using errcode = '22023';
  end if;

  -- **The `%>` pre-filter's cut-off, taken from the floor** (#31). It is the GUC
  -- `pg_trgm.word_similarity_threshold`, 0.6 by default — twice the floor — and left there it
  -- would drop an other name the floor keeps: *Stone* would find *Kamena vrata* on the device and
  -- not here. At the floor it cannot, for the reason above `folded_names`. A call rather than the
  -- `set` clause this file's header declines: it runs when the body does, not when the file is
  -- pasted, and `true` keeps it to this call's transaction rather than a pooled connection.
  -- Unprovable from here, like the rest of the GUC story; `explain analyze` on a search by an
  -- other name is what confirms it.
  perform set_config('pg_trgm.word_similarity_threshold', public.name_match_floor()::text, true);

  -- The CTE picks and ranks ids; the join renders whole rows. Splitting it that way is what
  -- keeps `to_jsonb(s)` the PURE table row — a CTE that carried the score would put it in the
  -- payload, and the client would be storing a search artefact in its catalogue copy.
  --
  -- A site matches by its name or by any of its other names (#31), and scores by whichever is
  -- the better match, so a site found by *Stone Gate* ranks as high as one named it.
  with matches as (
    select s.id as site_id,
           case
             when v_query is null then null
             else greatest(
               extensions.similarity(public.name_fold(s.name), v_query)::double precision,
               public.alt_name_similarity(s.alt_names, v_query))
           end as score,
           case
             when v_point is null or s.location is null then null
             else extensions.st_distance(s.location, v_point)
           end as distance_m
      from public.dive_sites as s
     where s.deleted_at is null
       and s.status in ('active', 'pending', 'private')
       and (
         v_query is null
         or (
           s.name is not null
           and public.name_fold(s.name) operator(extensions.%) v_query
           and extensions.similarity(public.name_fold(s.name), v_query) >= public.name_match_floor()
         )
         or (
           public.alt_names_fold(s.alt_names) operator(extensions.%>) v_query
           and public.alt_name_similarity(s.alt_names, v_query) >= public.name_match_floor()
         )
       )
       and (
         v_point is null
         or (s.location is not null and extensions.st_dwithin(s.location, v_point, v_radius_m))
       )
     order by score desc nulls last, distance_m asc nulls last, s.id
     limit v_limit
  )
  select coalesce(
           jsonb_agg(public.sync_site(to_jsonb(s), s.location)
                     order by m.score desc nulls last, m.distance_m asc nulls last, s.id),
           '[]'::jsonb)
    into v_rows
    from matches as m
    join public.dive_sites as s on s.id = m.site_id;

  return v_rows;
end;
$$;


-- ─── search_centers — the other half of §2.3's sentence, which §5's list never had ────────
--
-- §2.3: "Typing a site **or center** searches your own history first, then the on-device copy
-- of the community catalogue… Live search adds anything newer when online." §5's RPC list
-- names `search_sites` and nothing for centres, so until now a centre typed online was
-- answered only from the device's own copy — which is fully offline-correct and silently
-- misses everything added since that device last pulled. M2c found the gap and recorded it in
-- §5 as belonging "to whichever task first makes online search real"; this is that task.
--
-- **A mirror of `search_sites`, deliberately, down to the argument list.** Same criteria and
-- the same rule that at least one of them is required, same clamps, same `status`/tombstone
-- filter, same `security invoker` so file 3's SELECT policy still decides who reads the
-- catalogue, same empty `search_path` with `extensions.`-qualified operators, and the same
-- accent fold on both sides of the name comparison. A centre and a site are the same kind of
-- community row (file 2 gives them the same shape, §5 covers them in one sentence), so a
-- client that has written the merge for one has written it for the other.
--
-- Rendered with `public.sync_site` although the name says site: that function is the one
-- place a PostGIS point becomes §6's latitude/longitude pair, and `pull_changes` already
-- calls it for `dive_centers` for exactly this reason. One writer for a catalogue row on the
-- client, not one per source (§4.1) — and the client must not advance `last_pulled_at` on
-- the strength of a search here either, for the reason `search_sites` gives.
--
-- **What is deliberately NOT here is `similar_centers`.** §5 asks for the fuzzy duplicate
-- check about a *site* — "before saving a new entry, a fuzzy check suggests near-matches" —
-- and the symmetric centre version is another forty lines with no §5 sentence behind it yet.
-- It is reported rather than assumed; `create or replace function` adds a function freely, so
-- nothing about doing it later is more expensive than doing it now.
create or replace function public.search_centers(
  p_query text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_radius_m double precision default 50000,
  p_limit integer default 20
)
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  v_query text := nullif(public.name_fold(p_query), '');
  v_point extensions.geography;
  v_radius_m double precision := least(greatest(coalesce(p_radius_m, 50000), 0), 500000);
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_rows jsonb;
begin
  -- No session is asked for, as in `search_sites` (#28).

  if p_latitude is not null and p_longitude is not null then
    -- (LONGITUDE, LATITUDE), as everywhere else in these migrations. Backwards is silent.
    v_point := extensions.st_setsrid(
      extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography;
  end if;

  if v_query is null and v_point is null then
    raise exception 'search_centers: needs a query, a position, or both' using errcode = '22023';
  end if;

  with matches as (
    select c.id as center_id,
           case
             when v_query is null then null
             else extensions.similarity(public.name_fold(c.name), v_query)::double precision
           end as score,
           case
             when v_point is null or c.location is null then null
             else extensions.st_distance(c.location, v_point)
           end as distance_m
      from public.dive_centers as c
     where c.deleted_at is null
       and c.status in ('active', 'pending', 'private')
       and (
         v_query is null
         or (
           c.name is not null
           and public.name_fold(c.name) operator(extensions.%) v_query
           and extensions.similarity(public.name_fold(c.name), v_query) >= public.name_match_floor()
         )
       )
       and (
         v_point is null
         or (c.location is not null and extensions.st_dwithin(c.location, v_point, v_radius_m))
       )
     order by score desc nulls last, distance_m asc nulls last, c.id
     limit v_limit
  )
  select coalesce(
           jsonb_agg(public.sync_site(to_jsonb(c), c.location)
                     order by m.score desc nulls last, m.distance_m asc nulls last, c.id),
           '[]'::jsonb)
    into v_rows
    from matches as m
    join public.dive_centers as c on c.id = m.center_id;

  return v_rows;
end;
$$;


-- ─── similar_sites — §5's dedupe, for both of its callers ─────────────────────────────────
--
-- §5 asks for this twice and it is worth being explicit that it is ONE function:
--
--   (a) "Before saving a new entry, a fuzzy check suggests near-matches: *Did you mean Shark
--       Point?*" — the site does not exist yet, so there is nothing to exclude.
--   (b) "When a site created offline is pushed, the server reruns the fuzzy check and flags
--       likely duplicates for a one-tap merge by the creator" — the site now DOES exist, and a
--       naive call would return it as its own best duplicate.
--
-- **The two callers want the same matching and differ only in what counts as "itself"**, so
-- this takes `p_exclude_id`, defaulting to null. That argument exists from day one on purpose:
-- `create or replace function` cannot add an argument later (it refuses a changed signature).
--
-- **#31 did add one, and paid exactly that price.** A site's other names make the check run both
-- ways: the proposed NAME against every existing name and every existing other name, and the
-- proposed OTHER NAMES (`p_alt_names`, a jsonb list, raw — folded here by `folded_names`) against
-- every existing name — or *Stone Gate*, created with the other name *Kamena vrata*, slips past an
-- existing *Kamena vrata*. Other name against other name is not compared; the issue names these
-- two directions and no third. So the old signature is dropped immediately before the new one is
-- created, in this file, as supabase/README.md's "Re-running" says a signature change must be:
-- `if exists` keeps a second paste a no-op, and the two run in the one transaction a paste is.
-- Both callers name their arguments (PostgREST always does, file 4 does by choice), and the new
-- one has a default, so a call that names only the old ones still reaches the new function.
--
-- **Each row says which other name it came through, when it did** (#31, the owner's call of
-- 2026-11-17). *Kamena vrat* typed finds *Stone Gate* by its other name *Kamena vrata*, and *Did
-- you mean "Stone Gate"?* alone gives the diver nothing tying it to what they typed; the device
-- cannot say it, because its own check is folded equality and a near match never meets it. So
-- every row carries `matched_name` beside `sync_site`'s rendering — a KEY added to the jsonb, not a
-- column, so the return type and the signature are unchanged and no drop is needed: the site's
-- other name that scored best (`best_alt_name`) when the best of the three scores below is the
-- site's other names against the proposed name, and null when it is the site's own name, either
-- way round. A row stays the table row plus that one key: `push_changes` reads `id` alone, and the
-- client's strict reader (`fromWireRow`) stores the table's columns and nothing else.
--
-- **(b) is `push_changes`, and this paragraph used to say it was not** (M2q). It read: "push
-- does not call this — the client calls it after a successful push. Doing it inside push would
-- need somewhere to write the flag, and there is no such column; adding one would put §7's push
-- in the business of writing an admin-owned field." The first half of that was true and is now
-- false: file 7 is the somewhere. The second half was never quite the objection it looked like
-- — a suspicion is not `status`/`merged_into`, it is a row in a table of its own, and writing
-- one moves no `dive_sites` column and no `dive_sites.updated_at`.
--
-- What decided it is which side can tell that a site has ARRIVED. §5's sentence is about a site
-- created offline *being pushed*, and only the server knows whether a pushed row is new to the
-- catalogue: a client cannot tell its first push from a retry whose response was lost, nor from
-- a second device pushing the same row. A client-driven recheck also fails invisibly — no flag
-- is ever written and nothing errors — which is the failure mode this repository has spent the
-- milestone learning to refuse. So push calls this, with `p_exclude_id`, inside an `exception`
-- block that cannot let a suspicion cost a diver their sync. See file 4.
--
-- PROXIMITY IS A SEPARATOR, NOT A RANKING. Two sites called "Blue Hole" three thousand
-- kilometres apart are not duplicates, they are two blue holes. So when BOTH the proposed site
-- and a candidate carry a pin and they are further apart than the radius, the candidate is not
-- offered. When either has no pin, the name decides alone — which is the common case, since
-- §2.3 lets a diver create a site with a name and nothing else.
drop function if exists public.similar_sites(text, double precision, double precision, double precision, uuid, integer);

create or replace function public.similar_sites(
  p_name text,
  p_alt_names jsonb default '[]'::jsonb,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_radius_m double precision default 25000,
  p_exclude_id uuid default null,
  p_limit integer default 5
)
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  -- Folded, as in `search_sites` — and it matters more here, because this is the check that
  -- stops a second `Divoká Šárka` being created as `Divoka Sarka` (§5). Unfolded, the two
  -- scored 0.333 and the dedupe warning a diver needs was one accent from never appearing.
  v_name text := nullif(public.name_fold(p_name), '');
  -- The proposed site's other names (#31), folded by their one owner — a list keeps its strings and
  -- skips the rest, a value that is not a list is no names — less the name itself, which is already
  -- asked about as the name.
  v_mine text[] := array(select folded from unnest(public.folded_names(p_alt_names)) as folded where folded <> v_name);
  v_point extensions.geography;
  v_radius_m double precision := least(greatest(coalesce(p_radius_m, 25000), 0), 500000);
  v_limit integer := least(greatest(coalesce(p_limit, 5), 1), 25);
  v_rows jsonb;
begin
  -- No session is asked for (#28): a guest's *New dive site* gets the same *Did you mean …?* a
  -- signed-in diver's does (the owner's comment on #28). `push_changes`' recheck still calls it
  -- as the signed-in diver who pushed.

  if v_name is null then
    raise exception 'similar_sites: a name is required' using errcode = '22023';
  end if;

  if p_latitude is not null and p_longitude is not null then
    v_point := extensions.st_setsrid(
      extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography;
  end if;

  -- The `%>` pre-filter's cut-off, from the floor, for `search_sites`' reason (see there).
  perform set_config('pg_trgm.word_similarity_threshold', public.name_match_floor()::text, true);

  -- A site matches when its name is like the proposed name, when one of its other names is, or
  -- when its name is like one of the proposed other names (#31: both ways) — each against the one
  -- floor — and scores by the best of the three, so a site found by an other name ranks as high as
  -- one found by its name. What the match IS (the same name, another name, a guess) is the
  -- client's to say (`twinRelation`, src/domain/suggest.ts), about the row this hands back.
  --
  -- The three scores, in `scores` — the site's name against the proposed name, its other names
  -- against the proposed name, its name against the proposed other names — are written once, and
  -- the filter, the rank and `matched_name` (above) all read them there, so none of the three can
  -- drift from the others. `through_other_name` is the second
  -- beating both others STRICTLY: a tie goes to the site's own name, which needs no "also called".
  -- The name itself is looked up below, for the rows handed back and no others.
  with matches as (
    select s.id as site_id,
           greatest(scores.by_name, scores.by_other_name, scores.by_new_other_name)::double precision as score,
           scores.by_other_name > coalesce(greatest(scores.by_name, scores.by_new_other_name), 0) as through_other_name
      from public.dive_sites as s
      cross join lateral (
        select extensions.similarity(public.name_fold(s.name), v_name) as by_name,
               public.alt_name_similarity(s.alt_names, v_name) as by_other_name,
               (select max(extensions.similarity(public.name_fold(s.name), mine)) from unnest(v_mine) as mine) as by_new_other_name
      ) as scores
     where s.deleted_at is null
       -- `search_sites`' statuses (see there): a diver's own place in review counts in their own
       -- duplicate check, and file 3 keeps everybody else's out of it.
       and s.status in ('active', 'pending', 'private')
       and (p_exclude_id is null or s.id <> p_exclude_id)
       -- Each arm keeps its trigram operator, which is what lets the planner reach the index, and
       -- then holds the score from `scores` to the floor — the same column the rank reads.
       and (
         (s.name is not null
           and public.name_fold(s.name) operator(extensions.%) v_name
           and scores.by_name >= public.name_match_floor())
         or (public.alt_names_fold(s.alt_names) operator(extensions.%>) v_name
           and scores.by_other_name >= public.name_match_floor())
         or (s.name is not null
           and public.name_fold(s.name) operator(extensions.%) any (v_mine)
           and scores.by_new_other_name >= public.name_match_floor())
       )
       and (
         v_point is null
         or s.location is null
         or extensions.st_dwithin(s.location, v_point, v_radius_m)
       )
     order by score desc, s.id
     limit v_limit
  )
  select coalesce(
           jsonb_agg(public.sync_site(to_jsonb(s), s.location)
                       || jsonb_build_object('matched_name',
                            case when m.through_other_name then public.best_alt_name(s.alt_names, v_name) end)
                     order by m.score desc, s.id),
           '[]'::jsonb)
    into v_rows
    from matches as m
    join public.dive_sites as s on s.id = m.site_id;

  return v_rows;
end;
$$;


-- ─── suggest_site_edit — §5's other half of "one canonical record per site" ───────────────
--
-- §5: "the creator and the admin edit its facts (pin, entry, salinity, site depth); everyone
-- else taps *suggest a correction*, which lands in a review queue." File 3 enforces the first
-- clause by refusing an UPDATE from anyone but the creator; this is the second clause, and it
-- is why that refusal is not a dead end.
--
-- WHAT A SUGGESTION MAY PROPOSE is an allow-list, not a deny-list, and that direction is the
-- point: a column added to `dive_sites` in a later migration is NOT suggestible until someone
-- decides it should be. The list is the facts §5 names, the two the site's identity needs and
-- every fact issue #31 gave a site (#54's edit and suggestion pages build on it) — and it
-- deliberately excludes `status` and `merged_into` (§5 gives those to the admin, and
-- a push's `status` is only a wish that file 10's trigger decides, and `merged_into` is never
-- pushed), `created_by` (ownership is never a
-- client's to propose), and the three bookkeeping timestamps. `latitude`/`longitude` are on it
-- although they are not columns of the table: §6 puts the pair on the wire and the point in
-- the database, so the pair is what a diver can actually propose. src/db/catalogueRpcParity
-- .test.ts checks this list against the schema in BOTH directions — every entry is a real
-- editable fact, and every column that is not on it is one somebody deliberately kept off.
--
-- A suggestion needs a `fields` entry or a `note`, and may have both. Requiring structured
-- fields would block the diver who can only say what is wrong — "the pin is on the far side of
-- the jetty" — and §1's rule is that the app never stands between a person and recording
-- something.
--
-- It returns the id the phone sent (the row's id) and nothing else. There is no reason to hand back a row the
-- client already has in its hand, and a timestamp going out would have to be re-spelled
-- through §7's `iso_z`; not returning one keeps that rule where it belongs.
-- #54 (the phone's id, one list, centres). Both suggest functions below:
--   * take `p_id`, the UUIDv7 the phone made when the diver pressed Send, and insert with `on conflict
--     (id) do nothing`; a send whose answer was lost is sent again by the next sync and files once;
--   * accept a public place only (`approved_at` set, status `active`, not deleted), so a place in
--     review or hidden is refused with 23503: nobody but its creator can see it, and its creator
--     edits it; a place merged since the diver wrote the suggestion files it on the survivor, one hop
--     of `merged_into` (a merge makes no more, since `merge_place` refuses a survivor that is not public);
--   * run as their owner (the owner's call of 2026-12-07; the file header says why), so the place the
--     phone named is looked up only among those file 3 shows the caller — public once, or theirs — and
--     one it hides answers 23503, as no place does;
--   * refuse `latitude`/`longitude` set to null: a suggestion may move a public place but never
--     remove its position (22023);
--   * read the allow-list from `suggestible_fields`, the one copy the push's late edits (file 4) and
--     the catalogue import read too;
--   * mark the caller's own version of the place (#55, file 11's `mark_version_waiting`): each field
--     it holds with the value proposed waits on this suggestion, when this call filed it;
--   * answer a suspended caller (#57) with the id at once, before any check, and file nothing: a
--     suspended diver publishes nothing, and an answer the phone drops as sent is the one no build's
--     queue stops on. The phone retries every error but 23503, 22023 and 42703 for ever, so the
--     suspended caller meets none; and an answer that is the same for any place tells them nothing.
-- The old signature goes: no build calls it, because the app had no suggest page before #54.
drop function if exists public.suggest_site_edit(uuid, jsonb, text);

create or replace function public.suggestible_fields(p_kind text)
  returns text[]
  language plpgsql
  immutable
  security invoker
  set search_path = ''
as $$
begin
  if p_kind = 'site' then
    return array[
      'name', 'country', 'latitude', 'longitude', 'salinity', 'water_body', 'entry', 'max_depth_m',
      'altitude_m', 'site_types', 'suitable_for', 'alt_names', 'description', 'wreck_name', 'wreck_sunk_year'
    ];
  elsif p_kind = 'centre' then
    return array[
      'name', 'country', 'latitude', 'longitude', 'website', 'address', 'phone', 'email',
      'opening_hours', 'services', 'agencies', 'description'
    ];
  end if;
  raise exception 'suggestible_fields: unknown kind %', p_kind using errcode = '22023';
end;
$$;

create or replace function public.suggest_site_edit(
  p_id uuid,
  p_site_id uuid,
  p_fields jsonb default '{}'::jsonb,
  p_note text default null
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_fields jsonb := coalesce(p_fields, '{}'::jsonb);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_allowed constant text[] := public.suggestible_fields('site');
  v_unknown text;
  v_target uuid;
begin
  if v_uid is null then
    raise exception 'suggest_site_edit: no authenticated user' using errcode = '28000';
  end if;

  -- #57: a suspended diver's suggestion is answered as filed, and nothing is filed or marked.
  if moderation.caller_suspended() then
    return jsonb_build_object('id', p_id);
  end if;

  if jsonb_typeof(v_fields) <> 'object' then
    raise exception 'suggest_site_edit: fields must be a JSON object' using errcode = '22023';
  end if;

  if v_fields ? 'latitude' and jsonb_typeof(v_fields -> 'latitude') = 'null'
     or v_fields ? 'longitude' and jsonb_typeof(v_fields -> 'longitude') = 'null' then
    raise exception 'suggest_site_edit: a suggestion cannot remove a position' using errcode = '22023';
  end if;

  if v_fields = '{}'::jsonb and v_note is null then
    raise exception 'suggest_site_edit: a suggestion needs a field or a note' using errcode = '22023';
  end if;

  select string_agg(distinct k.key, ', ' order by k.key)
    into v_unknown
    from jsonb_object_keys(v_fields) as k(key)
   where k.key <> all (v_allowed);

  if v_unknown is not null then
    raise exception 'suggest_site_edit: % is not a fact a suggestion may propose', v_unknown
      using errcode = '42703';
  end if;

  -- The site has to exist and be public. A suggestion against a place in review or hidden is work
  -- an admin cannot act on, and a merged one files on its survivor. Read as the owner, so the
  -- site the phone named is looked for only where file 3's SELECT policy would let the caller look.
  select case when s.status = 'merged' then s.merged_into else s.id end
    into v_target
    from public.dive_sites as s
   where s.id = p_site_id
     and (s.approved_at is not null or s.created_by = v_uid);

  if v_target is null or not exists (
    select 1
      from public.dive_sites as s
     where s.id = v_target
       and s.approved_at is not null
       and s.status = 'active'
       and s.deleted_at is null
  ) then
    raise exception 'suggest_site_edit: no active site %', p_site_id using errcode = '23503';
  end if;

  -- `suggested_by` is the caller, written out: the function runs as its owner, and whose
  -- suggestion it is must not rest on a column default. `origin` stays null, `status` its default.
  insert into public.site_edits (id, site_id, suggested_by, fields, note)
    values (p_id, v_target, v_uid, v_fields, v_note)
    on conflict (id) do nothing;

  -- #55: the fields the caller's own version holds with these values now wait on this suggestion
  -- (file 11). Only when this call filed it: a send again marks nothing new. On the place it was
  -- filed on, where applying, declining or deleting it clears the marks again.
  if found then
    perform public.mark_version_waiting(v_uid, v_target, v_fields, p_id);
  end if;

  return jsonb_build_object('id', p_id);
end;
$$;


-- ─── suggest_center_edit — the same, for a dive centre (#54) ──────────────────────────────
--
-- Mirrors suggest_site_edit, its owner's rights and its look-up included: the allow-list is
-- `suggestible_fields('centre')`, the centre facts the push writes minus the server-authored columns;
-- `latitude`/`longitude` are the wire pair, as there.
create or replace function public.suggest_center_edit(
  p_id uuid,
  p_center_id uuid,
  p_fields jsonb default '{}'::jsonb,
  p_note text default null
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_fields jsonb := coalesce(p_fields, '{}'::jsonb);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_allowed constant text[] := public.suggestible_fields('centre');
  v_unknown text;
  v_target uuid;
begin
  if v_uid is null then
    raise exception 'suggest_center_edit: no authenticated user' using errcode = '28000';
  end if;

  -- #57: as suggest_site_edit, a suspended diver's suggestion is answered as filed and files nothing.
  if moderation.caller_suspended() then
    return jsonb_build_object('id', p_id);
  end if;

  if jsonb_typeof(v_fields) <> 'object' then
    raise exception 'suggest_center_edit: fields must be a JSON object' using errcode = '22023';
  end if;

  if v_fields ? 'latitude' and jsonb_typeof(v_fields -> 'latitude') = 'null'
     or v_fields ? 'longitude' and jsonb_typeof(v_fields -> 'longitude') = 'null' then
    raise exception 'suggest_center_edit: a suggestion cannot remove a position' using errcode = '22023';
  end if;

  if v_fields = '{}'::jsonb and v_note is null then
    raise exception 'suggest_center_edit: a suggestion needs a field or a note' using errcode = '22023';
  end if;

  select string_agg(distinct k.key, ', ' order by k.key)
    into v_unknown
    from jsonb_object_keys(v_fields) as k(key)
   where k.key <> all (v_allowed);

  if v_unknown is not null then
    raise exception 'suggest_center_edit: % is not a fact a suggestion may propose', v_unknown
      using errcode = '42703';
  end if;

  select case when c.status = 'merged' then c.merged_into else c.id end
    into v_target
    from public.dive_centers as c
   where c.id = p_center_id
     and (c.approved_at is not null or c.created_by = v_uid);

  if v_target is null or not exists (
    select 1
      from public.dive_centers as c
     where c.id = v_target
       and c.approved_at is not null
       and c.status = 'active'
       and c.deleted_at is null
  ) then
    raise exception 'suggest_center_edit: no active centre %', p_center_id using errcode = '23503';
  end if;

  insert into public.center_edits (id, center_id, suggested_by, fields, note)
    values (p_id, v_target, v_uid, v_fields, v_note)
    on conflict (id) do nothing;

  if found then
    perform public.mark_version_waiting(v_uid, v_target, v_fields, p_id);
  end if;

  return jsonb_build_object('id', p_id);
end;
$$;


-- ─── delete_account — §8's App Store requirement, and the one that cannot be undone ───────
--
-- §8: "in-app account deletion via `delete_account` — a hard App Store requirement". §5: community
-- rows are "never hard-deleted". **Those two pull in opposite directions and resolving them is
-- what this function is.**
--
-- WHAT GOES: everything that is the diver's own. Their dives and depth profiles, their
-- certifications, their gear, their profile — and the `auth.users` row itself, which is where
-- §8's "PII is an email address, nothing more" actually lives. Deleting the personal rows but
-- leaving the account would leave the only PII in the system behind and would not be account
-- deletion at all.
--
-- WHAT STAYS: the sites and centres they contributed. Those are not theirs. Other divers' dives
-- carry `site_id` references to them, and §6's name snapshot softens that without removing it — a
-- site row that vanishes takes its pin, its defaults and everyone's map marker with it. §5's
-- "history never breaks" is that sentence. Since #54 (pick B) that is the places they shared:
-- public ones, and those still in review, which stay in the admin's queue without a creator.
--
-- WHAT IS ERASED (#54): a place never shared, taken back or rejected (`approved_at` null and not
-- `pending`), and one the diver deleted while it was in review (still `pending`, since a tombstone
-- keeps its status, but withdrawn: the queue no longer lists it). Nobody else ever saw it, and the
-- diver's own dives that pointed at it go with the account, so nothing of what they wrote should
-- stay. They are collected BEFORE the delete, while
-- `created_by` still says whose they are, and erased after it by `erase_place` (file 10), which
-- refuses a place that still has a creator: its research rows, duplicate suspicions and
-- suggestions go, and the row becomes a tombstone with every fact cleared, never a hard delete.
--
-- HOW BOTH HAPPEN AT ONCE, AND WHY THERE IS NO LIST HERE: the whole policy is already written in
-- file 2's foreign keys, and this function's single DELETE sets it off.
--
--     dives.user_id            references auth.users on delete CASCADE    → goes
--     certifications.user_id   references auth.users on delete CASCADE    → goes
--     gear_items.user_id       references auth.users on delete CASCADE    → goes
--     dive_samples.user_id     references auth.users on delete CASCADE    → goes
--     profiles.id              references auth.users on delete CASCADE    → goes
--     dive_sites.created_by    references auth.users on delete SET NULL   → stays, unowned
--     dive_centers.created_by  references auth.users on delete SET NULL   → stays, unowned
--     site_edits.suggested_by  references auth.users on delete SET NULL   → stays, unowned
--     center_edits.suggested_by references auth.users on delete SET NULL  → stays, unowned
--     contributors.user_id     references auth.users on delete CASCADE    → goes
--     place_versions.user_id   references auth.users on delete CASCADE    → goes
--     reviews.user_id          references auth.users on delete CASCADE    → goes, its updates with it
--     diver_blocks.blocker     references auth.users on delete CASCADE    → goes
--     diver_blocks.blocked     references auth.users on delete CASCADE    → goes
--
-- A list of DELETE statements here would be a second copy of that policy (§4.1), and the copy
-- that got it wrong would be this one — running as its owner, with no RLS underneath to catch a
-- missing `where`. src/db/schemaParity.test.ts requires every one of those columns to be
-- classified deliberately as cascade or set-null, so a table added in a later migration whose
-- rows are personal cannot silently survive an account deletion.
--
-- WHAT "SEVERED" MEANS FOR `created_by`, AND WHAT A RE-CREATED ACCOUNT COULD THEN EDIT — the
-- question worth answering out loud, because the answer is surprising and permanent. It becomes
-- NULL. File 3's UPDATE policy reads `created_by = auth.uid()`, and null equals nothing, so
-- **those sites become editable by nobody through the app, ever again — including by the same
-- person if they sign up afresh.** A new account is a new `auth.users.id`; there is nothing that
-- reconnects it. That is the right outcome rather than a regrettable one: a contributed site with
-- no owner is a community record, and §5's route to changing a community record you do not own is
-- `suggest_site_edit`, one function up. Deleting an account moves your sites from "yours to edit"
-- to "everyone's to suggest corrections to", and the admin in Studio remains able to change them.
--
-- A TOMBSTONE USER was the alternative — reassigning `created_by` to a "Ponor community" account
-- — and it is worse in every direction: it needs a real row in `auth.users`, which means a real
-- email address (fake PII, in a schema whose entire PII claim is one line of §8) and a login that
-- must never be signable into, and it produces the SAME outcome, since nobody can authenticate as
-- it either. Null is that outcome with nothing extra to secure.
--
-- WHAT THIS DOES NOT DO, stated so it is not mistaken for done:
--   · It does not sign the caller out. A JWT is stateless and stays valid until it expires, so
--     the client must sign out immediately after this returns. Supabase's own cascades take the
--     refresh tokens and sessions with the user row, so it cannot be renewed.
--   · It does not touch the device. §7.4 already says signing out wipes the local logbook; the
--     same erase has to follow a deletion, on every device, or the dives are still on a phone.
--   · It does not anonymise the free text in a suggestion's `note`. The row survives with its
--     author severed, which is the reversible choice — a note can be cleared later, a deleted
--     queue cannot be recovered — and it is flagged in the M2c report as the owner's to settle.
--
-- **THE ONE STATEMENT NOBODY HERE CAN VERIFY** is the DELETE itself. `auth.users` is owned by
-- `supabase_auth_admin`, and whether the role that runs this migration may delete from it is a
-- fact about the project, not about this SQL. If it raises `permission denied for table users`,
-- the function is created but unusable and §8's requirement is unmet — so it is worth finding out
-- deliberately, on a throwaway account, rather than from a reviewer. supabase/README.md says how.
create or replace function public.delete_account()
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_dive_sites_kept bigint;
  v_dive_centers_kept bigint;
  v_erased_sites uuid[];
  v_erased_centers uuid[];
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'delete_account: no authenticated user' using errcode = '28000';
  end if;

  -- Counted BEFORE the delete, while `created_by` still says so, and scoped by hand because
  -- this function runs as its owner and RLS adds no `where` of its own. They are returned so
  -- the app can tell a departing diver what it is leaving behind — "3 sites you added stay in
  -- the community catalogue" — which turns §5's promise into something they can see. What
  -- stays is what was shared, public or in review — `pending` and not deleted (#54); the rest is
  -- collected to be erased, by the exact complement of the same condition.
  select count(*) into v_dive_sites_kept
    from public.dive_sites as s
   where s.created_by = v_uid and (s.approved_at is not null or (s.status = 'pending' and s.deleted_at is null));

  select count(*) into v_dive_centers_kept
    from public.dive_centers as c
   where c.created_by = v_uid and (c.approved_at is not null or (c.status = 'pending' and c.deleted_at is null));

  select coalesce(array_agg(s.id), '{}'::uuid[]) into v_erased_sites
    from public.dive_sites as s
   where s.created_by = v_uid and s.approved_at is null and (s.status <> 'pending' or s.deleted_at is not null);

  select coalesce(array_agg(c.id), '{}'::uuid[]) into v_erased_centers
    from public.dive_centers as c
   where c.created_by = v_uid and c.approved_at is null and (c.status <> 'pending' or c.deleted_at is not null);

  -- The only statement in this function that writes anything itself, and the only one that names
  -- a table outside `public`. Everything in the block above happens because of it.
  delete from auth.users as u where u.id = v_uid;

  if not found then
    raise exception 'delete_account: no such account' using errcode = '28000';
  end if;

  -- After the delete, so the places have no creator, which is what `erase_place` asks of them.
  foreach v_id in array v_erased_sites loop
    perform public.erase_place('site', v_id);
  end loop;

  foreach v_id in array v_erased_centers loop
    perform public.erase_place('centre', v_id);
  end loop;

  return jsonb_build_object(
    'deleted', true,
    'dive_sites_kept', v_dive_sites_kept,
    'dive_centers_kept', v_dive_centers_kept
  );
end;
$$;


-- ─── privileges ──────────────────────────────────────────────────────────────────────────
--
-- A new function is executable by PUBLIC, and on Supabase also by `anon` and `authenticated` by
-- name: the project's default privileges grant both client roles EXECUTE on every new function in
-- `public`, and `revoke … from public` does not take that away (#60, seen on the owner's project).
-- `anon` is the role the publishable key inside a downloadable app authenticates as. So each
-- function is revoked from all three by name first, then granted: `authenticated` everything, and
-- `anon` the three catalogue reads and the six helpers they call (#28) — a guest searches the
-- catalogue and gets *Did you mean …?*, and file 3 decides what they read. Nothing else here is
-- ever a guest's, and it matters most for the two that are not read-only: an anonymous caller who
-- could reach `delete_account` would be reaching a `security definer` function, and one who could
-- reach `suggest_site_edit` would be an unauthenticated writer into a queue a human reads.
-- `name_fold` needs the same treatment as the rest, and for a reason worth stating: the
-- functions that call it are `security invoker`, so it runs as the caller and the caller
-- needs EXECUTE on it. Without the grant, every search would raise `permission denied for
-- function name_fold` — loud, at least, rather than an empty catalogue. #31's four helpers
-- for a site's other names are in the same position, for the same reason.
revoke all on function public.name_fold(text) from public, anon, authenticated;
revoke all on function public.name_match_floor() from public, anon, authenticated;
revoke all on function public.folded_names(jsonb) from public, anon, authenticated;
revoke all on function public.alt_names_fold(jsonb) from public, anon, authenticated;
revoke all on function public.alt_name_similarity(jsonb, text) from public, anon, authenticated;
revoke all on function public.best_alt_name(jsonb, text) from public, anon, authenticated;
revoke all on function public.search_sites(text, double precision, double precision, double precision, integer) from public, anon, authenticated;
revoke all on function public.search_centers(text, double precision, double precision, double precision, integer) from public, anon, authenticated;
revoke all on function public.similar_sites(text, jsonb, double precision, double precision, double precision, uuid, integer) from public, anon, authenticated;
revoke all on function public.suggestible_fields(text) from public, anon, authenticated;
revoke all on function public.suggest_site_edit(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.suggest_center_edit(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.delete_account() from public, anon, authenticated;

grant execute on function public.name_fold(text) to anon, authenticated;
grant execute on function public.name_match_floor() to anon, authenticated;
grant execute on function public.folded_names(jsonb) to anon, authenticated;
grant execute on function public.alt_names_fold(jsonb) to anon, authenticated;
grant execute on function public.alt_name_similarity(jsonb, text) to anon, authenticated;
grant execute on function public.best_alt_name(jsonb, text) to anon, authenticated;
grant execute on function public.search_sites(text, double precision, double precision, double precision, integer) to anon, authenticated;
grant execute on function public.search_centers(text, double precision, double precision, double precision, integer) to anon, authenticated;
grant execute on function public.similar_sites(text, jsonb, double precision, double precision, double precision, uuid, integer) to anon, authenticated;
grant execute on function public.suggestible_fields(text) to authenticated;
grant execute on function public.suggest_site_edit(uuid, uuid, jsonb, text) to authenticated;
grant execute on function public.suggest_center_edit(uuid, uuid, jsonb, text) to authenticated;
grant execute on function public.delete_account() to authenticated;
