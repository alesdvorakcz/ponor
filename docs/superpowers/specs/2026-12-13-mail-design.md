# Mail at ponor.app (#14) — design

Issue #14, with the owner's decisions in its body (*Decided on the design board (2026-12-13)*). The canvas board `b14`
(*Work in progress*, strip 1 = A, strip 4 = B) is the visual target; the words are at the end of this document, so the board
is needed only for the look. This document says how it is built.

## Why

Supabase's built-in mailer sends plain, unbranded mails, two an hour, and only to the project team's own addresses: today a
stranger cannot create an account. The confirmation mail is also the first thing a new diver ever gets from Ponor. And the
admin's morning summary (#57) is built but has no provider to go through.

## Goals

- Both auth mails — *confirm your email* and *choose a new password* — arrive from `Ponor <support@ponor.app>` in the app's
  language, look like the app (board strip 1, A), and their links still open the app and sign the diver in.
- When the day's mails are used up, *New account* says so in place of the form, before anything is typed; a mail that fails
  after the press gets a true sentence instead of *Couldn't reach the server*.
- A forgotten password can still be reset when new accounts have used the day up.
- The admin's summary arrives, with yesterday's count; a warning comes the same day at 60 of 100.
- A mail to `support@ponor.app` reaches the owner.

## Non-goals

- Any other mail to divers (news, a rejected place). Marketing mail never goes through this.
- The month's limit (3,000): see *Changed from the board*.
- Counting the admin's own mails and tests by hand: a reserve covers them.
- Stopping somebody who signs up in bulk to use the day's mails up. **Known and accepted for now**: a script with ninety
  invented addresses can close *New account* until midnight UTC. The auth server limits sign-ups per network address, which
  slows one machine and stops no one else. The admin hears within the quarter of an hour, and signing in, the logbook and
  sync go on. A CAPTCHA is the real answer and would be its own issue.
- The word *phone* in a browser (#140).

## Anti-goals

- Anything new in the sign-up path that can make a sign-up fail.
- A new way to learn whether an address has an account.
- A key in git, in the SQL editor, in the chat, or in the issue.

## Approaches considered

1. **How the server knows the language.** (a) **In the redirect address** the app already sends — nothing stored, works for
   both mails — *picked*. (b) In the account's metadata: stored, stale after a language change, and a reset cannot set it.
   (c) Both languages in one mail: the owner turned it down.
2. **How the day's mails are counted.** (a) From `auth.users`' `confirmation_sent_at` and `recovery_sent_at`, which is what
   the owner was first told: somebody who asks twice counts once, so on a busy day the count would stay under the limit
   while Resend already refuses, and *New account* would never say so. (b) **A trigger on `auth.users` that adds one to a
   day's row whenever either stamp changes** — *picked*: exact, live, and a refused mail is not counted, because the server
   writes the stamp only after the mail has gone (or been queued, 4 below). Supabase allows triggers on `auth.users`.
   (c) Supabase's audit log: exact too, but it can be switched off in the dashboard, and grows with every session. (d) Asking
   Resend, whose answers carry
   the day's used number: needs a key with full access and a poll every few minutes, and the docs do not say whether mails
   sent over SMTP or plain reads carry it.
3. **Where the limit is said.** Over the form, or **instead of it** — *picked by the owner* (strip 4, B).
4. **When the app asks about the limit.** After a refused mail, or **before every press that sends one, and as the screen
   opens** — *picked*. Asking after rests on the server reporting the refusal, and the auth server can also send in the
   background (`email_background_sending`, off by default; what the hosted service sets is not published), where a refused
   mail reads as sent. Asking before works either way and answers every address the same.
5. **Supabase's *Send Email* hook** (our own function sends every auth mail): exact counts and any template language, but the
   templates move into SQL and a mail that fails is never seen by the app. Turned down.

## Changed from the board — approved by the owner with this document, 2026-12-13

- **The month's limit is dropped.** 100 a day for 30 days is 3,000, so the month can only run out after thirty full days
  in a row. If it ever does, the sentence after the press (*Couldn't send the email just now … try again later*) is true.
  Strip 4's last frame and two rows of the words table go.
- **New account closes at 90 and *Forgot password?* at 97, not both at 100.** Ten mails are kept back: seven for divers who
  already have an account and cannot get in, three for the admin's two mails and tests by hand. Otherwise ninety-five new
  accounts would lock every existing diver out of a reset, and the app would offer mails Resend already refuses. The
  warning and the summary say it in those numbers.

## The server: file 14, `supabase/migrations/20260902091300_mail.sql`

Two tables, closed to every client role like `review_settings` (RLS on, everything revoked, no policy; `schemaParity`'s
`POSTGRES_ONLY_TABLES` and `CLOSED_TABLES`). Neither holds an address or an account.

- **`mail_settings`** — at most one row, `id = 1`: `day_limit integer` (what the provider sends in a day; **null = no daily
  limit**), `created_at`, `updated_at`. **No row means 100**, the way `review_settings` means 3: the file inserts nothing.
- **`mail_days`** — `day text primary key` (`YYYY-MM-DD` in UTC, as Resend counts; text as every calendar date in this
  schema), `sent integer not null default 0`, `warned_at timestamptz`, `created_at`, `updated_at`. One small row a day;
  nothing deletes them.

Functions, each revoked from `public, anon, authenticated` by name (#60):

- **`mail_day_limit()` returns integer** — 100 with no row, else the row's value, null included. Granted to nobody; the
  functions below read it.
- **`count_auth_mail()`** — trigger function, `security definer`, `set search_path = ''`. Adds one to today's row
  (`insert … on conflict (day) do update`). Its whole body is inside `begin … exception when others then raise warning …
  end`, and the function carries `set lock_timeout = '1s'`, since a wait cut by the statement's own timeout would not be
  caught: a count that fails never fails a sign-up. The trigger: `create or replace trigger count_auth_mail after update of
  confirmation_sent_at, recovery_sent_at on auth.users for each row when (…)`, fired only when one of the two is not null
  and differs from before. `create or replace`, never `drop trigger`: dropping needs the table's owner.
- **`mail_limit_reached(p_mail text)` returns boolean** — `stable`, `security definer`, granted to `anon` and
  `authenticated`. `'confirm'`: true when the limit is not null and today's `sent >= limit - 10`; `'reset'`: `limit - 3`;
  anything else is `22023`. It says nothing more: no count, no date. It joins `GUEST_CALLABLE`.
- **`send_mail_warning()`** — when the limit is not null, today's `sent >= ceil(limit * 0.6)` and `warned_at` is null:
  sends the warning and stamps `warned_at`, only if the mail was handed over. Granted to nobody.
- The schedule, in file 12's form (only where `pg_cron` and `pg_net` are on): `ponor-mail-warning`, `*/15 * * * *`. A job of
  its own rather than a call from the trigger, so the sign-up path never touches Vault or the network.

**File 12 changes in three places:**

- `send_admin_mail(p_subject text, p_text text) returns boolean` — the Vault read and the `net.http_post` cut out of
  `send_admin_summary`, shared with the warning; false when something is missing, never an error. Granted to nobody.
- `send_admin_summary` calls it.
- `admin_summary` gains yesterday's line, from `mail_days`, while the limit is not null:
  - something waits: today's text plus `Yesterday 63 of 100 mails went out.` before the last line;
  - nothing waits and yesterday was under 60 %: null, as today;
  - nothing waits and yesterday reached 60 %: a mail with subject `Ponor: 63 of 100 mails sent yesterday`, text *Nothing
    waits in Ponor's review queue.* and the line;
  - yesterday reached `limit - 10`: the line reads `Yesterday 93 of 100 mails went out, so New account was closed for the
    rest of the day. The app told divers to try today.`

The warning: subject `Ponor: 60 of today's 100 mails sent`; text `60 of today's 100 mails have gone out: confirmations and
new passwords.` / `At 90 Ponor stops offering new accounts until midnight UTC and tells divers to try tomorrow, because the
provider refuses everything over 100.` / `To lift it today, move to the paid plan at Resend, then lift the limit in Ponor:
supabase/README.md, "Applying #14".`

**The suites that pin these files change with them, each on purpose**: `POSTGRES_ONLY_TABLES`, `CLOSED_TABLES` and the list of
triggers (`schemaParity`), `UNSYNCED_TABLES` (`testing/migrationSql.ts`), the one `do` block and `send_admin_summary`'s body
(`reviewParity`), the guest list and the counts (`functionGrantsParity`, `supabase/tests/function_grants.sql`).

## The app

- **`confirmationRedirect()`** (`cloud/authRedirect.ts`, `.web.ts`) adds `?lang=cs` when the app speaks Czech, and nothing in
  English: `ponor://?lang=cs`, `https://ponor.app/?lang=cs`. English and every older build keep today's address. The link
  comes back with `lang` beside `code`; `linkParams` already ignores what it does not know. The browser's address is
  cleaned by the move to the account screen, as today.
- **`cloud/mailLimit.ts`** — `mailLimitReached(client, 'confirm' | 'reset'): Promise<boolean | null>`. **`null` is *not
  known***: any error, a server without file 14 (PGRST202), no answer within 3 s. Not known never closes anything and never
  opens what was closed.
- **`AccountScreen`** asks when it opens for a guest, again on every switch to *New account*, and when the app comes back to
  the front (`useForegroundReturn`) — told *try tomorrow*, a diver may well come back to the same open screen.
  - *New account* with the answer `true`: the card (strip 4, B) in place of the field card and the note about the mail; the
    footer keeps *I already have an account* alone. The head, the perks and a kept logbook's line (#115) stay.
  - **A form is never taken away once typed in here**: an answer that arrives while *New account* is open replaces the form
    only while nothing has been typed in it since it was opened. What was typed on *Sign in* is kept in its rows for the way
    back, and does not count (changed while building: with *both rows empty* as the rule, an address typed on *Sign in* kept
    a form that could not work).
  - Only a real `false` brings the form back; `null` leaves what is on screen, so a diver who returns without a signal does
    not meet a form that cannot work.
- **The press asks first, both times.** *Create account* (after its two rows are checked) asks for `'confirm'`, *Forgot
  password?* for `'reset'`, before it even asks for an address. `true`: today's limit is said and nothing is sent, so the
  answer is the same for every address. `false` or `null`: the call goes as today.
- **When the mail fails anyway**: an `AuthRetryableFetchError` with status **500** from a sign-up or a reset is said as *the
  email couldn't be sent*, since the server answered and the mail is what it does there besides its own database. Every
  other status, 0 included, stays `serverUnreachable()`. The server's text is still never read.
- Four sentences (below), under the card's last row as strip 5 draws them — for *Forgot password?* too; an address's own
  refusal stays under the address.
- **What stays as it is today**: while mails fail for another reason, a sign-up with an address that has an account says
  *check your email* and one without says it failed, and a reset the other way round. Both leaks exist now with *Couldn't
  reach the server*; hiding them means claiming a mail is on its way.
- The four sentences and the card's two in `i18n/en.ts` and `cs.ts`. New styles in `theme/styles.ts` by token; the card is
  the notice's shape with a title (strip 4).

## The mails

- **`supabase/mail/confirm.html` and `reset.html`** are the source; the owner pastes them into Supabase's templates
  *Confirm sign up* and *Reset password*. The subjects are lines in *Applying #14*, with the same condition.
- The language: `{{ if eq .RedirectTo "ponor://?lang=cs" "https://ponor.app/?lang=cs" }}` … `{{ else }}` … `{{ end }}`, in the
  subject and once round the body's words. A pull request's preview gets English.
- Board strip 1 A and strips 2–3: a table layout 480 wide, inline styles with §0.2's light values, and one `<style>` with
  `prefers-color-scheme: dark` for the dark ones; `color-scheme` declared; the line for the inbox hidden at the top; the
  button a link with padding, `{{ .ConfirmationURL }}`. No other link, no number of hours, no long address.
- **The picture** is the app icon on its tile, 44 pt drawn at 132 px, `public/mail/icon.png`, made by `scripts/build-icons.mjs`
  from the same source as the app icon and held by `markAsset.test.ts`. `alt="Ponor"`, sized, so a blocked picture keeps
  its place.
- **Archivo** for programs that load fonts (Apple Mail): the Regular and SemiBold files the app ships, copied to
  `public/mail/` by the same build step, with `Access-Control-Allow-Origin: *` for `/mail/*` in `public/_headers`. Everybody
  else gets the system's sans.
- **A Jest suite holds the templates to the app**: it renders both languages with a small reader of exactly the template
  words used above (anything else fails), and checks that the Czech addresses are `confirmationRedirect`'s own on both
  platforms, that the only link is `{{ .ConfirmationURL }}` and the only other addresses are under `https://ponor.app/mail/`,
  that every colour is a §0.2 token, that the two files differ in words alone, and that *Applying #14*'s subjects match.

## Tests and proof

- Jest: `mailLimit` (true, false, an error, no answer in time), `auth` (each asks first and sends nothing when true; 500, 0,
  502), both redirects in both languages, `AccountScreen` (card, typed form kept, way back, foreground, late and missing
  answers), parity suites.
- SQL: `supabase/tests/mail.sql` on the throwaway Postgres, with `shim.sql` gaining the two stamps: a first and a repeated
  mail count, an unrelated update and a rolled-back one do not, a broken or a locked `mail_days` leaves the update standing,
  both limits at their edge, with no row and with null, the warning once, the summary's five shapes. `run.sh upgrade` for
  *Applying #14*, whose checks must tell a paste without file 12 and one without file 14.
- **A real auth server, locally, first of all** (done 2026-12-13, all of it as written here; the plan has the results): Supabase's own
  `supabase/gotrue` image with Postgres and a small mail catcher, never the project. It has to show: Czech and English
  subject and body chosen by the redirect; `ponor://?lang=cs` accepted from the list and refused without it; the link coming
  back with `lang` and `code`; one mail, one count, and a second mail to the same address counted again; a catcher that
  refuses → 500, no account, no count, and a retry that works. If the redirect does not carry the language, the fallback is
  the account's metadata for the first mail and English for the reset, and the owner hears before it is built.
- **What only the project can show**: whether a mail Resend refuses comes back as a 500 there, or reads as sent. Nothing in
  the design rests on it; the sentence *couldn't be sent* just never shows if not.
- The simulator and the browser for the screens, dark and light, both languages, with the keyboard up and large text.
- After the owner's setup: both mails for real, in Apple Mail, Gmail and one on a computer, dark and light.

## The owner's part — *Applying #14* in `supabase/README.md`, in this order

1. Resend: the account, and `ponor.app` in the Ireland region with its DNS records at Cloudflare, open and click tracking
   off, receiving off.
2. Cloudflare Email Routing: `support@ponor.app` forwards to the owner; a test mail arrives. (Webglobe, the registrar, in
   the design as approved; its mail service for the domain was switched off, found 2026-12-13.)
3. The paste, one transaction: files 12 and 14 whole. Checks: the tables are closed, a guest calls `mail_limit_reached` and
   not the rest, the trigger is there, the job is scheduled, `send_admin_mail` exists (file 12).
4. Redirect URLs: add `ponor://**`, since the dashboard refuses `ponor://?lang=cs` itself (found 2026-12-13). **Before a build with #14 is installed**: without it a Czech phone's link goes to the
   web app and cannot sign in. For signing in from a laptop's export in Czech, `http://localhost:8090/?lang=cs` too.
5. Resend: two keys, both *sending access* for `ponor.app` alone, one for the auth mails and one for the admin's. Each is
   shown once and goes straight into its form.
6. Supabase's SMTP form: `smtp.resend.com`, 465, user `resend`, the first key, sender `support@ponor.app`, name `Ponor`. Then
   Rate Limits: 100 mails an hour, so the hourly limit never answers before the day's.
7. After the merge and the web deploy, which serves the picture: the two templates and their subjects.
8. Vault, through its form: the second key, the sender and the recipient. Then `select public.send_admin_mail('Ponor: a test',
   'It works.');` and the provider's answer in `net._http_response` (200), because the summary itself sends nothing while
   nothing waits.
9. A sign-up and a reset with a real address, in both languages.

**The paid plan, around the release**: change it at Resend, then write `day_limit` null (the row may not exist yet, so an
insert with `on conflict (id) do update`) and raise the hourly limit. Until then *New account* still closes at 90. Back on
the free plan, 100 again. The README gives the line as text, not as a block the harness would paste. Step 3 can go up before
or after the app's build: an app without file 14 asks and gets no answer.

## Documents

DESIGN.md: §5 (both mails, the redirect's language, the counter), §0.6 (the account screen's new state), §8 (Resend holds a
diver's address and the mail for 30 days, in the US; costs), §9 (#14 done, what the owner still checks), §10 (the decisions
above, with what was turned down). #15's privacy text has to name Resend: a note goes on that issue when this merges. After
the merge the board moves to page G and the account screen's strip above it is redrawn as built (#37's rule).

## Left to the builder

The card's component and file, the timeout's shape, how the throwaway auth server is scripted, the exact table markup.

## Words

| Where | English | Czech |
|---|---|---|
| Confirm · subject | Confirm your email for Ponor | Potvrďte svůj e-mail pro Ponor |
| Confirm · inbox line | Open the link on the device you signed up on. | Odkaz otevřete na zařízení, kde jste účet zakládali. |
| Confirm · heading | Confirm your email | Potvrďte svůj e-mail |
| Confirm · text | You created a Ponor account with this address. Open the link on the device you signed up on, and you’re signed in. | S touto adresou jste si vytvořili účet v Ponoru. Otevřete odkaz na zařízení, kde jste účet zakládali, a budete přihlášeni. |
| Confirm · button | Confirm email | Potvrdit e-mail |
| Confirm · small print | The link works once. Didn’t create an account? Ignore this mail and nothing happens. | Odkaz funguje jen jednou. Účet jste nezakládali? E-mail ignorujte a nic se nestane. |
| New password · subject | Choose a new Ponor password | Nové heslo do Ponoru |
| New password · inbox line | Open the link on the device you asked from. | Odkaz otevřete na zařízení, ze kterého jste o heslo žádali. |
| New password · heading | Choose a new password | Zvolte si nové heslo |
| New password · text | You asked for a new password for this address. Open the link on the device you asked from, and Ponor lets you choose one. | Požádali jste o nové heslo k účtu s touto adresou. Otevřete odkaz na zařízení, ze kterého jste žádali, a Ponor vás nechá zvolit nové. |
| New password · button | Choose a new password | Zvolit nové heslo |
| New password · small print | The link works once. Didn’t ask for it? Ignore this mail and your password stays as it is. | Odkaz funguje jen jednou. Nežádali jste o něj? E-mail ignorujte, heslo zůstane stejné. |
| Both mails · foot | Ponor, your dive log. Something wrong? Reply to this mail. | Ponor, váš potápěčský deník. Něco nefunguje? Odpovězte na tento e-mail. |
| The card · title | No new accounts today | Dnes už nový účet založit nejde |
| The card · text | A new account needs an email from us, and today’s are used up. Try again tomorrow. Until then, your logbook works on this phone as it does now. | K novému účtu posíláme e-mail a dnešní počet už je vyčerpaný. Zkuste to prosím zítra. Deník zatím funguje v telefonu dál. |
| New account · today’s limit | We can’t send any more emails today. The account wasn’t created; try again tomorrow. Your logbook stays on this phone. | Dnes už další e-mail poslat nemůžeme. Účet se nevytvořil, zkuste to prosím zítra. Váš deník zůstává v telefonu. |
| New account · the mail failed | Couldn’t send the email just now. The account wasn’t created; try again later. | E-mail se teď nepodařilo odeslat. Účet se nevytvořil, zkuste to později. |
| Forgot password · today’s limit | We can’t send any more emails today. Try again tomorrow. | Dnes už další e-mail poslat nemůžeme. Zkuste to prosím zítra. |
| Forgot password · the mail failed | Couldn’t send the email just now. Try again later. | E-mail se teď nepodařilo odeslat. Zkuste to později. |
