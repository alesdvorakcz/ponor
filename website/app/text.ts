/**
 * **The website's own sentences** (#181), and nowhere else. What the app has a word for is asked of the
 * app (`t`, `@app/format/display`); here is only what a phone never says.
 */
const count = (n: number): string => n.toLocaleString('en-US');
const some = (n: number, one: string, more: string): string => `${count(n)} ${n === 1 ? one : more}`;
const sites = (n: number): string => some(n, 'site', 'sites');

export const text = {
  find: 'Find a dive site',
  map: 'Map',
  regions: 'Regions',
  countries: 'Countries',
  search: 'Search',
  openApp: 'Open the app',
  /** The same button for somebody who is signed in. */
  yourLogbook: 'Your logbook',
  signIn: 'Sign in',
  about: 'What is Ponor',
  contact: 'Contact',
  privacy: 'Privacy',
  /** What the lists of the website are called to a screen reader. */
  mainPages: 'Main pages',
  where: 'Where it is',
  home: 'Ponor, home page',
  credit: 'Place data © OpenStreetMap contributors and Submersion contributors, under the ODbL. The texts are Ponor’s own words.',

  /** What the picture of a shared link shows, for whoever does not see it. */
  shared: 'Ponor: a map of dive sites, a logbook for your dives',
  sharedSite: (name: string): string => `${name}, on a map`,

  /** Under a place's own picture: where the original is, and what was done to it, as its licence asks. */
  original: 'Wikimedia Commons',
  madeSmaller: 'made smaller and trimmed where needed',

  allSites: 'Dive sites',
  /** The part of the world of a region nobody has put in one yet (`regionParts.ts`). */
  moreRegions: 'More regions',
  diveSite: 'dive site',
  depth: 'Depth',
  waterTemperature: 'Water temperature',
  sunk: 'Sunk',
  /** Before a depth with one end known. */
  to: 'to',
  from: 'from',
  waysIn: { shore: 'from shore', boat: 'by boat', both: 'from shore or by boat' },
  current: (word: string) => `${word} current`,
  noCurrent: 'no current',
  onlyPlace: 'We only know its name and where it is. If you have dived here, you can ',
  addInApp: 'add what you know in the app',
  logDive: 'Log a dive here',
  near: 'Near here',

  /** What is only for whoever is signed in. */
  dives: {
    here: 'Your dives here',
    times: (n: number): string => `you dived here ${n === 1 ? 'once' : n === 2 ? 'twice' : `${count(n)} times`}`,
    /** *You dived here 3 times, last on 12 May 2026*. */
    line: (n: number, last: string): string => `You dived here ${n === 1 ? 'once, on' : `${n === 2 ? 'twice' : `${count(n)} times`}, last on`} ${last}`,
    all: (n: number): string => `All ${count(n)} dives here`,
    missing: 'Your dives could not be loaded.',
  },

  /** A dive centre's page, and where else centres stand. */
  centre: {
    all: 'Dive centres',
    kind: 'Dive centre',
    one: 'dive centre',
    many: (n: number): string => some(n, 'dive centre', 'dive centres'),
    website: 'Website',
    open: 'Open its website',
    call: (phone: string): string => `Call ${phone}`,
    write: 'Write an email',
    facts: 'The centre',
    goes: 'Where it goes',
    goesNote: (n: number): string => `${some(n, 'dive site', 'dive sites')}, from the centre’s own website or confirmed by us.`,
    near: 'Dive sites near it',
    onlyPlace: 'All we know of this centre is where it is. If you know more, ',
    suggest: 'suggest it in the app',
    goesTo: (names: string): string => `It goes to ${names}.`,
    others: (n: number): string => `${count(n)} more dive ${n === 1 ? 'site' : 'sites'}`,
    goHere: 'Dive centres that go here',
    nearest: (n: number, all: number): string => `The nearest ${count(n)} of ${count(all)}.`,
    from: (distance: string, site: string): string => `${distance} from ${site}`,
    ofCountry: (country: string): string => `Every dive centre in ${country} on Ponor: where it is, what it offers and how to reach it.`,
    onlyThem: 'With dive centres only',
    mapOf: (country: string): string => `Map of the dive centres of ${country}`,
    mapNeedsScript: 'The map needs JavaScript. The list has every centre on it.',
  },
  mapOf: (name: string) => `Map of the dive sites around ${name}`,
  noMap: 'The map could not be loaded.',
  mapNeedsScript: 'The map needs JavaScript. The list has every site on it.',
  mapOfSites: (name: string) => `Map of the dive sites of ${name}`,
  readAbout: 'Read about it',

  /** The front page. */
  front: {
    title: 'Ponor · A map of dive sites, a logbook for your dives',
    summary: 'Every dive site Ponor knows on one map: where it is, how deep it is and what is down there. And a free logbook for your own dives.',
    heading: (all: number, countries: number): string => `${some(all, 'dive site', 'dive sites')} in ${some(countries, 'country', 'countries')}`,
    about: (confirmed: number): string =>
      `Ponor is a free map of dive sites and a logbook for your own dives. For ${count(confirmed)} of the sites it says what is down there, how deep it is, what to watch for, and where we read it.`,
    allRegions: (n: number): string => `All ${some(n, 'region', 'regions')}`,
    allCountries: (n: number): string => `All ${some(n, 'country', 'countries')}`,
    look: {
      title: 'Worth a look',
      tomorrow: 'Three others tomorrow.',
      others: 'Show three others',
      kinds: { wrecks: 'A wreck', animals: 'For the animals', unlike: 'Like nowhere else' },
    },
  },

  /** The map page. */
  worldMap: {
    title: 'Every dive site on a map',
    summary: 'Every dive site on Ponor on one map: move it, press a mark, and read what is down there, how deep it is and what to watch for.',
    needsScript: 'The map needs JavaScript.',
    byList: 'You can also go by ',
    byRegion: 'region',
    or: ' or by ',
    byCountry: 'country',
    inView: (n: number, centres: number | null): string => `${centres === null ? sites(n) : `${sites(n)} and ${some(centres, 'centre', 'centres')}`} on this map`,
    noCentres: 'The dive centres could not be loaded.',
    shows: 'What the map shows',
    showList: 'Show the list',
    closer: 'Move closer to see the rest.',
    nothing: 'No dive site here. Move the map, or make it smaller.',
  },
  researched: (date: string, sources: number) => `Researched ${date} from ${sources} ${sources === 1 ? 'source' : 'sources'}.`,
  wrong: 'Something wrong?',
  correct: 'Suggest a correction in the app.',
  source: (n: number) => `Source ${n}`,

  gone: {
    title: 'This place is no longer here',
    text: 'We took it down. The map shows every place we still have.',
  },
  unknown: {
    title: 'There is nothing at this address',
    text: 'The link may be old, or a letter in it may be missing. The map shows every place we know.',
  },
  unavailable: {
    title: 'The dive sites can’t be read right now',
    text: 'The trouble is on our side. Try again in a minute. Your logbook in the app works without us.',
    again: 'Try again',
  },

  /** The lists: all the regions, all the countries, and the sites of one. */
  lists: {
    count,
    sites,
    diveSites: (n: number): string => some(n, 'dive site', 'dive sites'),
    which: 'Dive sites or dive centres',
    regions: (n: number): string => some(n, 'region', 'regions'),
    countries: (n: number): string => some(n, 'country', 'countries'),
    /** *316 sites, 193 of them confirmed*. */
    confirmed: (all: number, confirmed: number): string => {
      if (all === 1) return `${sites(all)}, ${confirmed === 1 ? 'confirmed' : 'not confirmed yet'}`;
      if (confirmed === 0) return `${sites(all)}, none of them confirmed yet`;
      return `${sites(all)}, ${confirmed === all ? 'all' : count(confirmed)} of them confirmed`;
    },
    whatRegions: 'A region is a sea, a stretch of coast or a group of lakes that divers speak of as one place.',
    inNoRegion: (n: number): string => `${sites(n)} ${n === 1 ? 'is' : 'are'} in none of them: look for ${n === 1 ? 'it' : 'those'} by ${n === 1 ? 'its' : 'their'} country.`,
    whatCountries: (n: number): string => `${some(n, 'dive site', 'dive sites')}, and how many of them are in each country.`,
    regionsSummary: 'Every region with a dive site on Ponor, by part of the world, and how many sites each has.',
    countriesSummary: 'Every country with a dive site on Ponor, by name, and how many sites each has.',
    summary: (sites: string, where: string): string => `${sites} ${where}. Where each one is, how deep it is and what is down there.`,
    all: 'All',
    kinds: 'Kinds of site',
    pages: 'More of this list',
    confirmedOnes: 'Confirmed',
    otherOnes: 'Not confirmed yet',
    otherOnesText: 'We have not confirmed that divers dive there.',
    page: (n: number): string => `page ${n}`,
    next: (n: number, all: number): string => `Next ${count(n)} of ${count(all)}`,
    before: 'The hundred before',
  },

  /** The search. */
  searchPage: {
    hint: 'A dive site, a region or a country',
    region: 'Region',
    country: 'Country',
    and: ' and ',
    alsoCalled: (name: string): string => `Also called ${name}`,
    first: (n: number, all: number): string => `The first ${count(n)} of ${count(all)} dive sites`,
    firstCentres: (n: number, all: number): string => `The first ${count(n)} of ${count(all)}.`,
    fewer: 'Add a word to find fewer.',
    nothing: 'Nothing by that name',
    nothingText: 'Try fewer words, or the name of the nearest town. The map shows every place we know.',
    nearest: 'These are the nearest.',
    openMap: 'Open the map',
    offers: 'Places by that name',
    offered: (n: number): string => some(n, 'place', 'places'),
    everything: (typed: string): string => `Everything for “${typed}”`,
    world: 'World map with the places found',
    theMap: 'The map',
    allRegions: 'All the regions',
    allCountries: 'All the countries',
  },

  /** The closing band. *For your phone* joins it when the app is in the stores. */
  band: {
    title: 'Been there? Keep it in Ponor.',
    text: 'A free dive log for your browser. It works without a signal, and after the first dive of a trip you only change what was different.',
    start: 'Start a logbook',
    already: 'Already have a logbook? ',
    /** The app's two screens on the front page. */
    screens: { dives: 'The list of dives in Ponor, each with its depth in the depth’s own colour', dive: 'One dive in Ponor: its depth, the map, the conditions' },
    /** Three dives nobody made. `band` is the depth's step of the app's own scale. */
    dives: [
      { name: 'SS Thistlegorm', about: '#14 · 12 May · 42 min', depth: '29.6 m', band: 4 },
      { name: 'Shag Rock', about: '#13 · 12 May · 51 min', depth: '18.2 m', band: 3 },
      { name: 'Small Crack', about: '#12 · 11 May · 55 min', depth: '11.4 m', band: 2 },
    ],
  },
} as const;
