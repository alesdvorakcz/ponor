import { dive } from './diveFixture';
import {
  asInlineSuggestedField,
  nearMatches,
  SUGGESTED_FIELDS,
  historyOf,
  SUGGESTION_LIMIT,
  suggestFrom,
  suggestionHistory,
  twinRelation,
  type Suggestion,
} from './suggest';
import { type Dive, type DiveSite } from './types';

/** Just the text, for the many assertions that are about ORDER rather than about ids. */
const valuesOf = (suggestions: Suggestion[]): string[] => suggestions.map((s) => s.value);

// The four fields DESIGN.md §2.3 names, checked by READING each one off its own column
// rather than by comparing the exported array against a copy of itself written here. A list
// asserted against its own duplicate passes whatever it holds; this fails if `siteName` ever
// starts reading `centerName`, or if a member names a `Dive` field that does not exist.
const ONE_OF_EACH: Record<(typeof SUGGESTED_FIELDS)[number], string> = {
  siteName: 'Anemone Reef',
  centerName: 'Anemone Divers',
  buddy: 'Anna',
  guide: 'Antonín',
};

it('reads each of §2.3\'s four fields off its own column', () => {
  const d = dive({ date: '2026-08-10', ...ONE_OF_EACH });
  for (const field of SUGGESTED_FIELDS) {
    expect(valuesOf(suggestFrom([d], field, 'an'))).toEqual([ONE_OF_EACH[field]]);
  }
});

// §2.3 names site, centre, buddy and guide — and deliberately not title or notes, which are
// prose rather than names a diver reuses. Stated here because the list is the module's whole
// public contract about WHAT autocompletes.
it('covers exactly the four fields, and not the prose ones', () => {
  expect([...SUGGESTED_FIELDS]).toHaveLength(4);
  expect([...SUGGESTED_FIELDS]).not.toContain('title');
  expect([...SUGGESTED_FIELDS]).not.toContain('notes');
});

// Of the four, only the two with no id column keep a list under their own row: site and centre
// pair with a catalogue row and are chosen on a page of their own (issue #19). A prose field, or
// any other name, is not suggested at all.
it('suggests inline exactly the fields that pair with no catalogue row', () => {
  expect(SUGGESTED_FIELDS.map(asInlineSuggestedField)).toEqual([null, null, 'buddy', 'guide']);
  expect(asInlineSuggestedField('title')).toBeNull();
  expect(asInlineSuggestedField('siteId')).toBeNull();
});

// --- Ranking, tier by tier ---

// Tier (a). A value the query STARTS a word of is what the diver is typing toward; one that
// merely contains it is a weaker guess. Given a lower count on the prefix match, this fails
// for any implementation that ranks by usage first — which is what makes the tier order
// itself the thing under test rather than the ordering of one lucky pair.
it('ranks a value the query starts above one that merely contains it', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'Deep Blue' }),
    dive({ date: '2026-08-02', siteName: 'Deep Blue' }),
    dive({ date: '2026-08-03', siteName: 'Deep Blue' }),
    dive({ date: '2026-08-04', siteName: 'Blue Hole' }),
  ];
  expect(valuesOf(suggestFrom(dives, 'siteName', 'blue'))).toEqual(['Blue Hole', 'Deep Blue']);
});

// Tier (b), inside one tier of (a): both start with the query, so the only thing separating
// them is how often the diver has dived there. The commoner one is older, so a naive
// newest-first list would get this backwards.
it('ranks by how many dives carry a value, before recency', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'Blue Hole' }),
    dive({ date: '2026-08-02', siteName: 'Blue Hole' }),
    dive({ date: '2026-08-30', siteName: 'Blue Lagoon' }),
  ];
  expect(valuesOf(suggestFrom(dives, 'siteName', 'blue'))).toEqual(['Blue Hole', 'Blue Lagoon']);
});

// Tier (c). Equal on both tiers above, so the most recent dive's value comes first — the
// same "your last dive is the one you are probably still on" reasoning §2.1 gives carry-over.
it('breaks a tie by recency, most recent dive first', () => {
  const dives = [
    dive({ date: '2026-08-05', siteName: 'Silfra' }),
    dive({ date: '2026-08-25', siteName: 'Sipadan' }),
  ];
  expect(valuesOf(suggestFrom(dives, 'siteName', 's'))).toEqual(['Sipadan', 'Silfra']);
});

// The order of the ARRAY handed in must not decide the order of the result: `useDives()`
// hands its list back newest-first, `listDives` the same, and a caller composing a filtered
// view could hand back anything. Both orders of the same two dives, same answer.
it('does not depend on the order the dives arrive in', () => {
  const older = dive({ date: '2026-08-05', siteName: 'Silfra' });
  const newer = dive({ date: '2026-08-25', siteName: 'Sipadan' });
  expect(valuesOf(suggestFrom([older, newer], 'siteName', 's'))).toEqual(['Sipadan', 'Silfra']);
  expect(valuesOf(suggestFrom([newer, older], 'siteName', 's'))).toEqual(['Sipadan', 'Silfra']);
});

// --- The empty query is not "no suggestions" ---

// §2.1's "the app learns: pickers order options by your usage frequency", applied to a text
// field. A focused empty site field means the diver is CHANGING the site, which is the one
// moment they most want the list.
it('offers the most-used values for an empty query, most recent breaking the tie', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'Blue Hole' }),
    dive({ date: '2026-08-02', siteName: 'Blue Hole' }),
    dive({ date: '2026-08-03', siteName: 'Silfra' }),
    dive({ date: '2026-08-20', siteName: 'Sipadan' }),
  ];
  expect(valuesOf(suggestFrom(dives, 'siteName', ''))).toEqual(['Blue Hole', 'Sipadan', 'Silfra']);
});

// Whitespace is not a query. A field holding only spaces is an empty field, and treating it
// as a needle would match every value that happens to contain a space.
it('treats a whitespace-only query as an empty one', () => {
  const dives = [dive({ date: '2026-08-01', siteName: 'Blue Hole' })];
  expect(valuesOf(suggestFrom(dives, 'siteName', '   '))).toEqual(['Blue Hole']);
});

// --- Distinct values, and which spelling wins ---

it('folds two spellings into one suggestion, showing the most recent dive\'s', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'blue hole' }),
    dive({ date: '2026-08-20', siteName: 'Blue Hole' }),
  ];
  expect(valuesOf(suggestFrom(dives, 'siteName', 'blue'))).toEqual(['Blue Hole']);
});

// ...and both spellings still COUNT toward it. Without that, the folded value would drop
// below a rival with one dive of its own, and the site the diver visits most would sink.
it('counts every spelling of a folded value toward its usage', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'blue hole' }),
    dive({ date: '2026-08-02', siteName: 'Blue Hole' }),
    dive({ date: '2026-08-30', siteName: 'Blue Lagoon' }),
  ];
  expect(valuesOf(suggestFrom(dives, 'siteName', 'blue'))).toEqual(['Blue Hole', 'Blue Lagoon']);
});

// --- §10's diacritic fold, reaching autocomplete because it is one function (M2j) ---
//
// This is here rather than only in `search.test.ts` because it guards a DIFFERENT thing.
// `search.test.ts` proves `foldForMatching` folds accents; this proves `suggestFrom` still
// reads THAT function. Replace the two calls below with an inlined `trim().toLowerCase()` —
// the change §4.1's owner table exists to forbid, and the one that looks harmless — and every
// assertion in search.test.ts stays green while these go red.
it('offers a Czech name to a diver who typed it without the accents (§2.3, §10)', () => {
  const dives = [dive({ date: '2026-08-01', siteName: 'Železná' })];
  expect(valuesOf(suggestFrom(dives, 'siteName', 'zelezn'))).toEqual(['Železná']);
});

// **The other side of the same fold, and the reason it is a separate `it`.** The line above
// folds the stored VALUE; this one folds the QUERY, and the two are different calls in
// `suggestFrom`. Mutating only the query's — `foldForMatching(query)` back to
// `query.trim().toLowerCase()` — leaves the line above green, because a needle that was
// already unaccented never needed folding. Found by mutation, not by reading.
it('offers an unaccented name to a diver who typed the accents', () => {
  const dives = [dive({ date: '2026-08-01', siteName: 'Zelezna' })];
  expect(valuesOf(suggestFrom(dives, 'siteName', 'Železn'))).toEqual(['Zelezna']);
});

// --- What "the value the field already holds" means: the RAW spelling (§2.3, M2k) ---
//
// **A query that FOLDS to the whole stored value is still a query.** M2j suppressed this as
// "the value the field already holds", which the folded comparison made it look like; §2.3
// answers that a suggestion is offered when picking it would DO something, and picking this
// one does two things — it writes the catalogue's own spelling, and it sets the paired
// `site_id` (§6) that typing cleared on the first keystroke. The id is asserted rather than
// the text alone precisely because it is the half that has no row on screen.
//
// **The query is capitalised, and that is the whole point of the fixture.** `Zelezna` against
// `Železná` differs from the stored spelling by ACCENTS ALONE — the case matches — so this
// test fails on its own for a suppression that folds accents (and only that one), leaving the
// casing test below green. The pair is what makes the two independent rather than one test
// written twice; M2j's report is explicit that a fix covering one is half a change.
it('offers a name the diver typed without its accents, id and all (§2.3, §6)', () => {
  const dives = [dive({ date: '2026-08-01', siteName: 'Železná', siteId: 'site-zelezna' })];
  expect(suggestFrom(dives, 'siteName', 'Zelezna')).toEqual([{ value: 'Železná', id: 'site-zelezna' }]);
  // ...and in §2.3's own spelling of it, all lower case.
  expect(suggestFrom(dives, 'siteName', 'zelezna')).toEqual([{ value: 'Železná', id: 'site-zelezna' }]);
});

// **The casing half of the same one rule**, which has been suppressed since long before the
// fold existed and is the half M2j's report says a diacritics-only fix would leave behind.
// `blue hole` against `Blue Hole` differs by CASE ALONE, so a suppression that trims and
// lowercases — the shape this comparison had for its whole life — fails here while the accent
// test above stays green. Checked by mutation in both directions, not by reading.
it('offers a spelling that differs from the typed one only by case', () => {
  const dives = [dive({ date: '2026-08-01', siteName: 'Blue Hole', siteId: 'site-blue' })];
  expect(suggestFrom(dives, 'siteName', 'blue hole')).toEqual([{ value: 'Blue Hole', id: 'site-blue' }]);
});

// The other direction of the same rule, and the one that has a visible consequence: two
// spellings of one site are now ONE offer, so a diver who has typed it both ways is not
// asked to choose between two rows that read the same to them. The most recent spelling
// wins, exactly as it does for case.
it('treats an accented and an unaccented spelling as one value, newest spelling winning', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'Zelezna' }),
    dive({ date: '2026-08-20', siteName: 'Železná' }),
  ];
  expect(suggestFrom(dives, 'siteName', 'zel')).toEqual([{ value: 'Železná', id: null }]);
});

// The mirror direction, which is the same rule and not a second one: a diver who typed the
// accents is still offered their own past unaccented spelling, because picking it is still
// what sets the pair. Stated separately because the two sides are two different calls —
// `foldForMatching` runs over the stored value and over the query — and a suppression written
// against one of them would leave the other alone.
it('offers an unaccented past spelling to a diver who typed the whole name accented', () => {
  const dives = [dive({ date: '2026-08-01', siteName: 'Zelezna', siteId: 'site-zelezna' })];
  expect(suggestFrom(dives, 'siteName', 'Železná')).toEqual([{ value: 'Zelezna', id: 'site-zelezna' }]);
});

// --- The id/name pair (§6, and §10's own note on this task) ---

it('pairs a site suggestion with the id from the dive whose spelling won', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'blue hole', siteId: 'site-old' }),
    dive({ date: '2026-08-20', siteName: 'Blue Hole', siteId: 'site-new' }),
  ];
  expect(suggestFrom(dives, 'siteName', 'blue')).toEqual([{ value: 'Blue Hole', id: 'site-new' }]);
});

// The sharp end of "the pair is a snapshot of ONE dive's site". An implementation that took
// the name from the winning dive and then went looking for the first non-null id would pass
// every test above and fail this one — and it is exactly the mismatch that becomes wrong the
// day M2 starts filling ids in: one site's id stored under another site's name.
it('yields a null id when the winning dive has none, never an older dive\'s', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'Silfra', siteId: 'site-silfra' }),
    dive({ date: '2026-08-20', siteName: 'Silfra', siteId: null }),
  ];
  expect(suggestFrom(dives, 'siteName', 'sil')).toEqual([{ value: 'Silfra', id: null }]);
});

it('pairs a centre suggestion with its own id, not the site\'s', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'Blue Hole', siteId: 'site-blue', centerName: 'Aqua', centerId: 'centre-aqua' }),
  ];
  expect(suggestFrom(dives, 'centerName', 'aq')).toEqual([{ value: 'Aqua', id: 'centre-aqua' }]);
});

// §2.3: "Buddies and guides autocomplete from your own past entries only — they stay private
// text, not user accounts." There is no id to pair, so the field must never borrow one.
it('gives a buddy or guide a null id, whatever ids the dive carries', () => {
  const dives = [dive({ date: '2026-08-01', buddy: 'Petr', guide: 'Jana', siteId: 'site-blue', centerId: 'centre-aqua' })];
  expect(suggestFrom(dives, 'buddy', 'p')).toEqual([{ value: 'Petr', id: null }]);
  expect(suggestFrom(dives, 'guide', 'j')).toEqual([{ value: 'Jana', id: null }]);
});

// --- What is never a suggestion ---

// `String(null)` is `"null"` — the exact trap `domain/search.ts` documents, one module over:
// a coerced null would offer the word "null" as a site, and match a diver typing "ull".
it('skips a null value rather than coercing it to the word null', () => {
  const dives = [dive({ date: '2026-08-01', siteName: null })];
  expect(suggestFrom(dives, 'siteName', 'ull')).toEqual([]);
  expect(suggestFrom(dives, 'siteName', '')).toEqual([]);
});

it('skips a value that is nothing but whitespace', () => {
  const dives = [dive({ date: '2026-08-01', siteName: '   ' })];
  expect(suggestFrom(dives, 'siteName', '')).toEqual([]);
});

// §0.6-adjacent, and the reason this rule exists at all: a carried "Blue Hole" offering
// "Blue Hole" back is a row of nothing under a field that already says it. What survives M2k
// is exactly this — the EXACT text, and nothing that merely folds to it.
it('never offers back the exact text the field already holds', () => {
  // Dated so the recency tier below is not the thing under test: "Blue Hole" is the more
  // recent dive, so the later assertions' order is settled before the exclusion is.
  const dives = [
    dive({ date: '2026-08-02', siteName: 'Blue Hole' }),
    dive({ date: '2026-08-01', siteName: 'Blue Hole Deep' }),
  ];
  // This first assertion is also what holds the two sides of the comparison to the same
  // reading: compare the stored spelling against the FOLDED needle — one side folded and the
  // other not, the mistake M2j found twice elsewhere — and `Blue Hole` differs from
  // `blue hole`, so the held value is offered straight back.
  //
  // A trailing space is not a different spelling, and trimming is the one thing the raw
  // comparison still does: the stored side is trimmed, so this side is too.
  expect(valuesOf(suggestFrom(dives, 'siteName', '  Blue Hole  '))).toEqual(['Blue Hole Deep']);
  // ...and a genuine prefix of it is still a query, not a held value.
  expect(valuesOf(suggestFrom(dives, 'siteName', 'Blue'))).toEqual(['Blue Hole', 'Blue Hole Deep']);
  // Where the old rule reached and this one does not: a differently-cased spelling of the
  // held value is offered now, because picking it rewrites the field to the stored spelling
  // and sets the paired id.
  expect(valuesOf(suggestFrom(dives, 'siteName', 'BLUE HOLE'))).toEqual(['Blue Hole', 'Blue Hole Deep']);
});

// --- The limit ---

const manySites = (): Dive[] =>
  ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf'].map((siteName, index) =>
    dive({ date: `2026-08-0${index + 1}`, siteName }),
  );

it('stops at the limit, defaulting to the named constant', () => {
  expect(suggestFrom(manySites(), 'siteName', '')).toHaveLength(SUGGESTION_LIMIT);
  expect(SUGGESTION_LIMIT).toBe(5);
});

it('takes a caller\'s own limit, keeping the top of the ranking', () => {
  const dives = [
    dive({ date: '2026-08-01', siteName: 'Silfra' }),
    dive({ date: '2026-08-02', siteName: 'Silfra' }),
    dive({ date: '2026-08-30', siteName: 'Sipadan' }),
  ];
  expect(valuesOf(suggestFrom(dives, 'siteName', 's', 1))).toEqual(['Silfra']);
});

// --- Called during render, over whatever the database handed back ---

// The same array `assignDiveNumbers` is handed, and that function tolerates a null entry
// (a bad join, a partially-hydrated row) rather than dereferencing it. This reads the same
// array in the same render, so a row it cannot read must cost the diver a suggestion, never
// the whole form.
it('survives a hole in the list rather than throwing during a render', () => {
  const dives = [null, dive({ date: '2026-08-01', siteName: 'Silfra' })] as unknown as Dive[];
  expect(valuesOf(suggestFrom(dives, 'siteName', 's'))).toEqual(['Silfra']);
});

// --- What an empty id means is not this module's question (§4.1) ---
//
// `carryOverFrom` copies `siteId` straight across, so a dive storing `''` carries `''` into
// the form. A suggestion for that same dive normalising it to `null` would be a second answer
// to one question, sitting one row beneath the first. The owner that does decide is
// `diveFormSchema.ts`'s `optionalText`, at the write boundary, where "empty means absent"
// covers the id, the name and every other text column together.
it('hands back the id the dive stores, verbatim, empty string and all', () => {
  const dives = [dive({ date: '2026-08-01', siteName: 'Silfra', siteId: '' })];
  expect(suggestFrom(dives, 'siteName', 'sil')).toEqual([{ value: 'Silfra', id: '' }]);
});

// The one thing that IS rejected, and it is a type guard rather than a rule about emptiness:
// `Suggestion.id` is typed `string | null`, this runs during render over whatever the
// database handed back, and a column holding a number would make that type a lie.
it('refuses an id that is not a string at all', () => {
  const dives = [dive({ date: '2026-08-01', siteName: 'Silfra', siteId: 42 as unknown as string })];
  expect(suggestFrom(dives, 'siteName', 'sil')).toEqual([{ value: 'Silfra', id: null }]);
});

// =========================================================================================
// `nearMatches` — §2.3's fuzzy check, as the list the diver is asked about (M2p)
// =========================================================================================

/**
 * A catalogue row, with only the two columns this function reads spelled out.
 *
 * A local fixture rather than a shared one: `MapScreen.test.tsx` has its own for the same
 * table and they answer different questions (that one needs pins, this one needs names and
 * ids). §4.1 asks `src/testing/` to hold shared *guards*, not shared object literals — a
 * fixture that is wrong here is wrong in one test file and visible in it.
 */
let siteSeq = 0;
const site = (name: string | null, over: Partial<DiveSite> = {}): DiveSite =>
  ({
    id: `site-${String(siteSeq++).padStart(4, '0')}`,
    name,
    country: null,
    latitude: null,
    longitude: null,
    salinity: null,
    waterBody: null,
    entry: [],
    maxDepthM: null,
    siteTypes: [],
    suitableFor: null,
    altNames: [],
    description: null,
    wreckName: null,
    wreckSunkYear: null,
    createdBy: null,
    status: 'active',
    mergedInto: null,
    createdAt: '2026-08-16T00:00:00.000Z',
    updatedAt: '2026-08-16T00:00:00.000Z',
    deletedAt: null,
    dirty: false,
    ...over,
  }) as DiveSite;

const found = (value: string, id: string): Suggestion => ({ value, id });

// The device's whole half of the check, and the one that works at sea. §5's offline-dedupe
// paragraph exists because a site created on a boat is ordinary; this is what such a diver
// gets, with no network anywhere in it.
it('finds the catalogue row a typed name already names, with nothing from any server', () => {
  const catalogue = [site('Kotelna', { id: 'site-kotelna' }), site('Silfra')];
  expect(nearMatches('Kotelna', [], catalogue, [])).toEqual([found('Kotelna', 'site-kotelna')]);
});

// The fold is `foldForMatching`'s, so every rule M2j settled applies here without being
// restated: case, accents, and the two together. `zelezna` finding `Železná` is §10's own
// sentence, and this is the duplicate §5 asks the check to catch.
it('folds both sides, so case and accents are the same site', () => {
  const catalogue = [site('Divoká Šárka', { id: 'site-sarka' })];
  expect(nearMatches('divoka sarka', [], catalogue, [])).toEqual([found('Divoká Šárka', 'site-sarka')]);
  expect(nearMatches('  KOTELNA  ', [], [site('Kotelna', { id: 'k' })], [])).toEqual([found('Kotelna', 'k')]);
});

// **The line the device deliberately does not cross.** Equality, not substring: `Kotelna II`
// is a different site with a longer name, and a substring check would be most confident
// exactly where it was wrong. `Sharks Point` against `Shark Point` is the other side of the
// same decision — that is trigram work, it belongs to `similar_sites`, and a JavaScript
// approximation of `pg_trgm` would be the second implementation §4.1 exists to prevent.
it('will not call a longer name or a misspelling a match on its own', () => {
  const catalogue = [site('Kotelna II', { id: 'k2' }), site('Shark Point', { id: 'sp' })];
  expect(nearMatches('Kotelna', [], catalogue, [])).toEqual([]);
  expect(nearMatches('Sharks Point', [], catalogue, [])).toEqual([]);
});

// #31: a new site's name is checked against the names a row also goes by, and the other names
// typed beside it against a row's own name — otherwise *Stone Gate*, typed with *Kamena vrata*
// beside it, slips past an existing *Kamena vrata*. Still exact and folded: the device's only kind
// of match, in both directions, and no third — other name against other name is not compared.
it('finds a site on the device by its other name, and by the other name typed', () => {
  const stoneGate = site('Stone Gate', { id: 'stone', altNames: ['Kamena Vrata'] });
  const kamenaVrata = site('Kamena vrata', { id: 'kamena' });
  expect(nearMatches('kamená vrata', [], [stoneGate, site('Silfra')], [])).toEqual([found('Stone Gate', 'stone')]);
  expect(nearMatches('Stone Gate', ['Kamena vrata'], [kamenaVrata, site('Silfra')], [])).toEqual([
    found('Kamena vrata', 'kamena'),
  ]);
  expect(nearMatches('Vrata', ['Kamena Vrata'], [stoneGate], [])).toEqual([]);
});

// ...and the server is what supplies exactly those, so the pair of tests is one decision.
it('takes the fuzzy ones from the server, which is where fuzzy lives', () => {
  expect(nearMatches('Sharks Point', [], [], [found('Shark Point', 'sp')])).toEqual([found('Shark Point', 'sp')]);
});

// The device first: a row it holds is a row it can prove exists, and an exact name match is a
// stronger claim than a trigram score. Asserted on the ORDER, because the order is the claim.
it('puts the device’s own answer above the server’s', () => {
  const catalogue = [site('Kotelna', { id: 'k' })];
  expect(nearMatches('Kotelna', [], catalogue, [found('Kotelna II', 'k2')])).toEqual([
    found('Kotelna', 'k'),
    found('Kotelna II', 'k2'),
  ]);
});

// The server's own order is kept rather than re-sorted: `similar_sites` ranks by score and a
// second ranking here would be a second answer to which near-match is nearest.
it('keeps the server’s ranking as it arrived', () => {
  const fromServer = [found('Shark Point', 'a'), found('Shark Bay', 'b'), found('Sharp Point', 'c')];
  expect(nearMatches('Sharks Point', [], [], fromServer)).toEqual(fromServer);
});

// **The common case for a diver who is online**, and the one that would put the same site on
// screen twice: the device's copy of the catalogue came down from the very server being asked,
// so both sources answer with the same row. One question per site.
it('asks about one site once, however many sources found it', () => {
  const catalogue = [site('Kotelna', { id: 'site-kotelna' })];
  const fromServer = [found('Kotelna', 'site-kotelna'), found('Kotelna II', 'site-kotelna-2')];
  expect(nearMatches('Kotelna', [], catalogue, fromServer)).toEqual([
    found('Kotelna', 'site-kotelna'),
    found('Kotelna II', 'site-kotelna-2'),
  ]);
});

// Two catalogue rows spelled alike ARE two duplicates — exactly what this feature exists to
// stop being made — so they are two questions, told apart by the id the tap will pair.
it('asks about two rows spelled alike separately, because they are two rows', () => {
  const catalogue = [site('Kotelna', { id: 'one' }), site('kotelna', { id: 'two' })];
  expect(nearMatches('Kotelna', [], catalogue, [])).toEqual([found('Kotelna', 'one'), found('kotelna', 'two')]);
});

// The whole point of the one tap is §6's pair, so a candidate that cannot supply an id has
// nothing to offer — picking it would leave the dive holding a name and no site.
it('drops a candidate with no usable id, from either source', () => {
  const catalogue = [site('Kotelna', { id: '' as unknown as string })];
  expect(nearMatches('Kotelna', [], catalogue, [])).toEqual([]);
  expect(nearMatches('Kotelna', [], [], [{ value: 'Kotelna', id: null }])).toEqual([]);
});

// An empty name names no site, and a fold of it would equal every empty stored name.
it('answers nothing for an empty or whitespace-only name', () => {
  const catalogue = [site('Kotelna', { id: 'k' }), site('   ', { id: 'blank' })];
  expect(nearMatches('', [], catalogue, [found('Kotelna', 'k')])).toEqual([]);
  expect(nearMatches('   ', [], catalogue, [found('Kotelna', 'k')])).toEqual([]);
});

// A catalogue row with no name is not a site anybody can be asked about, and `String(null)` is
// `"null"` — the trap `domain/search.ts` documents for these same columns.
it('skips a catalogue row with no name at all', () => {
  expect(nearMatches('null', [], [site(null), site('  ')], [])).toEqual([]);
});

// These rows come out of the database during a gesture, so a hole or a column holding
// something that is not text costs one candidate rather than the whole check — the rule
// `suggestFrom` follows too.
it('survives a hole in the catalogue and a name that is not text', () => {
  const catalogue = [
    null,
    site(42 as unknown as string),
    site('Kotelna', { id: 'k' }),
  ] as unknown as DiveSite[];
  expect(nearMatches('Kotelna', [], catalogue, [])).toEqual([found('Kotelna', 'k')]);
});

// The rows sit in the slot the suggestion list owns (§0.6), so how many fit under a focused
// row is one layout judgement rather than two — `SUGGESTION_LIMIT`, not a number of its own.
it('caps the question at the same number of rows a suggestion list gets', () => {
  const fromServer = Array.from({ length: SUGGESTION_LIMIT + 3 }, (_, i) => found(`Shark ${i}`, `id-${i}`));
  expect(nearMatches('Sharks', [], [], fromServer)).toHaveLength(SUGGESTION_LIMIT);
  expect(nearMatches('Sharks', [], [], fromServer, 2)).toEqual(fromServer.slice(0, 2));
});

// =========================================================================================
// `twinRelation` — how a match relates to the site being made, so each gets its own sentence
// =========================================================================================

describe('twinRelation', () => {
  // §2.3: the device's exact match is not a question — the name typed IS that site's name.
  it('is one name when the two names fold alike', () => {
    expect(twinRelation({ name: 'kotelna', altNames: [] }, site('Kotelna'))).toEqual({ kind: 'sameName' });
  });

  // #31's third sentence, both ways round: *"Kamena vrata" is another name for Stone Gate.*
  it('names the other name the typed name is, and the site whose it is', () => {
    expect(
      twinRelation({ name: 'Kamena vrata', altNames: [] }, site('Stone Gate', { altNames: ['Kamena Vrata'] })),
    ).toEqual({ kind: 'otherName', alias: 'Kamena Vrata', name: 'Stone Gate' });
  });

  it('names the site an other name typed beside the name already is', () => {
    expect(twinRelation({ name: 'Stone Gate', altNames: ['Kamena vrata'] }, site('Kamena vrata'))).toEqual({
      kind: 'otherName',
      alias: 'Kamena vrata',
      name: 'Stone Gate',
    });
  });

  // Anything else the server found is its guess, and a guess is *Did you mean …?* — a misspelling,
  // and an other name both happen to share, which the issue does not compare.
  it('is only similar otherwise', () => {
    expect(twinRelation({ name: 'Shark Point', altNames: [] }, site('Sharks Point'))).toEqual({ kind: 'similar' });
    expect(twinRelation({ name: 'A', altNames: ['X'] }, site('B', { altNames: ['X'] }))).toEqual({ kind: 'similar' });
  });

  // The names come in that order: the site's other names before the ones typed.
  it('asks whether the name is the site’s other name before whether an other name is the site’s', () => {
    expect(twinRelation({ name: 'Kotelna', altNames: ['Lom'] }, site('Lom', { altNames: ['Kotelna'] }))).toEqual({
      kind: 'otherName',
      alias: 'Kotelna',
      name: 'Lom',
    });
  });

  // A row from another client's build may hold a list with a number or a `null` in it, or no list
  // at all (#31's review focus 1): neither is a name, and what is quoted is trimmed, as shown.
  it('quotes names trimmed, and reads past an other name that is not text', () => {
    const odd = site('  Stone Gate ', { altNames: [3, null, '  Kamena Vrata  '] as unknown as string[] });
    expect(twinRelation({ name: ' Kamena vrata ', altNames: [] }, odd)).toEqual({
      kind: 'otherName',
      alias: 'Kamena Vrata',
      name: 'Stone Gate',
    });
    const none = site('Stone Gate', { altNames: null as unknown as string[] });
    expect(twinRelation({ name: 'Kamena vrata', altNames: [] }, none)).toEqual({ kind: 'similar' });
  });

  // A blank names nothing, so two blanks are not one name — nor a blank other name a nameless row's.
  it('relates a blank to nothing', () => {
    expect(twinRelation({ name: '  ', altNames: [] }, site('  '))).toEqual({ kind: 'similar' });
    expect(twinRelation({ name: 'Kotelna', altNames: [''] }, site(null))).toEqual({ kind: 'similar' });
  });
});

// ---------------------------------------------------------------------------------------
// What the diver has done with a suggestion (2026-11-14, the design canvas's suggestion row)
// ---------------------------------------------------------------------------------------

/** Today, for the history below: a calendar date, as `todayCalendarDate()` hands it over. */
const TODAY = '2026-12-01';

// The canvas draws each suggestion with its history under it — "4 dives · last 18 kvě 2026" —
// and a site's deepest trailing. Every figure is the logbook's own population rule
// (`logbookStats`), over the dives that have happened (`hasHappened`, #40's review).
it('counts the dives under a name, and finds the last and the deepest of them', () => {
  const dives = [
    dive({ date: '2026-05-12', siteName: 'Vrak Teti', maxDepthM: 28.4 }),
    dive({ date: '2026-05-18', siteName: 'Vrak Teti', maxDepthM: 34.6 }),
    dive({ date: '2026-05-14', siteName: 'vrak teti ', maxDepthM: 22 }),
    dive({ date: '2026-06-01', siteName: 'Vrak Teti', maxDepthM: 40 }),
    dive({ date: '2026-05-20', siteName: 'Stiniva', maxDepthM: 41 }),
  ];
  expect(suggestionHistory(dives, 'siteName', 'Vrak Teti', TODAY)).toEqual({
    dives: 4,
    lastDate: '2026-06-01',
    deepestM: 40,
    sites: 1,
  });
});

// A centre's row says how many places the diver has dived with it — the canvas's
// "12 dives · 5 sites · last …" — counted the way the Stats tab counts sites visited.
it('counts the places a centre was dived at', () => {
  const dives = [
    dive({ date: '2026-05-12', centerName: 'Nautica Vis', siteName: 'Vrak Teti' }),
    dive({ date: '2026-05-13', centerName: 'Nautica Vis', siteName: 'Stiniva' }),
    dive({ date: '2026-05-14', centerName: 'Nautica Vis', siteName: 'Stiniva' }),
  ];
  expect(suggestionHistory(dives, 'centerName', 'Nautica Vis', TODAY).sites).toBe(2);
});

// The recipe on its own, as the picker hands it a row's paired dives: no name to match, the same
// count — so `suggestionHistory` and *Dived here* cannot say two things about one set of dives.
it('counts a set of dives the logbook’s way, whoever chose them', () => {
  const dives = [
    dive({ date: '2026-05-12', siteName: 'Vrak Teti', maxDepthM: 28.4 }),
    dive({ date: '2026-05-18', siteName: 'Stiniva', maxDepthM: 34.6 }),
    dive({ date: '2026-06-01', siteName: 'Vrak Teti', maxDepthM: 40 }),
  ];
  expect(historyOf(dives, TODAY)).toEqual({ dives: 3, lastDate: '2026-06-01', deepestM: 40, sites: 2 });
  expect(historyOf([], TODAY)).toEqual({ dives: 0, lastDate: null, deepestM: null, sites: 0 });
});

// The PR review of #40: "2 dives · last <tomorrow>" said the diver had been somewhere they have
// not been yet. A dive written ahead becomes history once its day comes, as Stats' sites visited
// and currency already count it (`hasHappened`); today itself has happened.
it('leaves out a dive dated after today, and counts one dated today', () => {
  const dives = [
    dive({ date: '2026-11-20', siteName: 'Vrak Teti', maxDepthM: 28 }),
    dive({ date: TODAY, siteName: 'Vrak Teti', maxDepthM: 30 }),
    dive({ date: '2026-12-02', siteName: 'Vrak Teti', maxDepthM: 45 }),
    dive({ date: '2027-01-15', siteName: 'Stiniva', maxDepthM: 50 }),
  ];
  expect(suggestionHistory(dives, 'siteName', 'Vrak Teti', TODAY)).toEqual({
    dives: 2,
    lastDate: TODAY,
    deepestM: 30,
    sites: 1,
  });
  expect(historyOf(dives, '2026-11-30')).toEqual({ dives: 1, lastDate: '2026-11-20', deepestM: 28, sites: 1 });
  expect(suggestionHistory(dives, 'siteName', 'Stiniva', TODAY)).toEqual({
    dives: 0,
    lastDate: null,
    deepestM: null,
    sites: 0,
  });
});

// A name nothing carries has no history, and its row must not invent one.
it('says nothing was done under a name no dive carries', () => {
  const dives = [dive({ date: '2026-06-01', buddy: 'Marta' })];
  expect(suggestionHistory(dives, 'buddy', 'Petr', TODAY)).toEqual({ dives: 0, lastDate: null, deepestM: null, sites: 0 });
});
