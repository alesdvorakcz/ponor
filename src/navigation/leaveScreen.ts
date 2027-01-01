import { router, type Href } from 'expo-router';

import type { PlaceKind } from '../domain/placePicker';

/**
 * Leaving a screen that is stacked on top of another — the rule, once, for every screen
 * that has a way out.
 *
 * `router.canGoBack()` decides which navigation actually happens: every stacked screen in
 * this app — a dive's detail (`DiveDetailScreen`), the entry form (`DiveFormScreen`, on a
 * successful save), full-screen search (`SearchScreen`) and §3's certification editor
 * (`CertificationScreen`) — is reachable directly by URL (a future share link or notification,
 * and a typed address in the browser build §9 keeps as a test target), where there is no
 * history to pop and `router.back()` would have nothing to do. `router.replace` rather than
 * `router.push` for that fallback, so a cold deep-link launch does not grow the stack by
 * one: landing back on the screen underneath should behave like arriving there fresh, not
 * like a second copy pushed on top of a first.
 *
 * One owner, not one copy per screen. Both stacked screens held this identical five-line
 * guard, each under its own paragraph of the same reasoning — one rule written twice, which
 * is this codebase's most-repeated defect (`carryOver.ts`'s "hand-maintained second list",
 * `styles.ts`'s two notice banners, `useDives.ts`'s three re-derived ordering rules all name
 * the same failure). A screen that needs an exit calls one of the two named exits below
 * rather than retyping the guard, and a change to what "no history" should do happens once.
 *
 * Not a hook and not a component: it reads nothing from React and renders nothing, so a
 * screen can call it from an event handler or from the tail of an async save alike.
 *
 * **A fallback is not a destination, and a way out may only name one it always reaches** (M3k,
 * the owner: a site's page said *‹ Sites* and returned him to the dive he came from). Every exit
 * here pops the stack when there is one, so the `fallback` is consulted **only on a cold deep
 * link** — which means a control labelled with it is telling the truth on exactly one entrance
 * and guessing on the rest. Three screens were doing that (the dive detail, a site's page, a
 * centre's page, each reachable three ways or more), and their labels are `back.any` now — *‹
 * Back*, which names the act. The account screen kept *‹ Settings* while Settings was its only
 * way in, and took *‹ Back* when issue #24 gave it a second (the first-run card); its fallback is
 * still Settings, for a cold deep link. **Nothing in this module changed**; the routes were right
 * all along and it was the words that were wrong.
 *
 * **`fallback` is the screen this one sits on top of, and it is the only thing the exits below
 * differ in.** It was `/` outright while every stacked screen sat on the dives list; §3's
 * certification editor sat on Settings (and since #163 on *Certifications*, one of the hub's
 * pages), and sending a diver who deep-linked into it back to the logbook would answer a question
 * they did not ask. Parameterised rather than copied for the reason this module exists at all —
 * and the named exits stay, so no call site has to know a route and none can pick a fallback by
 * accident.
 */
export function leaveTo(fallback: Href): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace(fallback);
  }
}

/** The way out of a screen stacked on the dives list: the dive detail, the entry form, and
 * full-screen search. */
export function backToDives(): void {
  leaveTo('/');
}

/** The dives list in place of a page with nothing under it: the sign-in form a page of the website opened
 * (#181), when the list has something to say about what the sign-in did. */
export function openDives(): void {
  router.replace('/');
}

/**
 * The way out of a screen stacked on Settings: the hub's pages — *Account & data*, *Preferences*,
 * *Certifications*, *My gear* and *About* (#163) — and the account screen, which every mail link
 * opens and whose card and row are on the hub. `BackControl`'s press, unless a screen hands it
 * another.
 */
export function backToSettings(): void {
  leaveTo('/settings');
}

/**
 * The way out of the name and username pages (#147): *Account & data*, whose two rows open them.
 */
export function backToAccountData(): void {
  leaveTo('/account-data');
}

/**
 * The way out of §3's certification editor: the *Certifications* page, which lists the wallet the
 * editor was opened from (#163). Not the hub — on a cold deep link that would land the diver one
 * level above the card they were editing, on a page that does not show it.
 */
export function backToCertifications(): void {
  leaveTo('/certifications');
}

/**
 * The way out of a gear item's page (#58): the *My gear* page, which lists the item (#163) —
 * `backToCertifications`' twin. Opened from the dive form for a new item, the pop goes back there;
 * the fallback names only where a page with nothing under it lands.
 */
export function backToGear(): void {
  leaveTo('/gear');
}

/**
 * The way out of either catalogue directory — centres (M3c) and sites (M3f) — both of which are
 * reached from §3's Map tab, where the filter that draws a kind also carries the pill that opens
 * the whole list of it.
 *
 * The Map rather than the Dives list, on `backToSettings`' own reasoning: a diver who deep-linked
 * into a directory and pressed the way out should land on the screen it belongs to, not on an
 * answer to a question they did not ask.
 *
 * **One exit for both directories rather than two**, unlike the two page exits below: they are
 * reached from one screen and land on it, so a `backToMapFromSites` would be the same call under
 * a second name. The pages differ because they land on *different* screens.
 */
export function backToMap(): void {
  leaveTo('/map');
}

/**
 * The way out of one centre's page (M3c). It is reached from three places — the directory, a
 * mark on the Map's centre layer, and a dive's own *Centre* row — which is exactly why the
 * fallback matters so little and the pop matters so much: `router.back()` returns to whichever
 * of the three it was, and the fallback is only ever consulted on a cold deep link, where the
 * directory is the screen this page belongs beneath.
 */
export function backToCenters(): void {
  leaveTo('/centers');
}

/**
 * The way out of one site's page (M3f) — `backToCenters`' twin one table over, and reached from
 * the same three kinds of place — the sites directory, a mark on the Map's community layer, and a
 * dive's own *Site* row — and from a centre's list of where it goes (#196). The pop is what does the work; the fallback is consulted only on a cold
 * deep link, where the directory is the screen this page belongs beneath.
 */
export function backToSites(): void {
  leaveTo('/sites');
}

/**
 * The way out of a new place's page, for a page that serves both kinds: the directory of the kind it
 * was adding to. The picker or the dive form it was opened from is the pop; a page reloaded in the
 * browser has neither under it (#177).
 */
export function backToPlaces(kind: PlaceKind): void {
  if (kind === 'site') backToSites();
  else backToCenters();
}

/**
 * The way out of a page about one place — Edit, Suggest a correction, Report (#177): the place's own
 * page, which is where each is opened from — and of a new dive logged from one (#157), which the map
 * opens too: from there it is the pop that goes back. `null`, or the empty id a route's type allows
 * for, has no page to open, so its directory is.
 */
export function backToPlace(kind: PlaceKind, id: string | null): void {
  if (id === null || id === '') backToPlaces(kind);
  else leaveTo(`/${kind}/${id}`);
}
