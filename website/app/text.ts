/**
 * **The website's own sentences** (#181), and nowhere else. What the app has a word for is asked of the
 * app (`t`, `@app/format/display`); here is only what a phone never says.
 */
export const text = {
  find: 'Find a dive site',
  map: 'Map',
  regions: 'Regions',
  countries: 'Countries',
  search: 'Search',
  openApp: 'Open the app',
  about: 'What is Ponor',
  contact: 'Contact',
  privacy: 'Privacy',
  /** What the lists of the website are called to a screen reader. */
  mainPages: 'Main pages',
  where: 'Where it is',
  home: 'Ponor, home page',
  credit: 'Place data © OpenStreetMap contributors, under the ODbL. The texts are Ponor’s own words.',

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
  mapOf: (name: string) => `Map of the dive sites around ${name}`,
  noMap: 'The map could not be loaded.',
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

  /** The closing band. *For your phone* joins it when the app is in the stores. */
  band: {
    title: 'Been there? Keep it in Ponor.',
    text: 'A free dive log for your browser. It works without a signal, and after the first dive of a trip you only change what was different.',
    start: 'Start a logbook',
    /** Three dives nobody made. `band` is the depth's step of the app's own scale. */
    dives: [
      { name: 'SS Thistlegorm', about: '#14 · 12 May · 42 min', depth: '29.6 m', band: 4 },
      { name: 'Shag Rock', about: '#13 · 12 May · 51 min', depth: '18.2 m', band: 3 },
      { name: 'Small Crack', about: '#12 · 11 May · 55 min', depth: '11.4 m', band: 2 },
    ],
  },
} as const;
