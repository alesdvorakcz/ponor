-- run.sh upgrade (SECTION=147): what the project holds before #147, written onto `origin/main`'s files
-- 1-14 (`profiles` without a username or its stamps, no trigger on new accounts): an account with a
-- profile whose name needs tidying, one whose name breaks the new rule (no build ever wrote either,
-- but a direct call could have), and one with no profile at all. So the paste's cleaning meets both
-- names and `give_every_account_a_profile` meets a row with no username and an account with no row.
-- Its ids (`5e147000-…`) and stamps (2026-12-…) are its own, so a stamp the paste writes would show.
insert into auth.users (id, email) values
  ('5e147000-0000-0000-0000-0000000000d1', 'tidy@example.test'),
  ('5e147000-0000-0000-0000-0000000000d2', 'address@example.test'),
  ('5e147000-0000-0000-0000-0000000000d3', 'nobody@example.test');

insert into public.profiles (id, display_name, dives_before, created_at, updated_at) values
  ('5e147000-0000-0000-0000-0000000000d1', E'  Jana \n Nováková ', 118, '2026-12-01', '2026-12-01'),
  ('5e147000-0000-0000-0000-0000000000d2', 'someone@example.test', null, '2026-12-02', '2026-12-02');
