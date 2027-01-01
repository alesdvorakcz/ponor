# A place's own picture (#267) Implementation Plan

> **For agentic workers:** this plan is carried out in the session that wrote it (superpowers:executing-plans), one commit a task, with a fresh reviewer over each pull request.

**Goal:** a site's page, a dive at it and its page on ponor.app show the site's own picture with its credit, offline too.

**Architecture:** the server keeps who says so in `site_pictures` and renders a short list into the synced column `dive_sites.pictures`, as file 17 does for `dive_centers.site_ids`. The files are WebP under `website/public/photos/`, served at `ponor.app/photos/<file>`. The phone draws the blurred preview out of the column at once and keeps the file in its cache folder.

**Tech Stack:** Postgres (Supabase), expo-sqlite + Drizzle, React Native, React Router on Cloudflare, sharp.

**Spec:** issue #267 (the approved design, board b267 on the design canvas).

## Global Constraints

- The picture is shown whole. Above it the file holds its own blurred, darkened top, 28 % of its width. Taller than 1.24 to 1 is cut to that, at a focus chosen per picture.
- A file is WebP, at most 1,320 px wide, never enlarged. The preview is a WebP 24 px wide, as base64 text.
- One element of the column: `{ file, width, height, top, preview, kind, year, author, licence, licence_url, source }`. `height` and `top` are the file's pixels; `top` is how many of them are the blurred part.
- `kind`: `photo` · `painting` · `drawing` · `print` · `model` · `replica` · `bell` · `lake` · `area`. Stored, never checked (§10).
- `licence`: `public_domain` is translated, any other word is shown as it is (`CC BY-SA 4.0`, `CC0`). `year` only when it is the year the picture was made. `author` null is *Unknown author*.
- At most five pictures a place; the pages show the first.
- No new native module. Public repository: no artifact links, keys or account ids.

## Review Focus

1. A column that is damaged, or has an element of a newer build: the page draws the next picture it can read, or none, and never fails.
2. A site merged into another: the survivor's own picture stays first and the other one comes after it.
3. A picture an admin took off comes back with the next run of the loader: it must not.
4. A phone with a build from before #267 pulls a place with a picture, then updates: the picture must arrive.
5. Two places with one name (*SMS Dresden*): the picture is tied to the place by its source key, never by its name.

## PR 1: the data

### Task 1: the server

**Files:** create `supabase/migrations/20260902091700_site_pictures.sql` (file 18), `supabase/tests/site_pictures.sql`; modify files 2 (column), 3 (comment), 4 (comment), 10 (`merge_place`, `erase_place`), 16 (`website_site` answers `pictures`); `supabase/README.md` (*Applying #267*), `supabase/tests/README.md`, `run.sh` (default section), `function_grants.sql` (count).

**Produces:** `dive_sites.pictures jsonb not null default '[]'`; `refresh_site_pictures(p_sites uuid[]) returns setof uuid`; `set_site_picture(p_site uuid, p_file text, p_on boolean)`; `move_site_pictures(p_id uuid, p_into uuid)`.

- [ ] Test first, in `site_pictures.sql`: the list renders in order, five at most, and only a changed site is stamped; a picture taken off by a person stays off after the loader's upsert; a merge puts the survivor's first; an erase empties; no client role reads the table or runs a function; `website_site` and `pull_catalogue` answer the list.
- [ ] Write file 18 and the changes; `run.sh fresh` and `upgrade` pass.

### Task 2: the phone

**Files:** `src/db/schema.ts`, migration `0024_site_pictures.sql`, `src/domain/types.ts`, `src/domain/sitePictures.ts` (new, with its test), `src/db/catalogue.ts` (`SERVER_AUTHORED`), `src/domain/dataExport.ts` (version 9), the parity tests and fixtures the column touches.

**Produces:** `DiveSite.pictures: unknown[]`; `sitePicture(pictures: unknown): SitePicture | null`, the first element it can read; `interface SitePicture { file: string; width: number; height: number; top: number; preview: string | null; kind: string; year: number | null; author: string | null; licence: string; licenceUrl: string | null; source: string | null }`.

- [ ] Tests: a pulled list lands; a create cannot set it; a damaged element is skipped; a file name that is not `[a-z0-9-]+\.webp` is no picture; 0024 moves the watermark and re-stamps clean sites as 0023 did for centres.

### Task 3: the list and the files

**Files:** `scripts/pictures/pictures.json` (the 189, each with the keys of its places), `scripts/pictures/list.mjs` (reads and checks it), `make.mjs` (Commons to `website/public/photos/`, sizes and previews back into the list, as `made`), `load.mjs` (dry run, `--write`), tests, `README.md`; `website/public/_headers` (a year, immutable), `website/wrangler.jsonc` (`ponor.app/photos/*`).

- [ ] Every author, year and licence read again from Commons and by eye where it is not plain.
- [ ] Tests: every entry has a licence this project may use, a link when it is a CC one, and a file that exists with the size the list says; no file without an entry; the loader writes, renews and deletes its own rows only.

### Task 4: the record

DESIGN.md §5, §6, §8, §10; the whole of CI's checks; an independent review; the pull request.

## PR 2: the app's pages, and PR 3: ponor.app

Planned in this file when PR 1 is merged, against the interfaces above.
