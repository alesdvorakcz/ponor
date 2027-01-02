-- Server-side tests for #43's second part: a review reported, held or hidden, and the admin's word on it.
-- One `\echo case: <name>` line before each block.
-- Run: supabase/tests/run.sh fresh supabase/tests/review_moderation.sql

create schema test;
grant usage on schema test to anon, authenticated;

create function test.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, false);
  set role authenticated;
end $$;
create function test.as_guest() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
  set role anon;
end $$;
create function test.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;

create function test.diver(n int) returns uuid language sql as $$ select ('43200000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid $$;
create function test.site(n int) returns uuid language sql as $$ select ('43200000-0000-0000-0000-0000000002' || lpad(n::text, 2, '0'))::uuid $$;
create function test.centre(n int) returns uuid language sql as $$ select ('43200000-0000-0000-0000-0000000003' || lpad(n::text, 2, '0'))::uuid $$;
create function test.dive(n int) returns uuid language sql as $$ select ('43200000-0000-0000-0000-0000000004' || lpad(n::text, 2, '0'))::uuid $$;
create function test.rep(n int) returns uuid language sql as $$ select ('43200000-0000-0000-0000-0000000005' || lpad(n::text, 2, '0'))::uuid $$;
create function test.upd(n int) returns uuid language sql as $$ select ('43200000-0000-0000-0000-0000000006' || lpad(n::text, 2, '0'))::uuid $$;
create function test.review_of(n int) returns uuid language sql security definer as $$ select id from public.reviews where dive_id = test.dive(n) $$;

create function test.push_dive(p_diver int, p_dive int, p_row jsonb) returns void language plpgsql as $$
begin
  perform test.as_user(test.diver(p_diver));
  perform public.push_changes(jsonb_build_object('dives', jsonb_build_array(
    jsonb_build_object('id', test.dive(p_dive), 'date', '2026-05-18', 'site_id', test.site(1), 'rating', 4, 'share', 'review') || p_row)));
  perform test.as_owner();
end $$;
-- What Tom (6) reads at site 1, the words as one line.
create function test.words() returns text language plpgsql as $$
declare v jsonb;
begin
  perform test.as_user(test.diver(6));
  v := public.place_reviews('site', test.site(1), 50);
  perform test.as_owner();
  return (select coalesce(string_agg(r ->> 'words', ' | ' order by n), '') from jsonb_array_elements(v -> 'reviews') with ordinality as t (r, n));
end $$;
-- The queue's items about reviews, as the admin gets them.
create function test.queue() returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform test.as_user(test.diver(9));
  v := public.admin_queue();
  perform test.as_owner();
  return (select coalesce(jsonb_agg(q), '[]'::jsonb) from jsonb_array_elements(v) as q where q ->> 'item' = 'review');
end $$;
create function test.said(p_id uuid) returns text language sql security definer as $$
  select words from public.reviews where id = p_id union all select words from public.review_updates where id = p_id $$;
create function test.open_reports(p_id uuid) returns uuid[] language sql security definer as $$
  select coalesce(array_agg(o.id), '{}') from public.reports as o where o.kind = 'review' and o.target_id = p_id and o.status = 'open' $$;
grant execute on all functions in schema test to anon, authenticated;

-- Jana (1), Petr (2), Luca (3), Tom (6); Eva (9) is the admin.
insert into auth.users (id, email) select test.diver(n), 'd' || n || '@example.com' from unnest(array[1, 2, 3, 6, 9]) as n;
update public.profiles set username = 'jana', display_name = 'Jana N.' where id = test.diver(1);
update public.profiles set username = 'petr_d' where id = test.diver(2);
update public.profiles set username = 'tomwhite' where id = test.diver(6);
insert into public.admins (user_id) values (test.diver(9));
insert into public.flagged_words (word, lang) values ('hookword', 'en');
insert into public.dive_sites (id, name, location, status, approved_at) values
  (test.site(1), 'Teti', extensions.st_setsrid(extensions.st_makepoint(16.1, 43.0), 4326), 'active', now() - interval '1 year');
insert into public.dive_centers (id, name, location, status, approved_at) values
  (test.centre(1), 'Nautica', extensions.st_setsrid(extensions.st_makepoint(16.1, 43.0), 4326), 'active', now() - interval '1 year');
do $$ begin
  perform test.push_dive(1, 1, '{"review": "About another wreck."}');
  perform test.push_dive(2, 2, '{"review": "A fine wall.", "date": "2026-05-10"}');
end $$;

\echo case: a review nobody has anything against is not in the queue
do $$ begin assert test.queue() = '[]'::jsonb, format('queue: %s', test.queue()); end $$;

\echo case: a signed-in diver reports a review, and only one that can be read
do $$ declare rid uuid := test.review_of(1); begin
  perform test.as_guest();
  begin perform public.report_place(test.rep(1), 'review', rid, 'other'); assert false, 'a guest reported'; exception when insufficient_privilege then null; end;
  perform test.as_user(test.diver(6));
  assert (public.report_place(test.rep(1), 'review', rid, 'other', 'There is no stern at this one.') ->> 'id')::uuid = test.rep(1), 'the report''s id';
  perform public.report_place(test.rep(1), 'review', rid, 'other', 'Sent twice.');
  begin perform public.report_place(test.rep(2), 'review', gen_random_uuid(), 'spam'); assert false, 'a report on no review'; exception when foreign_key_violation then null; end;
  perform test.as_user(test.diver(1));
  begin perform public.report_place(test.rep(3), 'review', rid, 'spam'); assert false, 'a diver reported their own'; exception when foreign_key_violation then null; end;
  perform test.as_owner();
  assert (select count(*) from public.reports where kind = 'review') = 1, 'not one report';
  assert test.words() = 'About another wreck. | A fine wall.', 'a report took the review away by itself';
end $$;

\echo case: a diver who blocks first and reports after is heard all the same
do $$ declare rid uuid := test.review_of(2); begin
  perform test.as_user(test.diver(6));
  perform public.block_diver(rid);
  perform public.report_place(test.rep(4), 'review', rid, 'offensive');
  perform public.unblock_diver((public.my_blocks() #>> '{0,id}')::uuid);
  perform test.as_owner();
  assert exists (select 1 from public.reports where id = test.rep(4)), 'the report was lost';
  delete from public.reports where id = test.rep(4);
end $$;

\echo case: the queue has one item for a review, with who reported it first and why
do $$ declare q jsonb; begin
  perform test.as_user(test.diver(2));
  perform public.report_place(test.rep(5), 'review', test.review_of(1), 'spam');
  perform test.as_owner();
  q := test.queue();
  assert jsonb_array_length(q) = 1, format('queue: %s', q);
  q := q -> 0;
  assert q ->> 'kind' = 'site' and (q ->> 'place_id')::uuid = test.site(1) and (q ->> 'edit_id')::uuid = test.review_of(1) and q ->> 'name' = 'Teti', format('what: %s', q);
  assert q ->> 'diver_username' = 'tomwhite' and q ->> 'reason' = 'other' and q ->> 'note' = 'There is no stern at this one.' and (q ->> 'approvals')::int = 2 and q ->> 'origin' = 'report', format('whose: %s', q);
  assert q ->> 'flagged' = 'false' and q ->> 'place_status' = 'active', format('marks: %s', q);
end $$;

\echo case: the admin opens it: the review as its writer has it, the place, the writer''s record, and every open report
do $$ declare v jsonb; refused int := 0; begin
  perform test.as_user(test.diver(6));
  begin perform public.admin_review(test.review_of(1)); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.admin_hide_review(test.review_of(1), 'x', test.said(test.review_of(1))); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.admin_show_review(test.review_of(1), test.said(test.review_of(1))); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.admin_dismiss_review(test.review_of(1), test.open_reports(test.review_of(1)), test.said(test.review_of(1))); exception when insufficient_privilege then refused := refused + 1; end;
  assert refused = 4, format('%s of 4 refused', refused);
  perform test.as_user(test.diver(9));
  v := public.admin_review(test.review_of(1));
  begin perform public.admin_review(gen_random_uuid()); assert false, 'a review that is not there'; exception when no_data_found then null; end;
  perform test.as_owner();
  assert v #>> '{review,words}' = 'About another wreck.' and v #>> '{review,state}' = 'public' and v #>> '{place,name}' = 'Teti' and v #>> '{place,status}' = 'active' and v ->> 'since' ~ 'Z$', format('opened: %s', v);
  assert (v #>> '{writer,user_id}')::uuid = test.diver(1) and v #>> '{writer,username}' = 'jana' and (v #>> '{writer,reviews}')::int = 1 and (v #>> '{writer,hidden}')::int = 0, format('writer: %s', v -> 'writer');
  assert jsonb_array_length(v -> 'reports') = 2 and v #>> '{reports,0,username}' = 'tomwhite' and v #>> '{reports,0,reason}' = 'other' and v #>> '{reports,1,username}' = 'petr_d', format('reports: %s', v -> 'reports');
end $$;

\echo case: dismissed, the reports are answered and the review stays
do $$ begin
  perform test.as_user(test.diver(9));
  perform public.admin_dismiss_review(test.review_of(1), test.open_reports(test.review_of(1)), test.said(test.review_of(1)));
  begin perform public.admin_dismiss_review(test.review_of(1), test.open_reports(test.review_of(1)), test.said(test.review_of(1))); assert false, 'dismissed twice'; exception when object_not_in_prerequisite_state then null; end;
  perform test.as_owner();
  assert test.queue() = '[]'::jsonb and test.words() = 'About another wreck. | A fine wall.', 'dismissing did something else';
  assert (select bool_and(status = 'dismissed' and closed_at is not null) from public.reports where kind = 'review'), 'the reports are not dismissed';
end $$;

\echo case: hiding asks for a reason, which the writer reads and nobody else
do $$ declare v jsonb; begin
  perform test.as_user(test.diver(6));
  perform public.report_place(test.rep(6), 'review', test.review_of(1), 'other');
  perform test.as_user(test.diver(9));
  begin perform public.admin_hide_review(test.review_of(1), '   ', test.said(test.review_of(1))); assert false, 'hidden without a reason'; exception when invalid_parameter_value then null; end;
  begin perform public.admin_hide_review(test.review_of(1), repeat('a', 501), test.said(test.review_of(1))); assert false, 'a reason past its limit'; exception when string_data_right_truncation then null; end;
  perform public.admin_hide_review(test.review_of(1), ' It is about another wreck. ', test.said(test.review_of(1)));
  begin perform public.admin_hide_review(test.review_of(1), 'Again.', test.said(test.review_of(1))); assert false, 'hidden twice'; exception when object_not_in_prerequisite_state then null; end;
  perform test.as_owner();
  assert test.words() = 'A fine wall.' and test.queue() = '[]'::jsonb, 'hidden, and still read or still waiting';
  assert (select status = 'acted' from public.reports where id = test.rep(6)), 'the report is not answered';
  perform test.as_user(test.diver(1));
  v := public.my_reviews() -> 0;
  perform test.as_user(test.diver(6));
  begin perform public.report_place(test.rep(7), 'review', test.review_of(1), 'spam'); assert false, 'a hidden review reported'; exception when foreign_key_violation then null; end;
  perform test.as_owner();
  assert v ->> 'state' = 'hidden' and v ->> 'hidden_reason' = 'It is about another wreck.', format('mine: %s', v);
end $$;

\echo case: shown again, it is public and the reason is gone
do $$ begin
  perform test.as_user(test.diver(9));
  perform public.admin_show_review(test.review_of(1), test.said(test.review_of(1)));
  begin perform public.admin_show_review(test.review_of(1), test.said(test.review_of(1))); assert false, 'shown twice'; exception when object_not_in_prerequisite_state then null; end;
  perform test.as_owner();
  assert test.words() = 'About another wreck. | A fine wall.' and (select hidden_reason is null from public.reviews where id = test.review_of(1)), 'not shown, or with a reason';
end $$;

\echo case: a listed word brings a review to the queue, and the admin''s yes lasts until the words change
do $$ declare q jsonb; begin
  perform test.push_dive(3, 3, '{"review": "Hookword everywhere.", "date": "2026-05-01"}');
  q := test.queue() -> 0;
  assert q ->> 'origin' = 'word' and q ->> 'flagged' = 'true' and q -> 'reason' = 'null'::jsonb and (q ->> 'diver')::uuid = test.diver(3) and (q ->> 'edit_id')::uuid = test.review_of(3), format('queue: %s', q);
  perform test.as_user(test.diver(9));
  perform public.admin_show_review(test.review_of(3), test.said(test.review_of(3)));
  perform test.as_owner();
  assert test.words() ~ 'Hookword' and test.queue() = '[]'::jsonb, 'the admin said yes';
  perform test.push_dive(3, 3, '{"rating": 2, "date": "2026-05-01"}');
  assert test.words() ~ 'Hookword', 'a new rating sent the same words back to the admin';
  perform test.push_dive(3, 3, '{"review": "Hookword, again.", "date": "2026-05-01"}');
  assert test.words() !~ 'Hookword' and jsonb_array_length(test.queue()) = 1, 'new words were not looked at';
end $$;

\echo case: words changed since the admin looked are neither shown nor hidden unseen
do $$ declare rid uuid := test.review_of(3); v_seen text := test.said(test.review_of(3)); begin
  perform test.push_dive(3, 3, '{"review": "Hookword, and worse.", "date": "2026-05-01"}');
  perform test.as_user(test.diver(9));
  begin perform public.admin_show_review(rid, v_seen); assert false, 'new words went out unseen'; exception when object_not_in_prerequisite_state then null; end;
  begin perform public.admin_hide_review(rid, 'No.', v_seen); assert false, 'hidden for words that are gone'; exception when object_not_in_prerequisite_state then null; end;
  begin perform public.admin_show_review(rid, null); assert false, 'shown without its words'; exception when object_not_in_prerequisite_state then null; end;
  perform test.as_owner();
  assert (select state = 'held' from public.reviews where id = rid), 'it moved';
end $$;

\echo case: an update waits and is hidden on its own, and its review stays
do $$ declare rid uuid := test.review_of(2); v jsonb; q jsonb; begin
  update public.reviews set editable_until = now() - interval '1 second' where id = rid;
  perform test.as_user(test.diver(2));
  perform public.save_review_update(test.upd(1), rid, 'A hookword on the buoy.');
  perform test.as_owner();
  select x into q from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid;
  assert q ->> 'origin' = 'update' and q ->> 'flagged' = 'true', format('queue: %s', q);
  assert test.words() ~ 'A fine wall', 'the review went with its update';
  perform test.as_user(test.diver(9));
  begin perform public.admin_hide_review(rid, 'x', test.said(gen_random_uuid()), gen_random_uuid()); assert false, 'an update that is not there'; exception when no_data_found then null; end;
  perform public.admin_hide_review(rid, 'Not about the site.', test.said(test.upd(1)), test.upd(1));
  perform test.as_user(test.diver(2));
  select r into v from jsonb_array_elements(public.my_reviews()) as r where (r ->> 'dive_id')::uuid = test.dive(2);
  perform test.as_owner();
  assert v ->> 'state' = 'public' and v #>> '{updates,0,state}' = 'hidden' and v #>> '{updates,0,hidden_reason}' = 'Not about the site.', format('mine: %s', v);
  assert test.words() ~ 'A fine wall', 'hiding the update hid the review';
  perform test.as_user(test.diver(9));
  perform public.admin_show_review(rid, test.said(test.upd(1)), test.upd(1));
  perform test.as_owner();
  assert (select state = 'public' and hidden_reason is null from public.review_updates where id = test.upd(1)), 'the update is not shown';
end $$;

\echo case: an update under a hidden review waits for nobody, until the review is shown again
do $$ declare rid uuid := test.review_of(2); begin
  update public.review_updates set state = 'held' where id = test.upd(1);
  assert exists (select 1 from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid), 'a held update does not wait';
  perform test.as_user(test.diver(9));
  perform public.admin_hide_review(rid, 'No.', test.said(rid));
  perform test.as_owner();
  assert not exists (select 1 from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid), 'a hidden review waits for its update';
  perform test.as_user(test.diver(9));
  perform public.admin_show_review(rid, test.said(rid));
  perform test.as_owner();
  assert exists (select 1 from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid), 'shown, and its update is forgotten';
  update public.review_updates set state = 'public' where id = test.upd(1);
end $$;

\echo case: a review deleted for good answers its reports; one taken back keeps them, and comes back to the admin
do $$ declare rid uuid := test.review_of(1); begin
  perform test.as_user(test.diver(6));
  perform public.report_place(test.rep(8), 'review', rid, 'spam');
  perform test.as_owner();
  perform test.push_dive(1, 1, '{"share": "anonymous"}');
  assert (select taken_back and words is null and state = 'public' from public.reviews where id = rid), 'a reported one is not kept, or not emptied';
  assert not exists (select 1 from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid), 'nothing is left of it, and it waits';
  assert test.words() !~ 'another wreck', 'taken back, and read';
  perform test.as_user(test.diver(1));
  assert not exists (select 1 from jsonb_array_elements(public.my_reviews()) as m where (m ->> 'id')::uuid = rid), 'taken back, and its writer still has it';
  perform test.as_user(test.diver(9));
  begin perform public.admin_review(rid); assert false, 'the admin opened an emptied review'; exception when no_data_found then null; end;
  perform test.as_owner();
  perform test.push_dive(1, 1, '{"review": "About another wreck."}');
  assert test.review_of(1) = rid and exists (select 1 from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid and x ->> 'origin' = 'report'), 'written again, and the report is forgotten';
  delete from public.reviews where id = rid;
  assert (select status = 'closed' and closed_at is not null from public.reports where id = test.rep(8)), 'the report outlived its review';
  perform test.push_dive(1, 1, '{"review": "About another wreck."}');
end $$;

\echo case: a hidden one that was taken back cannot be shown, since nothing is left of it
do $$ declare rid uuid := test.review_of(1); begin
  perform test.as_user(test.diver(9));
  perform public.admin_hide_review(rid, 'No.', test.said(rid));
  perform test.as_owner();
  perform test.push_dive(1, 1, '{"share": "anonymous"}');
  perform test.as_user(test.diver(9));
  begin perform public.admin_show_review(rid, test.said(rid)); assert false, 'an emptied review was shown'; exception when object_not_in_prerequisite_state then null; end;
  perform test.as_owner();
end $$;

\echo case: an update written again after one was hidden waits for the admin, and is not marked as a listed word
do $$ declare rid uuid := test.review_of(2); q jsonb; begin
  perform test.as_user(test.diver(9));
  perform public.admin_hide_review(rid, 'Off topic.', test.said(test.upd(1)), test.upd(1));
  perform test.as_user(test.diver(2));
  perform public.save_review_update(test.upd(2), rid, 'The same again, in other words.');
  perform test.as_owner();
  assert (select state = 'held' from public.review_updates where id = test.upd(2)), 'the hidden update is back';
  select x into q from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid;
  assert q ->> 'origin' = 'update' and q ->> 'flagged' = 'false', format('queue: %s', q);
  delete from public.review_updates where id = test.upd(2);
  perform test.as_user(test.diver(9));
  perform public.admin_show_review(rid, test.said(test.upd(1)), test.upd(1));
  perform test.as_owner();
end $$;

\echo case: dismissing answers the reports the admin saw, about the words the admin saw
do $$ declare rid uuid := test.review_of(2); v_seen uuid[]; begin
  perform test.as_user(test.diver(6));
  perform public.report_place(test.rep(20), 'review', rid, 'spam');
  perform test.as_owner();
  v_seen := test.open_reports(rid);
  perform test.as_user(test.diver(1));
  perform public.report_place(test.rep(21), 'review', rid, 'personal', 'That is my address.');
  perform test.as_user(test.diver(9));
  begin perform public.admin_dismiss_review(rid, v_seen, 'Other words.'); assert false, 'dismissed for words that are gone'; exception when object_not_in_prerequisite_state then null; end;
  perform public.admin_dismiss_review(rid, v_seen, test.said(rid));
  perform test.as_owner();
  assert (select status from public.reports where id = test.rep(20)) = 'dismissed' and (select status from public.reports where id = test.rep(21)) = 'open', 'a report nobody read was dismissed';
  perform test.as_user(test.diver(9));
  begin perform public.admin_dismiss_review(rid, v_seen, test.said(rid)); assert false, 'dismissed twice'; exception when object_not_in_prerequisite_state then null; end;
  perform public.admin_dismiss_review(rid, test.open_reports(rid), test.said(rid));
  perform test.as_owner();
end $$;

\echo case: a reporter who deletes the account is nobody, and never the writer
do $$ declare rid uuid := test.review_of(2); q jsonb; begin
  insert into auth.users (id, email) values (test.diver(8), 'd8@example.com');
  perform test.as_user(test.diver(8));
  perform public.report_place(test.rep(22), 'review', rid, 'spam');
  perform test.as_owner();
  delete from auth.users where id = test.diver(8);
  select x into q from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid;
  assert q ->> 'origin' = 'report' and q -> 'diver' = 'null'::jsonb and q -> 'diver_username' = 'null'::jsonb and q -> 'diver_email' = 'null'::jsonb, format('queue: %s', q);
  perform test.as_user(test.diver(9));
  perform public.admin_dismiss_review(rid, test.open_reports(rid), test.said(rid));
  perform test.as_owner();
end $$;

\echo case: a review at a place only its diver has is not the admin''s to read, until the place is shared
do $$ declare rid uuid; begin
  insert into public.dive_sites (id, name, location, status, created_by) values
    (test.site(5), 'My secret quarry', extensions.st_setsrid(extensions.st_makepoint(16.5, 43.0), 4326), 'private', test.diver(3));
  perform test.push_dive(3, 5, jsonb_build_object('site_id', test.site(5), 'review', 'Hookword at home.'));
  rid := test.review_of(5);
  assert (select state = 'held' from public.reviews where id = rid), 'no review was made';
  assert not exists (select 1 from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid), 'a private place is in the queue';
  perform test.as_user(test.diver(9));
  assert public.admin_diver(test.diver(3))::text !~ 'secret quarry|at home', 'a private place is on the diver''s page';
  begin perform public.admin_review(rid); assert false, 'a review at a private place was opened'; exception when no_data_found then null; end;
  perform test.as_owner();
  update public.dive_sites set status = 'pending' where id = test.site(5);
  assert exists (select 1 from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid), 'shared, and its review does not wait';
  delete from public.reviews where id = rid;
  delete from public.dives where id = test.dive(5);
  delete from public.dive_sites where id = test.site(5);
end $$;

\echo case: a held review waits from when it was held, however often its dive is saved
do $$ declare rid uuid := test.review_of(3); v_since timestamptz := now() - interval '5 days'; begin
  assert (select state = 'held' from public.reviews where id = rid), 'not held to begin with';
  update public.reviews set updated_at = v_since where id = rid;
  perform test.push_dive(3, 3, jsonb_build_object('review', test.said(rid), 'date', '2026-05-01', 'notes', 'A word for me.', 'rating', 3));
  perform test.push_dive(3, 3, '{"review": "Hookword, once more.", "date": "2026-05-01"}');
  assert (select updated_at = v_since from public.reviews where id = rid), 'saving the dive started the wait again';
end $$;

\echo case: a suspended diver''s reviews do not wait, since nobody reads them
do $$ begin
  insert into public.contributors (user_id, suspended_at) values (test.diver(3), now());
  assert test.queue() = '[]'::jsonb, format('queue: %s', test.queue());
  delete from public.contributors where user_id = test.diver(3);
  assert jsonb_array_length(test.queue()) = 1, 'let back, and not waiting';
end $$;

\echo case: a centre''s review is reported, held and hidden in the same way
do $$ declare rid uuid; q jsonb; begin
  perform test.as_user(test.diver(2));
  perform public.save_center_review(test.centre(1), 1, p_words => 'Hookword staff.');
  perform test.as_owner();
  rid := (select id from public.reviews where kind = 'centre');
  select x into q from jsonb_array_elements(test.queue()) as x where (x ->> 'edit_id')::uuid = rid;
  assert q ->> 'kind' = 'centre' and q ->> 'name' = 'Nautica' and q ->> 'place_status' = 'active', format('queue: %s', q);
  perform test.as_user(test.diver(9));
  perform public.admin_hide_review(rid, 'Names a person.', test.said(rid));
  assert public.admin_review(rid) #>> '{place,kind}' = 'centre', 'the place of a centre''s review';
  perform test.as_owner();
end $$;

\echo case: a diver''s page in the admin area lists their reviews with where each stands
do $$ declare v jsonb; begin
  perform test.as_user(test.diver(9));
  v := public.admin_diver(test.diver(2));
  perform test.as_owner();
  assert (v ->> 'reviews_total')::int = 2 and jsonb_array_length(v -> 'reviews') = 2, format('reviews: %s', v -> 'reviews');
  assert (select string_agg(format('%s %s %s', r ->> 'kind', r ->> 'place_name', r ->> 'state'), ', ' order by r ->> 'kind') from jsonb_array_elements(v -> 'reviews') as r) = 'centre Nautica hidden, site Teti public', format('reviews: %s', v -> 'reviews');
  assert v #>> '{reviews,0,id}' is not null and v #>> '{reviews,0,rating}' is not null and v -> 'reviews' -> 0 ? 'words', format('reviews: %s', v -> 'reviews');
end $$;

\echo case: the morning mail counts them
do $$ declare v jsonb; begin
  v := public.admin_summary();
  assert v ->> 'text' ~ '- 1 review waiting, 1 flagged', format('mail: %s', v ->> 'text');
  assert v ->> 'subject' ~ '^Ponor: 1 waiting for review, 1 flagged$', format('subject: %s', v ->> 'subject');
  perform test.as_user(test.diver(6));
  perform public.report_place(test.rep(9), 'review', test.review_of(2), 'spam');
  perform test.as_owner();
  v := public.admin_summary();
  assert v ->> 'text' ~ '- 2 reviews waiting, 1 flagged', format('mail: %s', v ->> 'text');
  perform test.as_user(test.diver(9));
  perform public.admin_dismiss_review(test.review_of(2), test.open_reports(test.review_of(2)), test.said(test.review_of(2)));
  perform test.as_owner();
  perform test.as_user(test.diver(9));
  perform public.admin_show_review(test.review_of(3), test.said(test.review_of(3)));
  perform test.as_owner();
  assert public.admin_summary() is null, 'a mail about nothing';
end $$;
