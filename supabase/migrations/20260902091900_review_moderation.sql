-- Ponor · #43 · 20 of 20 — a review reported, held or hidden, and the admin's word on it
--
-- File 19 lets divers write, and anything with a listed word waits there. Here is what the admin does:
--
--   admin_reviews           the reviews an admin may read, and the one place that says so
--   review_queue            what waits for the admin, moved here from file 12: a view binds its tables when it
--                           is created, and it now reads file 19's. Files 12 and 13 read it only when they run
--   review_gone()           the trigger that answers a review's open reports when the review is deleted
--   admin_review(id)        one review as its writer has it, its place, the writer's record and every open report
--   admin_hide_review(...)  hidden from everybody, with a reason its writer reads; one update alone when named
--   admin_show_review(...)  public, whether a listed word held it or an admin had hidden it
--   admin_dismiss_review(...) the reports the admin has read are answered and the review stays
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- HIDING SAYS WHY. Until #43 nobody was told what an admin did with their text (#54, #57). A review stands
-- under somebody's name, so its writer reads the reason, and the queue never takes one without it.
--
-- NOTHING HERE DELETES. A hidden review stays hidden however its writer changes it or writes it again (file
-- 19, `taken_back`), and can be shown again. Where an update is hidden, everything its writer says next at that
-- review waits (file 19, `watched`). Suspending its writer is file 12's `suspend_diver`, which hides
-- everything they wrote at once, since every read leaves a suspended diver out. What a writer can still do is
-- say the same in another review, and that is what suspending is for.
--
-- A PLACE THAT IS ITS CREATOR'S ALONE IS NOBODY ELSE'S TO READ, an admin's included (#54, file 13). A dive there
-- may have a review, which waits for the place to be shared (file 19), and until then no admin sees either.
--
-- RE-RUNNING: everything is `create or replace`, and the revokes and grants say the same twice.
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── admin_reviews — the reviews an admin may read ───────────────────────────────────────
--
-- Hidden and held ones too, but not one its writer took back, of which nothing is left, and not one at a place
-- an admin does not see either: a `private` one, one withdrawn before it was ever public, and one that has not
-- arrived, since a phone sends its dives before its sites. `security_invoker` and revoked from both client roles, as `review_queue` below.
create or replace view public.admin_reviews with (security_invoker = true) as
select r.*
  from public.reviews as r
 where not r.taken_back
   and (r.kind = 'site' and exists (select 1 from public.dive_sites as s
                                     where s.id = r.place_id and s.status <> 'private' and (s.approved_at is not null or s.deleted_at is null))
        or r.kind = 'centre' and exists (select 1 from public.dive_centers as c
                                          where c.id = r.place_id and c.status <> 'private' and (c.approved_at is not null or c.deleted_at is null)));

revoke all on table public.admin_reviews from anon, authenticated;


-- Why a held review waits: `word`, one from the list is in it, or `again`, it was written anew where an admin had
-- hidden an update. Null for one that is not held. A word taken off the list since leaves it `word`.
create or replace function public.review_held_by(p_state text, p_words text, p_watched boolean)
  returns text
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  select case when p_state = 'held' then case when p_watched and not moderation.text_flagged(p_words) then 'again' else 'word' end end;
$$;

revoke all on function public.review_held_by(text, text, boolean) from public, anon, authenticated;


-- ─── review_queue — what the admin works from ────────────────────────────────────────────
--
-- One list, for the admin area and Studio. `item` says what a row is:
--   place       a place in review (not deleted), oldest first: who made it (`diver`, null once
--               their account is gone) and how many of their places he approved before
--               (`approvals`), when it was rejected before (`rejected_at`, null if never) and
--               with what note, and `nearby`: the public places and the others in review of
--               the same kind within 2 km, nearest first, as `{id, name, status, distance_m}`;
--   suggestion  an open suggestion, oldest first: who sent it (`diver`), where it came from
--               (`origin`: null for a diver's, `late edit` from the push, `import`), its note,
--               and `proposed` beside `current`, the place's values for the same keys as
--               `sync_site` renders them (a position as its pair);
--   report      an open report (#57), oldest first: `place_id` is what it points at (after a merge,
--               the survivor), `edit_id` the report's own id, `name` the place's (null once the
--               place is gone), `diver` who reported, and `reason` and `note` as sent;
--   name        a name or a username with a word from the list (#147, file 15), oldest first: `kind`
--               says which (`name` or `username`), `edit_id` and `diver` are the account, `name` the
--               words as saved, `created_at` when they were saved. It is there until the admin keeps
--               or replaces them, and its `flagged` is always true;
--   review      a review somebody reported, one with a word from the list in it, or one with an update that
--               waits, for such a word or because an admin hid one there before (#43), once however many
--               reports it has: `kind` and `place_id` are its place, `edit_id`
--               the review, `origin` says why it is here (`report`, `word`, `again` for one written again where an
--               update was hidden, or `update`, in that order),
--               `approvals` how many reports are open, and `diver`, `reason` and `note` are the oldest
--               report's (`diver` null once the reporter's account is gone). Without a report `diver` is its
--               writer. Not a suspended diver's, which nobody reads.
-- `reason` and `flagged` come last, because a view can only grow at its end. `reason` is a
-- report's alone, of a place or of a review. `flagged` is the word filter's verdict: of a place in review, of the row; of a
-- suggestion, of its fields or its note; of a report, of its note.
-- `security_invoker`, so a client role that reached it would read through RLS; it is revoked
-- from both anyway (#60), and the owner reads everything.
create or replace view public.review_queue with (security_invoker = true) as
select q.item, q.kind, q.place_id, q.edit_id, q.name, q.diver, q.approvals, q.rejected_at, q.rejection_note,
       q.nearby, q.origin, q.note, q.proposed, q.current, q.created_at, q.reason, q.flagged
  from (
    select 'place'::text as item, 'site'::text as kind, s.id as place_id, null::uuid as edit_id, s.name,
           s.created_by as diver, public.approvals_through_review(s.created_by) as approvals,
           s.rejected_at, s.rejection_note,
           (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'status', n.status,
                                                         'distance_m', round(extensions.st_distance(n.location, s.location)))
                                      order by extensions.st_distance(n.location, s.location)), '[]'::jsonb)
              from public.dive_sites as n
             where n.id <> s.id and n.deleted_at is null
               and (n.status = 'pending' or n.status = 'active' and n.approved_at is not null)
               and extensions.st_dwithin(n.location, s.location, 2000)) as nearby,
           null::text as origin, null::text as note, null::jsonb as proposed, null::jsonb as current, s.created_at,
           null::text as reason, moderation.place_flagged(to_jsonb(s)) as flagged
      from public.dive_sites as s
     where s.status = 'pending' and s.approved_at is null and s.deleted_at is null
    union all
    select 'place', 'centre', c.id, null, c.name,
           c.created_by, public.approvals_through_review(c.created_by),
           c.rejected_at, c.rejection_note,
           (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'status', n.status,
                                                         'distance_m', round(extensions.st_distance(n.location, c.location)))
                                      order by extensions.st_distance(n.location, c.location)), '[]'::jsonb)
              from public.dive_centers as n
             where n.id <> c.id and n.deleted_at is null
               and (n.status = 'pending' or n.status = 'active' and n.approved_at is not null)
               and extensions.st_dwithin(n.location, c.location, 2000)),
           null, null, null, null, c.created_at,
           null, moderation.place_flagged(to_jsonb(c))
      from public.dive_centers as c
     where c.status = 'pending' and c.approved_at is null and c.deleted_at is null
    union all
    -- `fields` is an object whenever a suggest function or the push filed it; anything else
    -- (an insert by hand) shows no current values rather than failing the whole queue.
    select 'suggestion', 'site', e.site_id, e.id, s.name, e.suggested_by, null, null, null, null,
           e.origin, e.note, e.fields,
           (select jsonb_object_agg(k.key, public.sync_site(to_jsonb(s), s.location) -> k.key)
              from jsonb_object_keys(case when jsonb_typeof(e.fields) = 'object' then e.fields else '{}'::jsonb end) as k(key)),
           e.created_at,
           null, moderation.place_flagged(e.fields) or moderation.text_flagged(e.note)
      from public.site_edits as e
      join public.dive_sites as s on s.id = e.site_id
     where e.status = 'open'
    union all
    select 'suggestion', 'centre', e.center_id, e.id, c.name, e.suggested_by, null, null, null, null,
           e.origin, e.note, e.fields,
           (select jsonb_object_agg(k.key, public.sync_site(to_jsonb(c), c.location) -> k.key)
              from jsonb_object_keys(case when jsonb_typeof(e.fields) = 'object' then e.fields else '{}'::jsonb end) as k(key)),
           e.created_at,
           null, moderation.place_flagged(e.fields) or moderation.text_flagged(e.note)
      from public.center_edits as e
      join public.dive_centers as c on c.id = e.center_id
     where e.status = 'open'
    union all
    -- A report names its place by kind, and the place may be gone: the name is then null.
    select 'report', r.kind, r.target_id, r.id, s.name, r.reported_by, null, null, null, null,
           null, r.note, null, null, r.created_at,
           r.reason, moderation.text_flagged(r.note)
      from public.reports as r
      left join public.dive_sites as s on s.id = r.target_id
     where r.status = 'open' and r.kind = 'site'
    union all
    select 'report', r.kind, r.target_id, r.id, c.name, r.reported_by, null, null, null, null,
           null, r.note, null, null, r.created_at,
           r.reason, moderation.text_flagged(r.note)
      from public.reports as r
      left join public.dive_centers as c on c.id = r.target_id
     where r.status = 'open' and r.kind = 'centre'
    union all
    select 'name', 'name', null, p.id, p.display_name, p.id, null, null, null, null,
           null, null, null, null, f.name_flagged_at,
           null, true
      from public.name_flags as f
      join public.profiles as p on p.id = f.user_id
     where f.name_flagged_at is not null and p.display_name is not null
    union all
    select 'name', 'username', null, p.id, p.username, p.id, null, null, null, null,
           null, null, null, null, f.username_flagged_at,
           null, true
      from public.name_flags as f
      join public.profiles as p on p.id = f.user_id
     where f.username_flagged_at is not null and p.username is not null
    union all
    select 'review', w.kind, w.place_id, w.id,
           case w.kind when 'site' then (select s.name from public.dive_sites as s where s.id = w.place_id)
                       else (select c.name from public.dive_centers as c where c.id = w.place_id) end,
           -- A report outlives its reporter's account, and then it is nobody's: never the writer's.
           case when w.reports > 0 then first.reported_by else w.user_id end, w.reports, null, null, null,
           case when w.reports > 0 then 'report' else coalesce(w.held_by, 'update') end, first.note, null, null,
           least(first.created_at, case when w.state = 'held' then w.updated_at end, w.update_held_at),
           first.reason, coalesce(w.held_by = 'word', false) or w.update_flagged
      from (select r.id, r.kind, r.place_id, r.user_id, r.state, r.updated_at, public.review_held_by(r.state, r.words, r.watched) as held_by,
                   (select count(*)::integer from public.reports as o where o.kind = 'review' and o.target_id = r.id and o.status = 'open') as reports,
                   (select min(u.updated_at) from public.review_updates as u where u.review_id = r.id and u.state = 'held') as update_held_at,
                   exists (select 1 from public.review_updates as u where u.review_id = r.id and u.state = 'held' and moderation.text_flagged(u.words)) as update_flagged
              from public.admin_reviews as r
             where r.state <> 'hidden'
               and not exists (select 1 from public.contributors as s where s.user_id = r.user_id and s.suspended_at is not null)) as w
      left join lateral (select o.reported_by, o.reason, o.note, o.created_at from public.reports as o
                          where o.kind = 'review' and o.target_id = w.id and o.status = 'open'
                          order by o.created_at, o.id limit 1) as first on true
     where w.reports > 0 or w.state = 'held' or w.update_held_at is not null
  ) as q
 order by q.item, q.created_at, q.kind, q.place_id;

revoke all on table public.review_queue from anon, authenticated;


-- ─── review_gone — nobody has to answer a report about nothing ───────────────────────────
--
-- After a review is deleted, in the end with its account or its dive's row: its open reports are `closed`, as a
-- suspended diver's are, for neither acted on nor dismissed. One its writer takes back while it is reported is
-- kept, emptied (file 19), and its reports with it.
create or replace function public.review_gone()
  returns trigger
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  update public.reports as r set status = 'closed', closed_at = now(), updated_at = now()
   where r.kind = 'review' and r.target_id = old.id and r.status = 'open';
  return null;
end;
$$;

create or replace trigger review_gone
  after delete on public.reviews
  for each row execute function public.review_gone();


-- ─── The admin's calls ───────────────────────────────────────────────────────────────────
--
-- Each asks `require_admin` first (42501), as file 13's do. P0002: no such review or update. 55000: it is not
-- in a state for that, most often because it changed meanwhile.
--
-- `p_words` are the words the admin looked at, null for none, as with a name (#147): words saved since are a
-- change (55000), so nobody's new text goes out unseen, and nothing is hidden for a text that is gone.

-- `since` is when the review came to where it stands: for a held one, how long it has waited.

create or replace function public.admin_review(p_id uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_review public.reviews%rowtype;
begin
  perform public.require_admin();
  select r.* into v_review from public.reviews as r where r.id = p_id and exists (select 1 from public.admin_reviews as a where a.id = r.id);
  if not found then
    raise exception 'admin_review: no review %', p_id using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'review', public.review_json(v_review, true),
    'since', public.iso_z(v_review.updated_at),
    'held_by', public.review_held_by(v_review.state, v_review.words, v_review.watched),
    'place', (select jsonb_build_object('kind', v_review.kind, 'id', v_review.place_id, 'name', p.name, 'status', p.status)
                from (select s.name, case when s.deleted_at is null then s.status end as status from public.dive_sites as s
                       where v_review.kind = 'site' and s.id = v_review.place_id
                      union all
                      select c.name, case when c.deleted_at is null then c.status end from public.dive_centers as c
                       where v_review.kind = 'centre' and c.id = v_review.place_id) as p),
    'writer', (select jsonb_build_object(
                        'user_id', u.id, 'email', u.email, 'username', p.username, 'name', p.display_name,
                        'suspended_at', public.iso_z((select c.suspended_at from public.contributors as c where c.user_id = u.id)),
                        'reviews', (select count(*) from public.admin_reviews as r where r.user_id = u.id),
                        -- Of every one that was hidden, taken back since or not: deleting does not clear a record.
                        'hidden', (select count(*) from public.reviews as r where r.user_id = u.id and r.state = 'hidden' and r.id <> p_id))
                 from auth.users as u left join public.profiles as p on p.id = u.id
                where u.id = v_review.user_id),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', o.id, 'reason', o.reason, 'note', o.note, 'created_at', public.iso_z(o.created_at),
                         'user_id', o.reported_by, 'email', u.email, 'username', p.username, 'name', p.display_name)
                         order by o.created_at, o.id), '[]'::jsonb)
                  from public.reports as o
                  left join auth.users as u on u.id = o.reported_by
                  left join public.profiles as p on p.id = o.reported_by
                 where o.kind = 'review' and o.target_id = p_id and o.status = 'open'));
end;
$$;

-- Whether a report is one the admin has read: the same one with the same reason and note, since a diver who
-- reports again changes their open report in place (file 12). `p_seen` are `admin_review`'s `reports`.
create or replace function public.report_seen(o public.reports, p_seen jsonb)
  returns boolean
  language sql
  immutable
  set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p_seen) = 'array' then p_seen else '[]'::jsonb end) as s (r)
     where s.r ->> 'id' = o.id::text and s.r ->> 'reason' is not distinct from o.reason and s.r ->> 'note' is not distinct from o.note);
$$;

-- `p_reason` is for the writer, 1 to 500 characters (22023 without one, 22001 past the limit). Hiding the review
-- answers all its open reports, as `acted`; hiding one update answers those the admin has read (`p_reports`).
create or replace function public.admin_hide_review(
  p_id uuid,
  p_reason text,
  p_words text,
  p_update uuid default null,
  p_reports jsonb default '[]'::jsonb
)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_reason text := public.review_words(p_reason, 501);
  v_state text;
  v_words text;
begin
  perform public.require_admin();
  if v_reason is null then
    raise exception 'admin_hide_review: its writer is told why' using errcode = '22023';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'admin_hide_review: a reason is at most 500 characters' using errcode = '22001';
  end if;

  select r.state, r.words into v_state, v_words from public.reviews as r where r.id = p_id and not r.taken_back for update;
  if not found then
    raise exception 'admin_hide_review: no review %', p_id using errcode = 'P0002';
  end if;
  if p_update is not null then
    select u.state, u.words into v_state, v_words from public.review_updates as u where u.id = p_update and u.review_id = p_id for update;
    if not found then
      raise exception 'admin_hide_review: no update % under the review %', p_update, p_id using errcode = 'P0002';
    end if;
  end if;
  if v_state = 'hidden' then
    raise exception 'admin_hide_review: % is hidden already', coalesce(p_update, p_id) using errcode = '55000';
  end if;
  if v_words is distinct from p_words then
    raise exception 'admin_hide_review: the words of % changed meanwhile', coalesce(p_update, p_id) using errcode = '55000';
  end if;

  if p_update is null then
    update public.reviews as r set state = 'hidden', hidden_reason = v_reason, updated_at = now() where r.id = p_id;
  else
    update public.review_updates as u set state = 'hidden', hidden_reason = v_reason, updated_at = now() where u.id = p_update;
    update public.reviews as r set watched = true where r.id = p_id;
  end if;
  update public.reports as o set status = 'acted', closed_at = now(), updated_at = now()
   where o.kind = 'review' and o.target_id = p_id and o.status = 'open' and (p_update is null or public.report_seen(o, p_reports));
end;
$$;

-- Public from now on. The same words are not sent back to the admin; changed ones are read by the filter
-- again (file 19). Open reports stay open: they are answered by hiding or by `admin_dismiss_review`.
create or replace function public.admin_show_review(p_id uuid, p_words text, p_update uuid default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_review public.reviews%rowtype;
  v_state text;
  v_words text;
begin
  perform public.require_admin();
  select * into v_review from public.reviews as r where r.id = p_id for update;
  if not found then
    raise exception 'admin_show_review: no review %', p_id using errcode = 'P0002';
  end if;
  if v_review.taken_back then
    raise exception 'admin_show_review: its writer took % back, and nothing is left of it', p_id using errcode = '55000';
  end if;
  v_state := v_review.state;
  v_words := v_review.words;
  if p_update is not null then
    select u.state, u.words into v_state, v_words from public.review_updates as u where u.id = p_update and u.review_id = p_id for update;
    if not found then
      raise exception 'admin_show_review: no update % under the review %', p_update, p_id using errcode = 'P0002';
    end if;
  end if;
  if v_state = 'public' then
    raise exception 'admin_show_review: % is public already', coalesce(p_update, p_id) using errcode = '55000';
  end if;
  if v_words is distinct from p_words then
    raise exception 'admin_show_review: the words of % changed meanwhile', coalesce(p_update, p_id) using errcode = '55000';
  end if;

  if p_update is null then
    update public.reviews as r set state = 'public', hidden_reason = null, updated_at = now() where r.id = p_id;
  else
    update public.review_updates as u set state = 'public', hidden_reason = null, updated_at = now() where u.id = p_update;
  end if;
  -- Nothing under it is hidden any more, and the admin has looked: what its writer says next goes out again.
  update public.reviews as r set watched = false
   where r.id = p_id and r.watched and not exists (select 1 from public.review_updates as u where u.review_id = p_id and u.state = 'hidden');
end;
$$;

-- The reports the admin has read (`p_reports`), as `dismissed`: one sent or changed meanwhile stays open, and the
-- review waits on. 55000 when none of them is open as it was read.
create or replace function public.admin_dismiss_review(p_id uuid, p_reports jsonb, p_words text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_words text;
begin
  perform public.require_admin();
  select r.words into v_words from public.reviews as r where r.id = p_id and not r.taken_back for update;
  if not found then
    raise exception 'admin_dismiss_review: no review %', p_id using errcode = 'P0002';
  end if;
  if v_words is distinct from p_words then
    raise exception 'admin_dismiss_review: the words of % changed meanwhile', p_id using errcode = '55000';
  end if;
  update public.reports as o set status = 'dismissed', closed_at = now(), updated_at = now()
   where o.kind = 'review' and o.target_id = p_id and o.status = 'open' and public.report_seen(o, p_reports);
  if not found then
    raise exception 'admin_dismiss_review: none of these reports on % is open as it was read', p_id using errcode = '55000';
  end if;
end;
$$;

revoke all on function public.review_gone() from public, anon, authenticated;
revoke all on function public.report_seen(public.reports, jsonb) from public, anon, authenticated;
revoke all on function public.admin_review(uuid) from public, anon, authenticated;
revoke all on function public.admin_hide_review(uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admin_show_review(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.admin_dismiss_review(uuid, jsonb, text) from public, anon, authenticated;

grant execute on function public.admin_review(uuid) to authenticated;
grant execute on function public.admin_hide_review(uuid, text, text, uuid, jsonb) to authenticated;
grant execute on function public.admin_show_review(uuid, text, uuid) to authenticated;
grant execute on function public.admin_dismiss_review(uuid, jsonb, text) to authenticated;
