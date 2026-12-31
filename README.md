# Ponor

A free, offline-first dive log that *fills itself in*: after the first dive of a trip, you only touch what changed.

> **ponor**: in Czech, the submersion itself, how deep a thing sinks. In English, the karst opening where a surface stream leaves the daylight and becomes an underground river.

| Dives | New dive | Choose a site | A dive |
|---|---|---|---|
| <img src="docs/screenshots/dives-dark-en.png" width="200" alt="The Dives tab: dives grouped into trips, each with its depth in the colour of its depth band"> | <img src="docs/screenshots/new-dive-dark-en.png" width="200" alt="A new dive, with the site and the centre carried over from dive 126, each easy to clear"> | <img src="docs/screenshots/site-picker-dark-en.png" width="200" alt="Choose a site: a search field, a Near me button and the sites dived before"> | <img src="docs/screenshots/dive-dark-en.png" width="200" alt="A dive's detail page: its depth profile drawn in the depth colours with gas consumption, then the conditions as drawn tiles"> |

| Water and suit | A dive site | Map | Settings |
|---|---|---|---|
| <img src="docs/screenshots/new-dive-tiles-dark-en.png" width="200" alt="The new dive's water body and suit, picked from drawn tiles, the carried choices inverted"> | <img src="docs/screenshots/site-dark-en.png" width="200" alt="A dive site's page: its description, its types, water body and way in as tiles, then its facts"> | <img src="docs/screenshots/map-dark-en.jpg" width="200" alt="The Map tab: your dives counted per site"> | <img src="docs/screenshots/settings-dark-en.png" width="200" alt="Settings: units, language, earlier dives and location access"> |

<sub>iPhone simulator, dark theme (light ships too), invented demo dives.</sub>

## What it does

- **Logs a dive in a few taps.** A new dive starts from the last one: site, centre, entry, water, cylinders and gas, weights, suit, the gear you took, buddy and guide carry over, each easy to clear. Only the date is required.
- **Plans ahead.** Prepare a dive before you go and complete it afterwards.
- **Groups itself into trips.** There is no trip to create: the list groups dives by centre and date, and numbers them for you, counting the dives you logged before Ponor.
- **Shares sites and centres.** Pick a site from the ones you have dived, search the community catalogue, or find what is near you. A new site is checked against existing ones before it is saved.
- **Maps your dives** by site, with community sites and dive centres as layers you can switch on.
- **Imports from a dive computer.** Suunto's JSON export is read so far. An imported dive shows its depth profile and gas consumption. A profile is only ever drawn from recorded samples, never made up from max depth and duration.
- **Keeps the rest:** statistics, a certification wallet, CSV and JSON export, metric or imperial units, English and Czech, dark and light themes.
- **Works at sea.** Everything runs from a database on the phone. An account (email sign-in) is optional and only needed to back up, sync and share sites.

**Colour means depth, and nothing else.** Water takes away red first and blue last, so the depth colours run from red at the surface to indigo past 40 m. Every control stays monochrome.

**Status:** not in the app stores yet. The v1 release is tracked in [#22](https://github.com/alesdvorakcz/ponor/issues/22), and open work is in [the issues](https://github.com/alesdvorakcz/ponor/issues).

## How it's built

- [Expo](https://expo.dev) and React Native in TypeScript, with `expo-router`. It runs as a development build, not in Expo Go.
- `expo-sqlite` with Drizzle on the device: the local database is the source of truth.
- react-hook-form and Zod for the dive form; react-native-maps on the phone and MapLibre on [OpenFreeMap](https://openfreemap.org)'s tiles in the browser; react-native-svg for profiles; i18next for English and Czech.
- The same code runs in a browser through `react-native-web`, the database in the browser's own storage (wa-sqlite in OPFS). Once opened it opens without a network too ([`public/sw.js`](public/sw.js)). It is published to Cloudflare Pages by [`.github/workflows/web.yml`](.github/workflows/web.yml).
- A public website with a page for every dive site stands at [ponor.app](https://ponor.app), beside the app at `/app`, and is in [`website/`](website): React Router on a Cloudflare Worker, reading the same catalogue ([#181](https://github.com/alesdvorakcz/ponor/issues/181)).
- [Supabase](https://supabase.com) for accounts, Postgres with PostGIS, and the sync functions in [`supabase/`](supabase/README.md).

[DESIGN.md](DESIGN.md) is the plan and the record. [§0](DESIGN.md#0-name--visual-identity) has the name, palette and theme tokens, [§9](DESIGN.md#9-milestones) what is built and what is left, and [§10](DESIGN.md#10-decision-log) why each decision was made.

## Running it

You need Node 22 (see `.nvmrc`) and, for iOS, Xcode with an iOS simulator runtime.

```bash
npm ci
npm run ios     # builds the development build, installs it on a simulator and starts Metro
```

After the first build, `npm start` is enough until native code changes. `npm run android` is the Android equivalent; day-to-day checking happens on iOS.

The app needs no configuration: without a backend it logs dives offline, and every test passes. To try accounts and sync, copy `.env.example` to `.env` and set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` for your own Supabase project, with the migrations in [`supabase/`](supabase/README.md) applied. `.env.example` explains which key belongs there and which never does.

The browser build needs response headers a dev server does not send (cross-origin isolation, for the database), so it is run from an export, served with the headers Cloudflare Pages will use:

```bash
npm run web:export && node scripts/web/serve.mjs   # then open http://localhost:8090/app/
```

The public website has its own packages. `npm run dev` there needs `website/.dev.vars` with `SUPABASE_URL` and `SUPABASE_ANON_KEY`; its tests bring a made-up catalogue and need nothing.

```bash
cd website && npm ci && npm test
```

The checks CI runs on the app, and in `website/` on the website (without the lint):

```bash
npm run typecheck && npm run lint && npm test -- --ci
```

## Licence

Ponor is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You may read, run, change and share it for any non-commercial purpose. Commercial use needs the author's permission.
