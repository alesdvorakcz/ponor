import { type Dive } from './types';
import { wordsOf } from './words';

/**
 * The fields `searchDives` matches against, and no others. DESIGN.md §3
 * calls this "search", not a filter: it covers the free text a diver might
 * recall a dive by — site, centre, buddy, guide, title, notes — and
 * deliberately skips numeric/enum fields (depth, water body, rating, ...),
 * which belong to a filter, not a search box.
 *
 * Every field named here is `string | null` on `Dive` (§6). Picking exactly
 * these keys, rather than typing this as `(keyof Dive)[]`, is what makes
 * adding a non-string field to this list a compile error instead of a
 * runtime crash the first time `value.toLowerCase()` below hits it.
 */
const SEARCHABLE_FIELDS: readonly (keyof Pick<
  Dive,
  'siteName' | 'centerName' | 'buddy' | 'guide' | 'title' | 'notes'
>)[] = ['siteName', 'centerName', 'buddy', 'guide', 'title', 'notes'];

/**
 * How text is read before it is matched — the query and the value alike, and the one
 * owner of that rule (§4.1).
 *
 * Trimmed, then lowercased with `toLowerCase()` rather than `toLocaleLowerCase()`:
 * matching must not depend on the viewing device's OS locale, which is independent of
 * the app's content languages (English and Czech). Czech diacritics fold identically
 * under both functions, so nothing is lost by avoiding the locale-sensitive form.
 *
 * **Then the accents come off** (M2j), which is §10's queued rule — `zelezna` finds `Železná` —
 * and the reason it is queued rather than obvious: a Czech diver types on whatever keyboard is
 * in front of them, and *Divoká Šárka* typed as *Divoka Sarka* was two accents away from
 * matching nothing at all.
 *
 * `normalize('NFD')` splits every precomposed letter into a base and its combining marks, and
 * the marks are then dropped. **The range is `U+0300–U+036F` — Combining Diacritical Marks —
 * and not `\p{Mn}`, which is the wider set and the wrong one.** `\p{Mn}` would also strip
 * Arabic harakat and Indic vowel signs, where a mark is not an accent on a letter but part of
 * what the letter says; Postgres' `unaccent` leaves those alone, so the wider regex would
 * *manufacture* the disagreement between the two sides that this change exists to remove.
 * Normalising first is also what makes the fold indifferent to how the text arrived: an iOS
 * keyboard gives `Železná` precomposed and a paste from macOS gives it decomposed, and those
 * are two different strings until this line runs on both.
 *
 * **The two folds are not the same function, and the gap is recorded rather than papered over.**
 * `public.name_fold` (supabase/migrations/20260902090500_catalogue_rpcs.sql) is the server's
 * half, and it is Postgres' `unaccent` dictionary, which folds things this does not: `ø`→`o`,
 * `ß`→`ss`, `æ`→`ae`, `ł`→`l` have no canonical decomposition, so NFD leaves them exactly as
 * they were. They agree on Czech, which is what §10 asked for, and on every accented Latin-1
 * vowel. `search.test.ts` pins each known divergence by name — copying `unaccent`'s rule table
 * into JavaScript would be a second copy of a dictionary Postgres itself calls mutable, which
 * is why the gap is documented instead of closed.
 *
 * **Both sides go through it**, which is what makes this a rule rather than a
 * convenience: a query folded one way and a value folded another is a matcher that
 * disagrees with itself. Trimming the value changes no `includes` result — a needle
 * cannot carry the outer whitespace a trim would remove, because it was trimmed too —
 * so this is exactly the same search it was before the fold was extracted.
 *
 * `domain/suggest.ts` reads the same function for autocomplete (§2.3), deliberately
 * rather than writing the same two calls out again. They answer different questions —
 * `searchDives` below asks which DIVES match, `suggestFrom` asks which VALUES of one
 * field to offer — but what a typed string *means* before either of them compares
 * anything is one question. That is not hypothetical any more: M2j added the diacritic
 * fold *here*, and both features got it in the same edit. Written twice, it would have
 * landed in one and quietly left the other behind.
 *
 * **This is a *match fold*, not an identity key**, and the two must not be merged: folding an
 * identity would make `Zelezna` and `Železná` one thing, so a rename would silently collide
 * with a record spelled differently. (`presetNameKey` was the identity key beside it until
 * #44 removed presets.)
 */
export function foldForMatching(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * DESIGN.md §3: the Dives list has search. Pure filtering over an
 * already-loaded, in-memory list — a personal logbook is small enough that
 * there is no reason to push this into SQL, and staying in memory means it
 * composes for free with `groupIntoTrips`, which expects the same plain
 * `Dive[]` shape.
 *
 * `query` is trimmed first; an empty or whitespace-only query returns
 * `dives` itself, unfiltered — search is treated as inactive, not as a
 * needle that happens to be a substring of every string.
 *
 * A dive matches when the folded query is a substring of any of
 * `SEARCHABLE_FIELDS`, both sides read through `foldForMatching` above — see
 * it for why the fold is `toLowerCase()` and why it is one function rather
 * than a pair of calls repeated per matcher.
 *
 * All six searchable fields are nullable, and `null` is skipped rather than
 * coerced to a string: `String(null)` is `"null"`, which would make an
 * otherwise-empty dive match a search for "ull" — the kind of bug that looks
 * like magic when a diver reports it. Skipping `null` is also what keeps
 * this from throwing on a dive whose fields are all `null`; it simply
 * matches nothing.
 *
 * Filters only — never sorts or groups — so the result is `dives` in its
 * original order, and a caller composing this with `groupIntoTrips` needs no
 * special-casing on either side.
 */
export function searchDives(dives: Dive[], query: string): Dive[] {
  const needle = foldForMatching(query);
  if (needle === '') return dives;

  return dives.filter((d) =>
    SEARCHABLE_FIELDS.some((field) => {
      const value = d[field];
      return value !== null && foldForMatching(value).includes(needle);
    }),
  );
}

/**
 * **A catalogue directory, as a list** — every row the device holds that the query names, in the
 * order they are shown. §3's centres directory (M3c) and its sites directory (M3f) are both this
 * function; it was `browseCenters` while there was only one.
 *
 * **One function rather than two**, on `withPoints`' own reasoning (domain/mapSites.ts):
 * `dive_sites` and `dive_centers` are the same table under two names (file 2 of the migrations
 * gives them the same shape, §5 covers them in one sentence), and "which of these rows does this
 * query name, and in what order" has exactly one answer for both. A `browseSites` beside it would
 * not be a deliberate near-duplicate answering a different question — it would be the same
 * fifteen lines twice, which is the defect §4.1 opens with. It was already generic over the row
 * before the second caller existed; only the name and this paragraph changed.
 *
 * ── Its sibling above, and the two axes it differs on (§4.1 asks a near-duplicate to say) ──
 *
 * `searchDives` filters the diver's own logbook across six columns and **never sorts**, because
 * a logbook already has an order (§2.5) and a filtered logbook keeps it. This reads community
 * rows by their names — the name, and a site's other names (#31) — and it **does** order them:
 * a directory has no order of its own to preserve, so something has to choose one, and leaving it
 * to whatever SQLite happened to return would make the same list read differently on two devices.
 *
 * Both go through `foldForMatching`, on both sides, which is the point of that function having
 * one owner: `zelezna` finds `Železná` here for exactly the reason it does in the logbook and on
 * the server (§2.3, M2j), without this file deciding anything about accents.
 *
 * ── Alphabetical, and the rejected alternative ────────────────────────────────────────────
 *
 * By folded name, then by id so two rows spelled the same way cannot swap places between
 * renders. Folded rather than `localeCompare`d deliberately: this repo keeps comparisons off the
 * device's locale and ICU build wherever it can (`foldForMatching`'s own note on
 * `toLocaleLowerCase`), and folding puts `Železná` next to `Zelena` rather than after `Z…`
 * everything, which is where a Czech diver looks for it.
 *
 * **Rejected: the diver's own places first.** It is §2.1's "the app learns" and it is the wrong
 * rule here — this list's job is to let a diver *find* a shop or a rock, including one they have
 * never been to, and a list whose top changes as the logbook grows is one a diver cannot learn
 * the shape of. The dives they have at each row are on the row itself (`formatCenterRow`,
 * `formatSiteRow`), which is where that fact belongs.
 *
 * An empty query is the whole catalogue rather than nothing at all: this is a directory first
 * and a search second, which is the difference between it and `SearchScreen` (that one clears
 * its list on arrival, because the list it would otherwise show is the one the diver just left).
 *
 * A row it cannot read costs that row rather than the screen — the stance every list rule in
 * `domain/` takes, because this runs during render over whatever the database handed back.
 *
 * **A site is found by any name it goes by** (#31): a row whose own name does not match is still
 * kept when one of its other names does (`alsoCalled` below). The order stays the row's own
 * name's, so *Kamena vrata* found by *Stone Gate* sits under K, where the list always shows it. A
 * centre has no other names, so for the centres directory this changes nothing.
 *
 * **And by its region's name** (#93, strip 8, *with search*): typing *red sea* lists every place the
 * curated list puts in the Red Sea. The caller says how a row's region is named (`foldedRegionOf`,
 * since a row holds only the region's id and the names live in their own table) and hands the name
 * **already folded** — once per region, by `foldedRegionNames` (domain/regions.ts), memoised on the
 * region list — so a keystroke folds no region name at all, for the reason #36 folds each row's own
 * name once. Without the reader, or for a row in no region, nothing changes. A row found only by its region keeps the alphabet's place too,
 * and says nothing more about how it was found — a list of Egyptian places under *red sea* explains
 * itself. Local only: `search_sites` on the server reads names (the catalogue is on every phone).
 */
export function browseCatalogue<
  T extends { id: string; name: string | null; altNames?: readonly unknown[] | null },
>(centers: readonly T[], query: string, foldedRegionOf?: (row: T) => string | null): T[] {
  const needle = foldForMatching(query);
  // **An empty query needs no branch of its own**: it folds to `''`, and every string contains
  // `''`, so the whole catalogue comes through by construction rather than by a condition. An
  // explicit `if (needle === '') return true` was written here first and measured — it could not
  // fail, which §10 declines. (`searchDives` above keeps its early return for a different
  // reason: it hands back the caller's own array, unfiltered, so a caller composing it with
  // `groupIntoTrips` gets the same reference.)
  // The query is folded once, here, not once per row: the other names are read against the same
  // `needle`, and only for a row whose own name missed. **Each row's own name is folded once too**
  // (#36), and the sort compares those folds rather than folding both names on every comparison —
  // which, over a catalogue of thousands, was a fold per comparison on every keystroke.
  const matching: { row: T; folded: string }[] = [];
  for (const center of centers) {
    if (center === null || center === undefined) continue;
    const folded = foldForMatching(typeof center.name === 'string' ? center.name : '');
    if (
      folded.includes(needle) ||
      otherNameContaining(center.altNames, needle) !== null ||
      foldedRegionContains(foldedRegionOf?.(center), needle)
    )
      matching.push({ row: center, folded });
  }

  return matching
    .sort((a, b) => {
      if (a.folded !== b.folded) return a.folded < b.folded ? -1 : 1;
      return a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0;
    })
    .map((entry) => entry.row);
}

/**
 * **Which other name a place was found by** (#31) — `'Stone Gate'` when *Kamena vrata* was found
 * by typing `stone` — so the picker and the Sites directory can say *also called Stone Gate* on a
 * row whose own name looks nothing like what was typed. Without it, that row reads as a wrong
 * answer.
 *
 * `null` in every case where there is nothing to explain: a blank query (nothing was searched),
 * a place whose own name matches (the row already shows why it is there — even if an other name
 * matches too), and a place none of whose other names does. Otherwise the **first** other name in
 * the list's own order whose fold contains the query's, shown as it is stored, trimmed.
 *
 * Both sides through `foldForMatching`, as every other match in the app is — `kamena` finds
 * *Kamená brána* for the reason it finds *Kamená* anywhere else. The server's half is
 * `public.folded_names` (supabase/migrations/20260902090500_catalogue_rpcs.sql), and it skips
 * what this skips: a list from another client's build may hold numbers or `null`s (#31's review
 * focus 1), and neither is a name. A list that is not a list at all is no other names, and a
 * place without the field (a centre) has none.
 */
export function alsoCalled(
  place: { name: string | null; altNames?: readonly unknown[] | null },
  query: string,
): string | null {
  const needle = foldForMatching(query);
  if (needle === '') return null;
  if (typeof place.name === 'string' && foldForMatching(place.name).includes(needle)) return null;
  return otherNameContaining(place.altNames, needle);
}

/** Whether a row's region name — already folded by the caller, as `needle` is — contains `needle`.
 * Not folded here: that is the whole point of the reader handing it over folded (#36's cost rule).
 * No name — no region, an unnamed one, or no reader — matches nothing. */
function foldedRegionContains(folded: string | null | undefined, needle: string): boolean {
  return typeof folded === 'string' && folded.includes(needle);
}

/** The first of a list's other names whose fold contains `needle` — already folded, so a caller
 * walking a whole catalogue folds the query once — as stored, trimmed; `null` for none. */
function otherNameContaining(list: unknown, needle: string): string | null {
  return altNamesIn(list).find((other) => foldForMatching(other).includes(needle)) ?? null;
}

/**
 * **A place's other names as text** (#31): each trimmed, blanks dropped — and nothing at all from
 * a list that is not one, or from a member that is not text, which a row from another client's
 * build may hold (#31's review focus 1). The one reader of an `alt_names` list: search, the
 * duplicate check (`twinRelation`), Save (`cleanAltNames`) and the site page (`formatAltNames`)
 * all go through it, so none of them can disagree about what counts as a name. Since #69 it is
 * `wordsOf` (domain/words.ts), the guard every stored list a diver reads goes through, under the
 * name its callers read best.
 */
export function altNamesIn(list: unknown): string[] {
  return wordsOf(list);
}

/**
 * **What Save writes for a place's other names** (#31): each trimmed, blanks dropped, any that
 * folds to the place's own name dropped (`Kamená Vrata` on *Kamena vrata* says nothing the name
 * does not), and a later repeat by fold dropped — the first spelling stays, as typed. Saved lists
 * are therefore clean, so search and the duplicate check never match a place against itself.
 * The fold is `foldForMatching`, the one every match in the app uses.
 */
export function cleanAltNames(name: string, altNames: readonly string[]): string[] {
  const seen = new Set<string>([foldForMatching(name)]);
  const kept: string[] = [];
  for (const shown of altNamesIn(altNames)) {
    const folded = foldForMatching(shown);
    if (seen.has(folded)) continue;
    seen.add(folded);
    kept.push(shown);
  }
  return kept;
}
