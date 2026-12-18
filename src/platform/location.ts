import * as Location from 'expo-location';
import { Platform } from 'react-native';

import { locationPermission, requestLocationPermission, type LocationPermissionState } from './locationPermission';
import { withTimeout } from './withTimeout';

/**
 * **Every way asking the device where it is can fail to produce a pin** — the closed
 * vocabulary, with the type derived from the list rather than written a second time (§4.1's
 * "derive, or tie at compile time", the same shape `domain/types.ts` uses for every list a
 * form offers).
 *
 * It is a list rather than one "couldn't do it", because the diver's next move is different
 * in every case and a single sentence covering all five would be the dead control this whole
 * row exists not to be:
 *
 * - `servicesOff` — Location Services are off for the device. A different switch from the
 *   one below, in a different place, and no grant can substitute for it.
 * - `denied` — the app is not allowed to locate the diver. On iOS the sheet appears once
 *   ever, so this is the case where saying nothing would leave a control that does nothing.
 * - `timedOut` — nothing came back inside `POSITION_TIMEOUT_MS`. Separate from `failed`
 *   because it is the honest description of a cold receiver under a steel deck, and "try
 *   again in open air" is a different suggestion from "try again at all".
 * - `imprecise` — a fix came back and it is not good enough to be a dive site
 *   (`COARSEST_USABLE_FIX_M`).
 * - `failed` — something threw, the permission could not be read, or the coordinates were not
 *   numbers. The catch-all, and deliberately last: nothing that has a sentence of its own may
 *   be folded into it, because a reason that covers everything says nothing.
 */
export const POSITION_REFUSALS = ['servicesOff', 'denied', 'timedOut', 'imprecise', 'failed'] as const;

export type PositionRefusal = (typeof POSITION_REFUSALS)[number];

/**
 * What the device answered: a point, or the one reason there is not one.
 *
 * A discriminated union rather than `{ latitude: number | null; longitude: number | null;
 * reason?: string }`, so a caller cannot read a coordinate off a refusal — §6 stores the pair
 * or neither, and `formatCoordinates` already refuses to draw half of one.
 */
export type PositionOutcome =
  | {
      readonly found: true;
      readonly latitude: number;
      readonly longitude: number;
      /** Metres above mean sea level — only on iOS (Android's is height above the WGS 84 ellipsoid,
       * about 45 m off on the Adriatic) and only when the phone vouches for it (`altitudeAccuracy`
       * above 0 and at most `COARSEST_USABLE_ALTITUDE_ACCURACY_M`; §6, #31). Absent otherwise —
       * and from `roughPosition`, which sorts a list and stores nothing. */
      readonly altitude?: number;
    }
  | { readonly found: false; readonly reason: PositionRefusal };

/**
 * **How good a fix this asks for, and why it is neither the best nor the cheapest available**
 * (the owner's call, M2l).
 *
 * `Accuracy.High` is "accurate to within ten meters of the desired target", in
 * expo-location's own words. This is a **single deliberate fix**, not a tracking session — a
 * few seconds of receiver, once per place, at the moment a diver has explicitly asked for it —
 * so the battery argument that would otherwise favour `Balanced` barely applies, and
 * `Balanced`'s hundred metres is too coarse for an entry point somebody wants to find again.
 * `BestForNavigation` spins up the motion sensors for turn-by-turn and buys nothing on one
 * shot. `High` is the honest middle.
 */
export const POSITION_ACCURACY = Location.Accuracy.High;

/**
 * **How long the diver waits before the row says so.**
 *
 * `getCurrentPositionAsync` takes no timeout of its own — it resolves when the platform has a
 * fix matching the accuracy asked for, and on a cold receiver below deck that can be never.
 * Without a race the row would sit on "Locating…" for the rest of the dive, which is the same
 * dead control as a tap that does nothing, reached from the other side.
 *
 * Twenty seconds is a cold GPS fix with a poor sky view and no more: long enough that a diver
 * on a boat is not told to try again while the receiver is still working, short enough that
 * the control comes back before they have given up on it.
 */
export const POSITION_TIMEOUT_MS = 20_000;

/**
 * **How rough a fix may be and still be stored as a place's position**, in metres of reported
 * uncertainty. (It was a dive's own position until #39 took that off the dive; a new site's or
 * centre's is what this stores now.)
 *
 * The question this answers is not "is the fix good" but "may the app print it". A stored pin
 * is read back through `formatCoordinates`, which renders **five decimal places — about one
 * metre** (§4.1 gives it every coordinate in the app, and it takes no accuracy figure because
 * §6 gives a place two coordinate columns and no third one to qualify them with). So a fix
 * good to 500 m, saved, becomes a permanent one-metre claim with nowhere left to say
 * otherwise. That is §0.4's rule pointed at a different number: the app refuses to draw a
 * profile it has no samples for, because "an invented shape on a dive log reads as recorded
 * data, and it isn't."
 *
 * **What settles it is that a stored position is published.** A new site or centre is a
 * community row (§5), and its position is where every diver's map draws it and where the picker's
 * *Near you* measures from — and since #39 where the diver's own dives there are drawn too. A rough fix is
 * not a detail added to one diver's logbook; it is the community's pin for that place, and half a
 * kilometre is not good enough to be that. (Until #39 the argument was that a dive's own point
 * *outranked* the site's surveyed pin on the diver's map, so it had to be better than what it
 * displaced; the bar is the same, for a wider reason.)
 *
 * The number is `Accuracy.Balanced`'s own boundary — "accurate to within one hundred meters",
 * one step of expo-location's own scale below the `High` this asks for — so it is the
 * library's vocabulary rather than an invented threshold, and it is the coarsest level the
 * library will still name as an accuracy for a location request that is not the network.
 *
 * **The two alternatives, and why they lose.** *Show the accuracy beside the pin* would be
 * honest for exactly as long as the page is open: there is no column to store it in, so the
 * place's page and the Map tab would show the same bare five decimals the moment it was saved.
 * *Round the display to what the fix supports* needs `formatCoordinates` to take an accuracy
 * it cannot have on any other screen, and rounding the stored value instead trades one false
 * claim for another — a position sitting exactly on a grid point is no truer than a precise
 * one that is wrong.
 *
 * **A fix that reports no accuracy at all is kept.** `accuracy` is documented as nullable on
 * web, and refusing for want of the number that says how good a fix is would turn a missing
 * measurement into a missing feature.
 */
export const COARSEST_USABLE_FIX_M = 100;

/**
 * The widest vertical accuracy at which a fix's altitude is kept: altitude diving's first step is
 * 300 m, so a figure good to ±50 m still says which side of it a site is.
 */
export const COARSEST_USABLE_ALTITUDE_ACCURACY_M = 50;

/**
 * **The one owner of "ask the device where this place is."**
 *
 * The map page's *Show where I am* (`PlacePositionScreen`, #162), opened from the *New dive site* /
 * *New dive centre* page — whose own *Use current position* asked here from issue #19 until #162 made
 * the map page the one way to a position — and until #39 the dive form's *Use my location* row too,
 * which wrote a dive's own `latitude`/`longitude`, a pair `dives` no longer has, since a dive's place
 * is its site. Nothing in the app types a coordinate (§2.2, §10 — "no one will ever type it
 * manually"); a stored position is a pin on the map page, which this fix takes the map to.
 *
 * **It never throws and never rejects.** Every path returns a `PositionOutcome`, because the
 * caller is a control on a page that saves and §1 binds it: a diver must be able to save the
 * place whatever the device says about where they are, and an exception escaping into a save flow
 * is how "never block a save" gets broken by accident.
 *
 * **It reads the permission before asking for it** (`platform/locationPermission.ts`, which
 * owns that question for this control and for §3's Settings row alike). A device that has already
 * granted it is never sent through the request path at all; every other state is asked, every
 * time, because on Android and the web the next tap really can be granted and a remembered
 * refusal is what makes a control dead.
 *
 * **A site's altitude rides along on iOS only, and only when vouched for** (#31): see the comment
 * at the return. `os` is a parameter so a test can be either platform, as `countryForAddress`'s is.
 *
 * **`getLastKnownPositionAsync` is deliberately not a fallback.** A cached position is where
 * the phone was, which on a dive boat is the harbour it left an hour ago — the stale claim §2.1
 * keeps out of a dive's fresh fields ("a carried-over pressure … looks like data and is not"),
 * arriving from the device instead, and stored for everyone. A browser keeps positions of its own and is
 * told the same (`forBrowser`).
 */
export async function currentPosition(os: typeof Platform.OS = Platform.OS): Promise<PositionOutcome> {
  try {
    const asked = await askPhone({ accuracy: POSITION_ACCURACY, limit: POSITION_TIMEOUT_MS, maximumAge: 0, os });
    if ('found' in asked) return asked;
    const { latitude, longitude, accuracy, altitude, altitudeAccuracy } = asked.coords;
    // A pair that is not two numbers is not a point. It should be unreachable — the native
    // side types both as `number` — but this value is about to be written to a place and read
    // back as a place, and catching it in `formatCoordinates` at the far end would leave a
    // `NaN` in the column with nothing on screen to say so.
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return { found: false, reason: 'failed' };
    if (typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > COARSEST_USABLE_FIX_M) {
      return { found: false, reason: 'imprecise' };
    }
    // The altitude rides on the same fix rather than a second call, and only when it is trustworthy
    // as a site's height above sea level. iOS's `CLLocation.altitude` is above mean sea level;
    // expo-location on Android passes height above the WGS 84 ellipsoid (about +45 m on the
    // Adriatic), so Android never offers it and the diver types it (#64 would convert it). And
    // only with a vouched-for vertical accuracy, 0 < accuracy <= 50 m: iOS reports an altitude it
    // cannot measure (the simulator's flat 0) with a negative accuracy, and a mountain lake is not
    // at sea level because a receiver shrugged. A real 0 with a real accuracy is sea level, and is
    // kept.
    return os === 'ios' &&
      typeof altitude === 'number' &&
      Number.isFinite(altitude) &&
      typeof altitudeAccuracy === 'number' &&
      Number.isFinite(altitudeAccuracy) &&
      altitudeAccuracy > 0 &&
      altitudeAccuracy <= COARSEST_USABLE_ALTITUDE_ACCURACY_M
      ? { found: true, latitude, longitude, altitude }
      : { found: true, latitude, longitude };
  } catch (error) {
    // `getCurrentPositionAsync` is the one call left that can reject here — the permission
    // module answers `unknown` rather than throwing — and a receiver that gives up means the
    // same thing to the diver as one that never answers with a usable number.
    return { found: false, reason: whyRejected(error) };
  }
}

/**
 * How much longer than its own limit a browser is waited for while its question may be standing open. The
 * limit it is given does not run meanwhile (W3C Geolocation: the position is acquired once the permission
 * is), so a diver reading the question is not cut short. One who leaves it unanswered, which some browsers
 * never report, gets the button back and a sentence, not a ring that turns until the page is loaded again.
 */
const QUESTION_MS = 60_000;

/**
 * **The one way the phone is asked where it is**, for `currentPosition` and the two rough fixes, so they
 * cannot drift on what a refusal is: the permission read, asked for only when it is not already held, then
 * a position, `known` first when the question may take one at hand. Answers the fix, or the refusal to
 * hand straight back; throws what the phone throws (`whyRejected`).
 *
 * **In a browser asking and finding are one question** (review of PR #208). `expo-location` asks for the
 * permission there by asking for a position and throwing it away, with no limit to the wait: a browser that
 * was allowed and could not find the phone never answered, and nothing after it ran. So a browser that has
 * not been asked yet, or cannot say, is asked once, for the position itself, with a limit of its own.
 */
async function askPhone({
  accuracy,
  limit,
  maximumAge,
  known,
  os = Platform.OS,
}: {
  accuracy: Location.Accuracy;
  limit: number;
  maximumAge: number;
  known?: () => Promise<Location.LocationObject | null>;
  os?: typeof Platform.OS;
}): Promise<Location.LocationObject | { found: false; reason: PositionRefusal }> {
  const standing = await locationPermission();
  const asksAsItFinds = os === 'web' && (standing === 'undetermined' || standing === 'unknown');
  if (standing !== 'granted' && !asksAsItFinds) {
    const permission = await requestLocationPermission();
    if (permission !== 'granted') return { found: false, reason: refusalFor(permission) };
  }
  const fix =
    (await known?.()) ??
    (await withTimeout(
      Location.getCurrentPositionAsync({ accuracy, ...forBrowser({ maximumAge, timeout: limit }, os) }),
      asksAsItFinds ? limit + QUESTION_MS : limit,
    ));
  return fix ?? { found: false, reason: 'timedOut' };
}

/** A browser says why in a number (`GeolocationPositionError`: 1 refused, 3 out of time); a phone's errors
 * carry no reason the diver could act on. */
function whyRejected(error: unknown): PositionRefusal {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === 1) return 'denied';
  return code === 3 ? 'timedOut' : 'failed';
}

/**
 * How old a cached position may be for the picker's *Near you* to use it, ten minutes. The list it draws
 * reaches 50 km, so where the phone was a few minutes ago is as good as where it is now, and
 * taking it spares the diver a receiver warm-up.
 */
export const ROUGH_POSITION_MAX_AGE_MS = 600_000;

/**
 * How long the row that asks waits for a fresh fix before saying so. Half of `POSITION_TIMEOUT_MS`: a
 * balanced fix comes from network and Wi-Fi in a second or two, so ten seconds with nothing is
 * a receiver that is not going to answer, not one still warming up.
 */
export const ROUGH_POSITION_TIMEOUT_MS = 10_000;

/**
 * **A position good enough to sort a list by — the looser sibling of `currentPosition`.**
 *
 * `currentPosition` exists to store a place's pin: it asks for `High` accuracy, waits twenty
 * seconds and refuses anything rougher than `COARSEST_USABLE_FIX_M`, because a stored pin
 * becomes a permanent one-metre claim. *Near you* stores nothing; it orders sites within 50 km,
 * so a fix good to a few kilometres is all it needs and refusing one as `imprecise` would
 * leave a diver on a ferry with a dead button. Hence a separate function rather than a flag
 * on that one: the two disagree on every parameter and on what a refusal is.
 *
 * **A recent last-known position is used and a fresh one is not requested** — the opposite of
 * `currentPosition`'s rule, for the opposite reason (see `ROUGH_POSITION_MAX_AGE_MS`).
 *
 * Like `currentPosition` it never throws, never resolves `imprecise`, and shares its
 * permission handling.
 */
export async function roughPosition(): Promise<PositionOutcome> {
  return roughFix(ROUGH_POSITION_MAX_AGE_MS, () => Location.getLastKnownPositionAsync({ maxAge: ROUGH_POSITION_MAX_AGE_MS }));
}

/**
 * **As rough, and never old: where the diver is now** (#159), for a map's *Show where I am*.
 *
 * `roughPosition` takes a position up to ten minutes old, which is right for a list that reaches 50 km
 * and wrong for a map that shows two: after ten minutes in a boat the map would open on where the diver
 * was, with the phone's live dot off its edge. Nothing is stored, so the rest is `roughPosition`'s: the
 * same accuracy, the same ten seconds, and no fix refused as `imprecise`.
 */
export async function freshRoughPosition(): Promise<PositionOutcome> {
  return roughFix(0);
}

/**
 * **What only a browser has to be told**: how old a position may be, and when to give up. `expo-location`
 * asks one for a position of any age and waits for ever (`maximumAge: Infinity`, ExpoLocation.web.js), and
 * a tab left open since the harbour answers with the harbour. On a phone `getLastKnownPositionAsync` holds
 * the same age. The library hands what it is given on to the browser, and types only what a phone reads.
 */
function forBrowser(
  options: { maximumAge: number; timeout?: number },
  os: typeof Platform.OS = Platform.OS,
): Location.LocationOptions {
  return os === 'web' ? (options as Location.LocationOptions) : {};
}

/** The rough fix itself: a position already at hand when `known` has one, else the receiver's. */
async function roughFix(maximumAge: number, known?: () => Promise<Location.LocationObject | null>): Promise<PositionOutcome> {
  try {
    const asked = await askPhone({ accuracy: Location.Accuracy.Balanced, limit: ROUGH_POSITION_TIMEOUT_MS, maximumAge, known });
    if ('found' in asked) return asked;
    const { latitude, longitude } = asked.coords;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return { found: false, reason: 'failed' };
    return { found: true, latitude, longitude };
  } catch (error) {
    return { found: false, reason: whyRejected(error) };
  }
}

/** How long the Map waits to learn where the diver is before it opens without knowing (#158). */
export const GRANTED_POSITION_TIMEOUT_MS = 2_000;

/**
 * **Where the diver is, if Ponor may already know** (#158) — what the Map tab opens around.
 *
 * `roughPosition` without its first step, and that step is the point: it asks, because the picker's
 * row that asks is a press, while opening a map, or the picker (#161), is a press about nothing to do
 * with location. So this reads the standing
 * permission and, on anything but `granted`, says null without touching the device. One sentence for
 * every way of not knowing: the map opens all the same, so there is nobody to tell a reason to.
 *
 * The wait covers the whole of it, the permission read included, since it is the map that waits.
 */
export async function grantedPosition(): Promise<{ latitude: number; longitude: number } | null> {
  const find = async () => {
    if ((await locationPermission()) !== 'granted') return null;
    const fix =
      (await Location.getLastKnownPositionAsync({ maxAge: ROUGH_POSITION_MAX_AGE_MS })) ??
      // Android would otherwise raise a dialog of its own, to turn on a better location.
      (await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
        mayShowUserSettingsDialog: false,
        ...forBrowser({ maximumAge: ROUGH_POSITION_MAX_AGE_MS }),
      }));
    const { latitude, longitude } = fix.coords;
    return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
  };
  try {
    return await withTimeout(find(), GRANTED_POSITION_TIMEOUT_MS);
  } catch {
    return null;
  }
}

/**
 * What a permission that is not `granted` means to a diver waiting for a pin.
 *
 * Written as an exhaustive mapping rather than an `if` chain so a sixth permission state
 * cannot arrive without a decision here — the `never` arm below fails the build rather than
 * quietly falling into `failed`.
 *
 * **`undetermined` maps to `denied`, and that is a judgement.** After a request has been made
 * it means the sheet was dismissed without an answer (a rotation on Android, a system-level
 * refusal to raise it), so the permission genuinely is not granted, and the `denied` sentence
 * — which names where the permission lives and invites another tap — is true of it. The
 * alternative, a sixth refusal for "you didn't answer", would say the same thing in more
 * words. **`unknown` does not map there**: a query that failed is not a diver who refused,
 * and telling someone to change a setting they have already set would send them somewhere
 * that cannot help.
 */
function refusalFor(permission: Exclude<LocationPermissionState, 'granted'>): PositionRefusal {
  switch (permission) {
    case 'servicesOff':
      return 'servicesOff';
    case 'denied':
    case 'undetermined':
      return 'denied';
    case 'unknown':
      return 'failed';
    default: {
      const unhandled: never = permission;
      return unhandled;
    }
  }
}

/*
 * `withTimeout` — the race that turns a fix that never comes into a `null` — lived here until
 * M2o, when `platform/geocode.ts` needed the identical thing for the identical reason: a call
 * into the device with no timeout of its own, made while a diver watches a control that has
 * gone quiet. It is `platform/withTimeout.ts` now, carrying the whole of its reasoning, and it
 * takes the wait as an argument rather than reading `POSITION_TIMEOUT_MS` itself — that
 * constant is this module's rule about a GPS receiver and says nothing about anybody else's
 * call.
 */
