import { router, useRootNavigationState, type Stack } from 'expo-router';
import type { ComponentProps } from 'react';

import { pressedAgain } from './tabAgain';

/**
 * **What the rail knows about where the diver is, and where a press on it goes** (#143, DESIGN.md
 * §0.6). `AppRail` stands in the root layout, beside every page, so what it reads is the root
 * stack: the four tabs at the bottom of it and whatever was opened over them.
 */
export type TabName = 'index' | 'map' | 'stats' | 'settings';

const TAB_HREF = { index: '/', map: '/map', stats: '/stats', settings: '/settings' } as const satisfies Record<TabName, string>;
const isTab = (name: string | undefined): name is TabName => name !== undefined && name in TAB_HREF;

/** One page of the root stack, as far as the rail reads it. */
export interface RootPage {
  name: string;
  key?: string;
  state?: { index?: number; routes: readonly { name: string }[] };
}

const TABS = '(tabs)';

/** The tab a page belongs to when nothing under it says: a link, or a reload in a browser. */
const FAMILY: Readonly<Record<string, TabName>> = {
  dive: 'index',
  search: 'index',
  pick: 'index',
  site: 'map',
  center: 'map',
  // The two lists, the regions that narrow one of them, and what the diver added (#150) belong to Search,
  // which is where their × leads when nothing is under them (`backToSearch`).
  added: 'index',
  sites: 'index',
  centers: 'index',
  regions: 'index',
  about: 'settings',
  certifications: 'settings',
  account: 'settings',
  'account-data': 'settings',
  // #43: the divers one blocks, from Account & data. A diver's page and a review's report come from a place's.
  blocked: 'settings',
  diver: 'map',
  review: 'map',
  name: 'settings',
  username: 'settings',
  gear: 'settings',
  preferences: 'settings',
  certification: 'settings',
};

/**
 * The row the rail marks: **the tab the page was opened from**, so a dive opened off the map is the
 * Map's. With no tabs under it the first page's own family answers, and a page nobody placed (a
 * mistyped address) is Dives, the app's front door.
 */
export function railTab(pages: readonly RootPage[]): TabName {
  // The last set of tabs, which is the one on screen, should there ever be two.
  const tabs = [...pages].reverse().find(({ name }) => name === TABS);
  if (tabs !== undefined) {
    const open = tabs.state?.routes[tabs.state.index ?? 0]?.name;
    return isTab(open) ? open : 'index';
  }
  return FAMILY[pages[0]?.name.split('/')[0] ?? ''] ?? 'index';
}

/** The pages that are filled in rather than read: each ends in an inverted button of its own. */
const TASKS: readonly RegExp[] = [
  /\/(new|edit|fill|profile|suggest|report)$/,
  // `gear/index` is the list of gear (#163), read like Certifications; the editor beside it is a task.
  /^(gear|certification|pick)\/(?!index$)/,
  // The sign-in form's route, which ends in *Sign in*. Signed in, `/account` draws *Account & data*
  // (#163), and the rail still holds *New dive* back there while `/account-data`, the same page, offers
  // it: the rail decides by route, and this route is the form's — its other states too (a mail's link
  // being exchanged, a new password to set) — so the difference is left as it is (review of PR #201).
  // The same rule leaves *New dive* beside *Save password* while `/account-data` asks for a new
  // password still to be set, a rare state the route cannot see.
  /^account$/,
  // #147's two pages, each one field and *Save name* or *Save username*.
  /^(name|username)$/,
];

/** Whether a page is filled in rather than read. */
export function isTask({ name }: RootPage): boolean {
  return TASKS.some((task) => task.test(name));
}

/** A place's own page, which ends in *Log a dive* (#157). */
const PLACE = /^(site|center)\/\[id\]$/;

/**
 * Whether *New dive* stands in the rail (§0.6: one inverted button a screen). **Asked of the whole
 * stack and not of the page on top**: a site's page opened out of the picker ends in *Use this
 * site*, and a second new dive must not be offered over an unsaved one lying under it. **A place's page
 * is asked of the top alone**: it has a new dive of its own, at that place, and a dive opened from it has
 * none. Whether there is a logbook to add to is `AppRail`'s question.
 */
export function railOffersNewDive(pages: readonly RootPage[]): boolean {
  return !pages.some(isTask) && !PLACE.test(pages[pages.length - 1]?.name ?? '');
}

/** The admin area has a rail of its own (#56), and this one stays out of it. */
export function onAdmin(pages: readonly RootPage[]): boolean {
  return pages[pages.length - 1]?.name === 'admin';
}

/**
 * **A press on a row of the rail.** With the tabs on top it is a switch between them. With a page
 * over them it goes back down to the tabs, which is what makes a half-written dive ask
 * (`useDiscardGuard`): `navigate` from there would put a second set of tabs ON TOP of the
 * form and leave it alive underneath, and `dismissTo` between two tabs does nothing at all. So
 * each does the half it can (`openTab.test.tsx` runs both against the real router). A press on the tab
 * that is open already is told to the tab itself (`tabAgain.ts`).
 */
export function openTab(tab: TabName, pages: readonly RootPage[]): void {
  if (pages[pages.length - 1]?.name !== TABS) router.dismissTo(TAB_HREF[tab]);
  else {
    const again = railTab(pages) === tab;
    router.navigate(TAB_HREF[tab]);
    if (again) pressedAgain(tab);
  }
}

/**
 * The admin area's *Back to your logbook* (#56): down to the tabs it was opened over, on Dives.
 * `replace` put a second set of tabs on the first, which stayed on Settings and kept the rail there.
 */
export function goToLogbook(): void {
  router.dismissTo(TAB_HREF.index);
}

/**
 * **The root stack's one change to its router: going back to tabs that are not there.** After a
 * reload or a link a page can be the first one, with no tabs under it, and then the stack's own
 * answer is to replace the page on top and leave the rest: a half-written dive under an open
 * picker would stay alive and never ask. Here the whole stack is replaced, in the one action, so
 * the guard asks once, and a refusal leaves every page where it was.
 */
export const rootRouter: NonNullable<ComponentProps<typeof Stack>['UNSTABLE_router']> = (original) => ({
  getStateForAction(state, action, options) {
    const { name } = (action.payload ?? {}) as { name?: string };
    const first = state.routes[0];
    const lost = action.type === 'POP_TO' && name === TABS && first !== undefined && !state.routes.some((route) => route.name === TABS);
    return original.getStateForAction(state, lost ? { ...action, target: state.key, source: first.key } : action, options);
  },
});

/** The root stack's pages, bottom first. Empty for the render before the router has a state. */
export function useRootPages(): readonly RootPage[] {
  // The router's own outermost state holds one route, the root layout's, and its state is the stack.
  const root = useRootNavigationState() as { routes?: readonly { state?: { routes?: readonly RootPage[] } }[] } | undefined;
  return root?.routes?.[0]?.state?.routes ?? [];
}
