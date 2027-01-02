import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { onAdmin, railOffersNewDive, railTab, type RootPage } from './rail';
import { TAB_ROUTES } from './tabs';

/** The four tabs with one of them open, as the root stack holds them. */
const tabs = (open: string): RootPage => ({
  name: '(tabs)',
  state: { index: TAB_ROUTES.findIndex(({ name }) => name === open), routes: TAB_ROUTES.map(({ name }) => ({ name })) },
});
const page = (name: string): RootPage => ({ name });

/** Every page outside the tabs, by the name the root stack gives it: the route tree, read off the disk. */
const PAGES = readdirSync(join(__dirname, '..', 'app'), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx') && !file.startsWith('(tabs)') && !file.endsWith('_layout.tsx'))
  .map((file) => file.replace(/(\.web)?\.tsx$/, ''))
  .filter((name, index, all) => all.indexOf(name) === index)
  .sort();

describe('which tab the rail marks (#143)', () => {
  it('marks the open tab', () => {
    expect(railTab([tabs('stats')])).toBe('stats');
  });

  // The tab the page was opened FROM, whatever the page is: a dive opened from the map is the Map's.
  it('marks the tab a page was opened from', () => {
    expect(railTab([tabs('map'), page('dive/[id]')])).toBe('map');
    expect(railTab([tabs('index'), page('site/[id]'), page('dive/[id]')])).toBe('index');
  });

  // A page that replaced itself with the tabs leaves two sets of them (the admin area once did): the
  // one on top is the one on screen.
  it('reads the tabs that are on top when there are two', () => {
    expect(railTab([tabs('settings'), tabs('map')])).toBe('map');
  });

  // The tabs' own state can be missing for the first render after a link.
  it('marks Dives while the tabs have not said which is open', () => {
    expect(railTab([page('(tabs)')])).toBe('index');
  });

  // A reload in a browser, or a link: nothing underneath to ask.
  it.each([
    ['dive/[id]', 'index'],
    ['search', 'index'],
    ['added', 'index'],
    ['pick/site', 'index'],
    ['site/[id]', 'map'],
    ['sites', 'index'],
    ['center/[id]/edit', 'map'],
    ['centers', 'index'],
    ['regions', 'index'],
    ['about', 'settings'],
    ['certifications', 'settings'],
    ['account', 'settings'],
    ['account-data', 'settings'],
    ['blocked', 'settings'],
    ['diver/[id]', 'map'],
    ['review/[id]/report', 'map'],
    ['gear/index', 'settings'],
    ['gear/[id]', 'settings'],
    ['preferences', 'settings'],
    ['certification/new', 'settings'],
  ] as const)('marks %s as %s when it was opened by itself', (name, tab) => {
    expect(railTab([page(name)])).toBe(tab);
  });

  it('marks the family of the first page, which is where the others were opened from', () => {
    expect(railTab([page('site/[id]'), page('dive/[id]')])).toBe('map');
  });

  it.each(['+not-found', '_sitemap', 'something/else'])('an unknown page is Dives: %s', (name) => {
    expect(railTab([page(name)])).toBe('index');
  });
  it('and so is nothing at all', () => {
    expect(railTab([])).toBe('index');
  });
});

/**
 * The pages that leave *New dive* in the rail. **Written here and not in `rail.ts`**, so a route
 * added later is on neither list, and the sweep below fails until somebody says which it is.
 */
const KEEPS_NEW_DIVE = [
  'about',
  'account-data',
  'added',
  'blocked',
  'center/[id]/dives',
  'center/[id]/map',
  'center/[id]/reviews',
  'centers',
  'certifications',
  'dive/[id]',
  'dive/[id]/map',
  'diver/[id]',
  'gear/index',
  'preferences',
  'regions',
  'search',
  'site/[id]/dives',
  'site/[id]/map',
  'site/[id]/reviews',
  'sites',
];

describe('when the rail offers New dive', () => {
  it('on every tab', () => {
    for (const { name } of TAB_ROUTES) expect(railOffersNewDive([tabs(name)])).toBe(true);
  });

  // §0.6: one inverted button a screen, and a task has its own.
  it('on a page that is read, and on no page that is filled in, for every page there is', () => {
    expect(PAGES.length).toBeGreaterThan(25);
    const offered = PAGES.filter((name) => name !== 'admin' && railOffersNewDive([tabs('index'), page(name)]));
    expect(offered).toEqual(KEEPS_NEW_DIVE);
  });

  // A site's page opened out of the picker ends in its own *Use this site*, and a second new dive
  // must not be offered over the unsaved one lying under it.
  it('on no page opened over a task', () => {
    expect(railOffersNewDive([tabs('index'), page('dive/new'), page('pick/site'), page('site/[id]')])).toBe(false);
    expect(railOffersNewDive([tabs('map'), page('site/[id]/dives')])).toBe(true);
  });

  // #157: a place's page ends in *Log a dive*, which opens the form at that place. *New dive* beside it
  // would be a second inverted button, and one that opens it at the last dive's site.
  it.each(['site/[id]', 'center/[id]'])('not on a place’s own page, and again on what is opened from it: %s', (name) => {
    expect(railOffersNewDive([tabs('map'), page(name)])).toBe(false);
    expect(railOffersNewDive([page(name)])).toBe(false);
    expect(railOffersNewDive([tabs('map'), page(name), page('dive/[id]')])).toBe(true);
  });
});

it('knows the admin area, which has a rail of its own', () => {
  expect(onAdmin([page('admin')])).toBe(true);
  expect(onAdmin([tabs('settings'), page('admin')])).toBe(true);
  expect(onAdmin([page('admin'), page('account')])).toBe(false);
  expect(onAdmin([tabs('index')])).toBe(false);
});
