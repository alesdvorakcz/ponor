-- Ponor · #59 · 8 of 8 — community text is cut to its caps before every phone downloads it
--
-- Every phone downloads the whole catalogue (§5, measured for #76: ≈ 8,000 places, 3.7 MB). Until
-- this file `push_changes` stored whatever text a client sent, so one broken or hostile client
-- could push a multi-megabyte description, or a thousand other names, and every phone would
-- download, store and fold it on every keystroke of the picker.
--
-- THE CAPS (the owner's, 2026-12-01). src/domain/catalogueCaps.ts holds the same numbers for the
-- create page, and src/db/textCapsParity.test.ts fails when the two disagree.
--
--   one-line text — name, each other name, website, address, phone,
--                   email, opening hours, a wreck's name ............ 255 characters
--   description (site and centre) .................................. 2,000 characters
--   other names .................................................... at most 10
--   vocabulary words — country, salinity, water body, level,
--                      a site's research verdict and notice (#91) .... 40 characters
--   set items — entry, site types, services, agencies ............. at most 20, each 40
--
-- 255 is OpenStreetMap's own limit on a tag's value, so #76's import never cuts real data; only a
-- broken or hostile client's value is. A character is a Unicode code point, as `left` counts it.
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHY A TRIGGER, AND WHY IT CUTS RATHER THAN REFUSES
--
-- 1. EVERY WRITER IS HELD TO IT, NOT ONLY THE SYNC. `push_changes` (file 4) is one writer of these
--    tables; #76's OpenStreetMap import, #92's research import, the admin in Studio and #54's edit
--    flow are the others. A cap inside push_changes' upsert would need a copy in each of them, and
--    the first one forgotten is the hole. `push_changes` itself is untouched, and its `returning
--    t.*` already sees what a BEFORE trigger changed, so the canonical row a phone gets back from
--    its push is the cut one, and the phone keeps that.
--
-- 2. IT IS NOT THE TRIGGER FILE 2 AND FILE 4 RULE OUT. Those say ids are the client's and
--    `updated_at` is push_changes', "a trigger would be a second owner for one rule (§4.1)". The
--    caps have no other owner. So these functions assign the capped columns and nothing else, and
--    textCapsParity.test.ts refuses any other assignment by name.
--
-- 3. CUT, NEVER REFUSE. A push call is one transaction: a refused row stops that diver's whole push,
--    on every retry, until they update — the reasoning behind §6's "a bad value is stored, not
--    rejected". A CHECK constraint would be exactly that refusal. A value cut at 255 characters
--    loses nothing a real place has.
--
-- 4. A SET'S ITEMS BECOME TEXT. `sync_json_array` (file 4) guarantees an array, not what is in it.
--    Here a JSON null item is dropped and any other non-string item becomes its JSON text, cut like
--    a word, so what every phone folds and draws is a list of strings (src/domain/words.ts guards
--    the same on the phone).
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── cap_text_set — the first p_items words of a set, each cut to p_each characters ──────
--
-- Not `strict`, for `sync_json_array`'s reason: a strict function answers null with null, and a
-- set column is NOT NULL. Anything that is not an array becomes `[]`, as push already makes it.
create or replace function public.cap_text_set(p_value jsonb, p_items integer, p_each integer)
  returns jsonb
  language sql
  immutable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select case
    when jsonb_typeof(p_value) is distinct from 'array' then '[]'::jsonb
    else coalesce(
      (select jsonb_agg(
                to_jsonb(left(case when jsonb_typeof(kept.item) = 'string' then kept.item #>> '{}' else kept.item::text end, p_each))
                order by kept.ordinal)
         from (select items.item, items.ordinal
                 from jsonb_array_elements(p_value) with ordinality as items(item, ordinal)
                where jsonb_typeof(items.item) <> 'null'
                order by items.ordinal
                limit p_items) as kept),
      '[]'::jsonb)
  end;
$$;


-- ─── The two triggers ────────────────────────────────────────────────────────────────────
--
-- One line per capped column, in the two forms textCapsParity.test.ts reads. `left(null, n)` is
-- null, so an empty field stays empty, and a value within its cap is returned unchanged.
create or replace function public.cap_site_text()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  new.name := left(new.name, 255);
  new.country := left(new.country, 40);
  new.salinity := left(new.salinity, 40);
  new.water_body := left(new.water_body, 40);
  new.suitable_for := left(new.suitable_for, 40);
  new.description := left(new.description, 2000);
  new.wreck_name := left(new.wreck_name, 255);
  new.research := left(new.research, 40);
  new.notice := left(new.notice, 40);
  new.source := left(new.source, 40);
  new.approved_via := left(new.approved_via, 40);
  new.rejection_note := left(new.rejection_note, 500);
  new.alt_names := public.cap_text_set(new.alt_names, 10, 255);
  new.entry := public.cap_text_set(new.entry, 20, 40);
  new.site_types := public.cap_text_set(new.site_types, 20, 40);
  return new;
end;
$$;

create or replace function public.cap_center_text()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  new.name := left(new.name, 255);
  new.country := left(new.country, 40);
  new.website := left(new.website, 255);
  new.address := left(new.address, 255);
  new.phone := left(new.phone, 255);
  new.email := left(new.email, 255);
  new.opening_hours := left(new.opening_hours, 255);
  new.description := left(new.description, 2000);
  new.source := left(new.source, 40);
  new.approved_via := left(new.approved_via, 40);
  new.rejection_note := left(new.rejection_note, 500);
  new.services := public.cap_text_set(new.services, 20, 40);
  new.agencies := public.cap_text_set(new.agencies, 20, 40);
  -- Ids, 36 characters each (#196). File 17 writes them and cuts the list to the same 200.
  new.site_ids := public.cap_text_set(new.site_ids, 200, 36);
  return new;
end;
$$;

-- `create or replace trigger` (Postgres 14+) makes the whole file safe to paste twice.
create or replace trigger dive_sites_text_caps
  before insert or update on public.dive_sites
  for each row execute function public.cap_site_text();

create or replace trigger dive_centers_text_caps
  before insert or update on public.dive_centers
  for each row execute function public.cap_center_text();


-- ─── Who may run them ────────────────────────────────────────────────────────────────────
--
-- A trigger fires as whoever wrote the row: the diver, because push_changes is `security
-- invoker`. Firing a trigger needs no EXECUTE on its function, and Postgres refuses to call a
-- trigger function any other way, so those two need no grant at all. `cap_text_set` is called
-- from inside them as the diver, so `authenticated` gets it back, as every function in files 4
-- and 6 is granted. The owner (imports, Studio) holds EXECUTE as owner.
--
-- `revoke … from public` DOES NOT TAKE EXECUTE FROM `anon` OR `authenticated` ON SUPABASE. The
-- project's default privileges grant both client roles EXECUTE on every new function in `public`,
-- and the owner's check after pasting this file (2026-12-01) found `anon` still holding EXECUTE on
-- `cap_text_set` (#60). So all three are revoked by name, as in every file.
revoke all on function public.cap_text_set(jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.cap_site_text() from public, anon, authenticated;
revoke all on function public.cap_center_text() from public, anon, authenticated;

grant execute on function public.cap_text_set(jsonb, integer, integer) to authenticated;
