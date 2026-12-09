-- Ponor · #55 · 11 of 11 — your own version of a site or centre
--
-- A diver may keep their own values for a public site or centre ("Only me") without asking anyone:
-- the place stays as everyone sees it, and the diver reads their own values over it. This file holds
-- the table those values live in, its rules, and the one comparison the rest of #55 shares.
--
--   place_versions      one row per diver per place they hold a version of — private
--   place_value_equal   whether two values of one field are the same value, by the phone's rule
--
-- THE TABLE. The key is `(user_id, id)`: `id` is the PLACE's own id (a site's or a centre's), so two
-- divers may hold a version of one place and each row is found by who and which place, with no id of
-- its own and no default. `kind` is `site` or `center`, the phone's word (`PlaceKind`); the review
-- functions of file 10 say `centre`, and whatever calls them translates. `fields` holds only the
-- values that are the diver's, keyed by the names the push uses (`suggestible_fields`' keys, the
-- position as a `latitude` / `longitude` pair). `waiting` is `{ field: suggestion id }`: which of
-- those fields wait on a suggestion the diver sent, and which one. It is the server's word, and the
-- phone never writes it. A version with no field left is a tombstone (`deleted_at`) and is revived
-- under the same id when the diver makes another.
--
-- Private as `gear_items` is (file 3): a diver reads, inserts and updates their own rows, and
-- nothing else. No client role deletes (the row becomes a tombstone), and a guest has no grant at all.
-- The account's deletion takes the diver's rows (`on delete cascade`, §5).

set search_path = public, extensions;

create table if not exists public.place_versions (
  id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  fields jsonb not null default '{}',
  waiting jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id)
);

-- The pull pages a diver's rows by `updated_at`; the folds and the review functions look a place up
-- by its id across every diver.
create index if not exists place_versions_user_updated_idx on public.place_versions (user_id, updated_at);
create index if not exists place_versions_id_idx on public.place_versions (id);

alter table public.place_versions enable row level security;
revoke all on table public.place_versions from anon, authenticated;
grant select, insert, update on table public.place_versions to authenticated;

drop policy if exists place_versions_select_own on public.place_versions;
create policy place_versions_select_own on public.place_versions
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists place_versions_insert_own on public.place_versions;
create policy place_versions_insert_own on public.place_versions
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists place_versions_update_own on public.place_versions;
create policy place_versions_update_own on public.place_versions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ─── place_value_equal — the one rule for "the same value" ──────────────────────────────────
--
-- The server twin of `sameValue` / `plain` in src/domain/suggestion.ts, tied to it by a parity test:
-- text is trimmed (as JavaScript's `trim` does: newlines, tabs and NBSP too) and `''` is the same as nothing; JSON `null` and SQL null are nothing too; a list
-- of one of the four set fields (`entry`, `site_types`, `services`, `agencies`; the phone's rows say
-- `siteTypes`) is compared without order, every other list in order (`alt_names` is ordered); numbers
-- by value (`18` is `18.0`, which jsonb already does). Immutable, so it may sit in an index or a
-- check later; it reads nothing.
create or replace function public.place_value_equal(p_field text, p_a jsonb, p_b jsonb)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  a jsonb := p_a;
  b jsonb := p_b;
  t text;
  -- JavaScript's String.prototype.trim, spelled out (WhiteSpace and LineTerminator): tab, LF, VT, FF,
  -- CR, space, NBSP, U+1680, U+2000-200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF. btrim strips
  -- spaces only, and `\s` depends on the locale. Trimmed at the ends only, the way `trim` does.
  ws constant text := E'^[\\u0009-\\u000d\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+|[\\u0009-\\u000d\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+$';
begin
  if jsonb_typeof(a) = 'string' then
    t := regexp_replace(a #>> '{}', ws, '', 'g');
    a := case when t = '' then null else to_jsonb(t) end;
  elsif jsonb_typeof(a) = 'null' then
    a := null;
  end if;
  if jsonb_typeof(b) = 'string' then
    t := regexp_replace(b #>> '{}', ws, '', 'g');
    b := case when t = '' then null else to_jsonb(t) end;
  elsif jsonb_typeof(b) = 'null' then
    b := null;
  end if;

  if a is null or b is null then
    return a is null and b is null;
  end if;

  if jsonb_typeof(a) = 'array' and jsonb_typeof(b) = 'array'
     and p_field in ('entry', 'site_types', 'siteTypes', 'services', 'agencies') then
    return coalesce((select jsonb_agg(e order by e) from jsonb_array_elements(a) as x(e)), '[]'::jsonb)
         = coalesce((select jsonb_agg(e order by e) from jsonb_array_elements(b) as y(e)), '[]'::jsonb);
  end if;

  return a = b;
end $$;

-- ─── Who may run it ──────────────────────────────────────────────────────────────────────────
--
-- Revoked by name from both client roles as well as PUBLIC (#60: Supabase's default privileges grant
-- `anon` and `authenticated` EXECUTE on every new function). Then one grant, to a signed-in diver:
-- the push runs as its caller and calls this.
revoke all on function public.place_value_equal(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.place_value_equal(text, jsonb, jsonb) to authenticated;
