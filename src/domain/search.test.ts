import { dive } from './diveFixture';
import { alsoCalled, altNamesIn, browseCatalogue, cleanAltNames, foldForMatching, searchDives } from './search';

describe('searchDives', () => {
  // Review task 7, cannot-fail #1: `toHaveLength(2)` can't tell "returned `dives` itself,
  // unfiltered" apart from "filtered with an empty needle" when every fixture dive has a
  // non-null searchable field — mutating `if (trimmed === '')` to `if (query === '')` (so a
  // whitespace query is no longer treated as inactive) survived, because `''.includes('')`
  // is still true for every dive here. `toBe(all)` pins the actual documented contract —
  // "an empty or whitespace-only query returns dives itself, unfiltered" (this file's own
  // docblock) — which is a claim about identity, not just count, and which the mutation
  // above genuinely breaks: a whitespace query would then run the real filter and return a
  // freshly-allocated array instead of the original reference.
  it('returns everything for an empty or whitespace query', () => {
    const all = [dive({ siteName: 'Blue Hole' }), dive({ siteName: 'Shark Reef' })];
    expect(searchDives(all, '')).toBe(all);
    expect(searchDives(all, '   ')).toBe(all);
  });

  it('matches a site name case-insensitively', () => {
    const all = [dive({ siteName: 'Blue Hole' }), dive({ siteName: 'Shark Reef' })];
    expect(searchDives(all, 'blue')).toHaveLength(1);
  });

  it('matches buddy, centre, title and notes as well as site', () => {
    expect(searchDives([dive({ buddy: 'Petra' })], 'petra')).toHaveLength(1);
    expect(searchDives([dive({ centerName: 'Dive Centre' })], 'centre')).toHaveLength(1);
    expect(searchDives([dive({ title: 'Night dive' })], 'night')).toHaveLength(1);
    expect(searchDives([dive({ notes: 'saw a turtle' })], 'turtle')).toHaveLength(1);
  });

  it('matches Czech diacritics case-insensitively', () => {
    expect(searchDives([dive({ siteName: 'Šenkýřův lom' })], 'šenkýřův')).toHaveLength(1);
    expect(searchDives([dive({ siteName: 'Šenkýřův lom' })], 'ŠENKÝŘŮV')).toHaveLength(1);
  });

  // §10's rule, at the level a diver meets it: the accents are typed on neither side, or on
  // one side, or on the other, and all four spellings find the dive. **Both directions are
  // asserted deliberately** — a fold applied to the needle alone passes the first line and
  // fails the third, and that is the half that would ship, because the query is the string a
  // developer is thinking about while they write it.
  it('finds a Czech name typed without its accents, in either direction (§10)', () => {
    const zelezna = [dive({ siteName: 'Železná' })];
    expect(searchDives(zelezna, 'zelezna')).toHaveLength(1);
    expect(searchDives(zelezna, 'Železná')).toHaveLength(1);
    expect(searchDives([dive({ siteName: 'Zelezna' })], 'Železná')).toHaveLength(1);
    // Two accents rather than one, which is the case §5's server half measured as falling
    // through the trigram floor: `Sarka`/`Šárka` scored 0.333 against a cut-off of 0.3.
    expect(searchDives([dive({ siteName: 'Divoká Šárka' })], 'divoka sarka')).toHaveLength(1);
  });

  it('folds the accents off notes and buddies too, not only site names', () => {
    // The fold belongs to `foldForMatching`, so it reaches every one of SEARCHABLE_FIELDS at
    // once. Asserted on a second field so that "the fold is in the shared function" is what is
    // under test rather than "siteName happens to fold".
    expect(searchDives([dive({ buddy: 'Tomáš Růžička' })], 'ruzicka')).toHaveLength(1);
  });

  it('matches a dive whose fields are all null without throwing', () => {
    expect(searchDives([dive({})], 'anything')).toHaveLength(0);
  });

  it('preserves the input order', () => {
    const all = [dive({ date: '2026-08-18', siteName: 'Reef' }), dive({ date: '2026-08-16', siteName: 'Reef' })];
    expect(searchDives(all, 'reef').map((d) => d.date)).toEqual(['2026-08-18', '2026-08-16']);
  });

  it('folds case without depending on the device locale', () => {
    // toLocaleLowerCase() reads the host device's OS locale, which is
    // independent of the app's content languages — that makes matching
    // non-deterministic across devices for identical, synced data. Asserting
    // the locale-sensitive method is never called pins the implementation to
    // toLowerCase() without needing a locale-specific (e.g. Turkish) fixture.
    const spy = jest.spyOn(String.prototype, 'toLocaleLowerCase');
    try {
      expect(searchDives([dive({ siteName: 'Blue Hole' })], 'BLUE')).toHaveLength(1);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('foldForMatching — §10\'s diacritic fold, and exactly where it stops', () => {
  it('drops the accents Czech is written with', () => {
    expect(foldForMatching('Železná')).toBe('zelezna');
    expect(foldForMatching('Divoká Šárka')).toBe('divoka sarka');
    expect(foldForMatching('Šenkýřův lom')).toBe('senkyruv lom');
  });

  it('reads a decomposed spelling as the same text as a precomposed one', () => {
    // The same name, two byte sequences: an iOS keyboard gives the precomposed form and a
    // paste out of macOS gives the decomposed one. Without the `normalize('NFD')` call the
    // second folds to `zelezna` and the FIRST folds to `železná` — the marks are not there to
    // be stripped — so this is the assertion that line exists for.
    const decomposed = 'Železná'.normalize('NFD');
    expect(decomposed).not.toBe('Železná');
    expect(foldForMatching(decomposed)).toBe(foldForMatching('Železná'));
    expect(foldForMatching(decomposed)).toBe('zelezna');
  });

  it('leaves marks that are not accents on a Latin letter alone', () => {
    // Why the character class is U+0300–U+036F (Combining Diacritical Marks) and not the
    // wider `\p{Mn}`, which also covers the Devanagari virama below and Arabic harakat, where
    // the mark
    // is part of what the letter says rather than an accent on it — and Postgres' `unaccent`
    // leaves those alone. Widening the class would therefore MANUFACTURE a disagreement
    // between the two halves of this feature. `\p{Mn}` fails this line.
    expect(foldForMatching('हिन्दी')).toBe('हिन्दी');
  });

  /**
   * **Where this fold and Postgres' `unaccent` part company.**
   *
   * They are not the same function and cannot be made so: NFD strips *combining marks*, and
   * `unaccent` applies a *rule table* that also rewrites letters which have no decomposition
   * at all. Every row here is a query where one side of DESIGN.md §2.3 would find a row the
   * other would not — the §4.1 defect arriving in a form no single-language test can see —
   * so each is pinned by name, and "fixing" one means editing this list on purpose.
   *
   * **`server` is documentation, not an assertion.** No Postgres runs in this repository and
   * none can (supabase/README.md, "Keys"), so what `unaccent` really returns for these four
   * is the owner's to confirm; the M2j report carries the one `select` that prints it. What
   * IS asserted is the client column, and that it is not the server's — which is the fact a
   * future reader needs, since the tempting repair is to hand-copy `unaccent.rules` into
   * JavaScript and thereby keep a second copy of a dictionary Postgres itself calls mutable.
   */
  const DIVERGENCES: readonly { input: string; client: string; server: string; why: string }[] = [
    {
      input: 'Køge',
      client: 'køge',
      server: 'koge',
      why: 'A stroke through the letter, not a mark above it: U+00F8 has no decomposition.',
    },
    {
      input: 'Straße',
      client: 'straße',
      server: 'strasse',
      why: 'unaccent expands one letter into two; a normalisation form never changes length that way.',
    },
    {
      input: 'Ærø',
      client: 'ærø',
      server: 'aero',
      why: 'A ligature and a stroke, and neither of them is a combining mark.',
    },
    {
      input: 'Łódź',
      client: 'łodz',
      server: 'lodz',
      why: 'The two accents fold on both sides; the barred l folds only on the server.',
    },
  ];

  it.each(DIVERGENCES)('folds $input to $client and not to $server, on purpose', ({ input, client, server }) => {
    expect(foldForMatching(input)).toBe(client);
    expect(foldForMatching(input)).not.toBe(server);
  });

  it('states a reason for every divergence it records', () => {
    // The list is the deliverable, so an entry added without its reason is an entry the next
    // reader cannot act on — the same shape as the RPC parity test's REFUSED map.
    expect(DIVERGENCES.length).toBeGreaterThan(3);
    expect(DIVERGENCES.filter((row) => row.why.trim().length < 20)).toEqual([]);
    expect(DIVERGENCES.filter((row) => row.client === row.server)).toEqual([]);
  });
});

/**
 * `browseCatalogue` — §3's catalogue directories, as a list: the centres one (M3c) and the sites
 * one (M3f), which are one function because `dive_sites` and `dive_centers` are one table shape.
 *
 * `searchDives`' sibling above, differing on two axes and stating both: it reads community rows
 * by their names alone, and it ORDERS them, because a directory has no order of its own
 * to preserve and leaving it to whatever SQLite returned would make the same list read
 * differently on two devices.
 *
 * The rows below are built as `{ id, name }` — plus a site's `altNames` where a test is about them
 * (#31) — and nothing else, which is the whole of what this function may read: a fixture carrying
 * a `website` or a `max_depth_m` would let a rule about one table's columns pass here unnoticed.
 */
describe('browseCatalogue', () => {
  const centre = (id: string, name: string | null) => ({ id, name });

  it('opens on the whole catalogue when nothing has been typed', () => {
    const rows = [centre('a', 'Ponorka'), centre('b', 'Kotelna')];
    expect(browseCatalogue(rows, '').map((c) => c.name)).toEqual(['Kotelna', 'Ponorka']);
    expect(browseCatalogue(rows, '   ').map((c) => c.name)).toEqual(['Kotelna', 'Ponorka']);
  });

  // Both sides through `foldForMatching`, which is why `zelezna` finds `Železná` here for the
  // same reason it does in the logbook and on the server (§2.3, M2j).
  it('matches on a folded substring', () => {
    const rows = [centre('a', 'Železná'), centre('b', 'Ponorka')];
    expect(browseCatalogue(rows, 'zelez').map((c) => c.name)).toEqual(['Železná']);
    expect(browseCatalogue(rows, 'NOR').map((c) => c.name)).toEqual(['Ponorka']);
    expect(browseCatalogue(rows, '  ponorka  ').map((c) => c.name)).toEqual(['Ponorka']);
  });

  /**
   * **Alphabetical by the FOLDED name**, so `Železná` sits next to `Zelena` rather than after
   * every other Z — which is where a Czech diver looks for it — and without `localeCompare`,
   * whose answer depends on the device's ICU build (`foldForMatching`'s own note).
   */
  it('orders by the folded name, so an accent does not send a row to the end', () => {
    const rows = [centre('a', 'Zubatá'), centre('b', 'Železná'), centre('c', 'Aqua')];
    // A comparison on the RAW names puts `Ž` after every `Z` — `'Zubatá' < 'Železná'` — so this
    // order is the fold's doing and nothing else's.
    expect('Zubatá' < 'Železná').toBe(true);
    expect(browseCatalogue(rows, '').map((c) => c.name)).toEqual(['Aqua', 'Železná', 'Zubatá']);
  });

  // Two rows spelled the same way must not swap places between renders, so the id breaks the tie.
  it('breaks a tie on the id rather than leaving it to the caller’s order', () => {
    const rows = [centre('b', 'Ponorka'), centre('a', 'ponorka')];
    expect(browseCatalogue(rows, '').map((c) => c.id)).toEqual(['a', 'b']);
  });

  // `dive_centers.name` is nullable in both databases (§6), so a row with none can arrive by
  // pull. It sorts first and matches nothing but an empty query — never every query, which is
  // what folding an absent name to `''` and testing `includes` the other way round would do.
  it('keeps an unnamed row without letting it match everything', () => {
    const rows = [centre('a', null), centre('b', 'Ponorka')];
    expect(browseCatalogue(rows, '').map((c) => c.id)).toEqual(['a', 'b']);
    expect(browseCatalogue(rows, 'pon').map((c) => c.id)).toEqual(['b']);
  });

  it('does not mutate the array it was handed', () => {
    const rows = [centre('a', 'Ponorka'), centre('b', 'Aqua')];
    browseCatalogue(rows, '');
    expect(rows.map((c) => c.id)).toEqual(['a', 'b']);
  });

  /**
   * #31: a site goes by other names too — *Stone Gate* for *Kamena vrata* — and a diver who knows
   * it by one of them must find it. The order is still the row's own name's, so a row found by
   * another name sits where its name puts it, not where the name that found it would.
   */
  it('finds a place by another name it goes by', () => {
    const rows = [
      { id: 'k', name: 'Kamena vrata', altNames: ['Stone Gate'] },
      { id: 'a', name: 'Aqua', altNames: [] },
      { id: 'z', name: 'Zubatá', altNames: ['Kamená brána'] },
    ];
    expect(browseCatalogue(rows, 'stone gate').map((c) => c.id)).toEqual(['k']);
    expect(browseCatalogue(rows, 'kamena').map((c) => c.id)).toEqual(['k', 'z']);
    // A centre has no other names; a row without the list is matched by its name alone.
    expect(browseCatalogue([centre('c', 'Ponorka')], 'stone')).toEqual([]);
  });

  /**
   * #93, strip 8: a place is found by its region's name too — *red sea* lists every place the
   * curated list puts in the Red Sea — and keeps the alphabet's place, as a row found by another
   * name does. The caller says how a row's region is named, already folded (`foldedRegionOf`, from
   * `foldedRegionNames`: once per region, never per keystroke); without it nothing changes.
   */
  describe('by the region’s name', () => {
    const rows = [
      { id: 'b', name: 'Brothers', regionId: 'r-red' },
      { id: 'a', name: 'Abu Dabab', regionId: 'r-red' },
      { id: 'k', name: 'Kotelna', regionId: 'r-cz' },
      { id: 'r', name: 'Red Sea Reef', regionId: null },
    ];
    const folded = new Map([
      ['r-red', 'red sea'],
      ['r-cz', 'central european lakes and quarries'],
    ]);
    const regionNameOf = (row: { regionId: string | null }) =>
      row.regionId === null ? null : (folded.get(row.regionId) ?? null);

    it('finds every place in a region by its name, folded, in the alphabet’s order', () => {
      expect(browseCatalogue(rows, 'red sea', regionNameOf).map((c) => c.id)).toEqual(['a', 'b', 'r']);
      expect(browseCatalogue(rows, 'RED SEA', regionNameOf).map((c) => c.id)).toEqual(['a', 'b', 'r']);
      expect(browseCatalogue(rows, 'quarries', regionNameOf).map((c) => c.id)).toEqual(['k']);
    });

    it('finds nothing by a region no place is in', () => {
      expect(browseCatalogue(rows, 'blue sea', regionNameOf)).toEqual([]);
    });

    it('matches only names without the region reader, as before', () => {
      expect(browseCatalogue(rows, 'red sea').map((c) => c.id)).toEqual(['r']);
    });

    // The reader's name is compared as handed over, never folded again here: folding it per row
    // per keystroke is the cost #36 removed (the count is `placePickerCost.test.ts`').
    it('takes the region name as already folded', () => {
      const unfolded = () => 'Red Sea';
      expect(browseCatalogue([{ id: 'x', name: 'Brothers' }], 'red sea', unfolded)).toEqual([]);
    });

    it('lists the whole catalogue for an empty query, the region reader or not', () => {
      expect(browseCatalogue(rows, '', regionNameOf).map((c) => c.id)).toEqual(['a', 'b', 'k', 'r']);
    });
  });
});

/**
 * `alsoCalled` — which other name a row was found by, so the picker and the Sites directory can
 * say so (*also called Stone Gate*). Nothing when the row's own name already matches: a row found
 * by the name it shows needs no explanation.
 */
describe('alsoCalled', () => {
  it('names the other name a query found the place by, as stored', () => {
    expect(alsoCalled({ name: 'Kamena vrata', altNames: ['Stone Gate'] }, 'stone gate')).toBe('Stone Gate');
  });

  it('says nothing when the place’s own name matched', () => {
    expect(alsoCalled({ name: 'Stone Gate', altNames: ['Stone Gate Reef'] }, 'stone')).toBeNull();
  });

  it('folds accents on both sides, as every other match does', () => {
    expect(alsoCalled({ name: 'Vis', altNames: ['Kamená brána'] }, 'kamena')).toBe('Kamená brána');
  });

  // A list from another client's build can hold anything (#31's review focus 1): what is not a
  // string is skipped, and the name that matched is shown trimmed.
  it('skips what is not a name and trims the one it shows', () => {
    expect(alsoCalled({ name: 'Vis', altNames: [7, null, ' Teti wreck '] }, 'teti')).toBe('Teti wreck');
    expect(alsoCalled({ name: 'Vis', altNames: ['   ', 7] }, '7')).toBeNull();
    expect(alsoCalled({ name: 'Vis', altNames: null }, 'teti')).toBeNull();
    expect(alsoCalled({ name: 'Vis' }, 'teti')).toBeNull();
  });

  it('says nothing for a blank query, and nothing when no name matches', () => {
    expect(alsoCalled({ name: 'Kamena vrata', altNames: ['Stone Gate'] }, '   ')).toBeNull();
    // The case that needs the check of its own: with no name to match `''`, every other name
    // would — and an unnamed site in the unsearched directory would read *also called Stone Gate*.
    expect(alsoCalled({ name: null, altNames: ['Stone Gate'] }, '')).toBeNull();
    expect(alsoCalled({ name: 'Kamena vrata', altNames: ['Stone Gate'] }, 'blue hole')).toBeNull();
  });

  it('reads a place with no name of its own by its other names', () => {
    expect(alsoCalled({ name: null, altNames: ['Stone Gate'] }, 'stone')).toBe('Stone Gate');
  });

  it('names the first other name that matches, in the order the list holds them', () => {
    expect(alsoCalled({ name: 'Vis', altNames: ['Stone Arch', 'Stone Gate'] }, 'stone')).toBe('Stone Arch');
  });
});

// The one reader of an `alt_names` list, which search, the duplicate check, Save and the site page
// share: a list from another client's build may hold anything (#31's review focus 1).
describe('altNamesIn', () => {
  it('keeps text trimmed, drops blanks and what is not text, and reads a non-list as no names', () => {
    expect(altNamesIn([' Stone Gate ', '', '   ', 7, null, 'Vrata'])).toEqual(['Stone Gate', 'Vrata']);
    expect(altNamesIn(null)).toEqual([]);
    expect(altNamesIn('Stone Gate')).toEqual([]);
  });
});

describe('cleanAltNames', () => {
  it('trims, drops blanks, the site’s own name and repeats by fold, keeping the first spelling', () => {
    expect(cleanAltNames('Kamena vrata', ['  Stone Gate ', '', 'stone gate', 'Kamená Vrata', 'Vrata'])).toEqual([
      'Stone Gate',
      'Vrata',
    ]);
  });
});
