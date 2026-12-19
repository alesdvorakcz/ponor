import { t } from '../i18n';
import { COARSEST_USABLE_FIX_M, type PositionRefusal } from '../platform/location';

/*
 * A module of its own rather than a function in `display.ts`, because of the import above:
 * `imprecise` needs `COARSEST_USABLE_FIX_M`, whose owner is `platform/location.ts`, and that module
 * loads `expo-location` the moment it is imported. `display.ts` is imported by nearly every file in
 * the app and imports nothing from `platform/`; this keeps it that way, and only the screens that
 * ask the device where it is — all of which already load `platform/location` — import this.
 */

/**
 * **What each way of failing to get a pin says to the diver** — one sentence per refusal, and a
 * `Record` over `POSITION_REFUSALS` so a refusal added to `platform/location.ts` cannot arrive without
 * one (§4.1's "derive, or tie at compile time"). A missing key is a build error; a missing sentence
 * would be a control that did nothing.
 *
 * **One control asks this question since #162**: the placing page's *Show where I am* (the create page's
 * own *Use current position* went in #162, and the dive form's GPS row (M2l) before it in #39),
 * which is why this is a module of its own rather than a page's. It calls `currentPosition`, the
 * request for a pin that will be stored, so *"too rough to pin a dive site"* is the true reason. (The
 * picker asks a different question — `roughPosition`, for a list, from its row that asks, or
 * `grantedPosition` as it opens when access is already granted — and words its refusals for a list.)
 *
 * **That a denial says something at all is the load-bearing part** (§10's "a local save failure is
 * shown to the diver", applied to the one other thing on these screens that can fail without the
 * diver having done anything wrong). iOS raises its permission sheet **once ever**: a diver who
 * declines it and later wants a pin gets no sheet on the second tap, so without a sentence the
 * control would simply stop working, silently and permanently. That is the dead-control shape §0.6
 * has already recorded three times — the hidden pull-down search, the invisible clear target over
 * the word "carried", the form with no visible way out — and each was found by using the app rather
 * than by a test.
 *
 * So `denied` names the place the switch is and invites the next tap, which is the half a sentence
 * alone would not have: the control goes on asking every time it is pressed
 * (`platform/locationPermission.ts` caches nothing), so a diver who goes to Settings and comes back
 * gets a pin without reopening the screen. **§3's Settings screen is where this stops being a
 * sentence and becomes a control** (the owner's call, M2l): a location row there shows the standing
 * permission and offers the way into the device's own Settings app. It is a separate task, and
 * `locationPermission()` — which reads the state without ever raising a prompt — is the surface it
 * will read.
 *
 * `imprecise` names the threshold rather than what the fix actually reported, because the figure
 * comes from the one place that owns it (`COARSEST_USABLE_FIX_M`) rather than being retyped here,
 * and because what the diver can act on is the standard, not the miss.
 *
 * §1 binds every one of these: they are text under a control, never a blocked save. A diver who
 * cannot get a pin logs the dive — or makes the site — without one.
 *
 * **A browser has no Settings** (#161): there `denied` names the page's permission in the browser,
 * which is where the switch is, as the maps' sentence below does. The browser's sentence is the
 * same key's, from `i18n/browser.ts` (#140), so nothing here branches on the platform.
 */
const POSITION_REFUSAL_SENTENCES: Record<PositionRefusal, () => string> = {
  servicesOff: () => t('form.positionServicesOff'),
  denied: () => t('form.positionDenied'),
  timedOut: () => t('form.positionTimedOut'),
  // The threshold reaches the sentence as a value rather than as a template literal, so
  // `COARSEST_USABLE_FIX_M` is still the one place that owns the figure and the comma a Czech
  // reader expects still comes from `figure` (src/i18n).
  imprecise: () => t('form.positionImprecise', { metres: COARSEST_USABLE_FIX_M }),
  failed: () => t('form.positionFailed'),
};

/** The sentence for one refusal, in the language the app is in now. */
export function positionRefusalSentence(reason: PositionRefusal): string {
  return POSITION_REFUSAL_SENTENCES[reason]();
}

/**
 * **What a refused rough fix says** — worded for a list rather than for a pin that is stored
 * (*Near me*'s until #161, whose row that asks now has its own lines), and since #30 the words of
 * the maps that ask for that fix (the picker's map and the placing screen's as they open, and since #159
 * *Show where I am* on the Map tab and the picker's map). A timeout and a failure ask the same of the diver, so they share a sentence;
 * `roughPosition` never answers `imprecise`, and it would mean the same if it did.
 *
 * **A browser has no Settings to send the diver to** (#161): there the switch is the page's own
 * permission in the browser, so `denied` names that instead — as the picker's *Near you* row does.
 * Both browser sentences come from `i18n/browser.ts` under the phone's keys (#140).
 */
export function roughPositionRefusalSentence(reason: PositionRefusal): string {
  switch (reason) {
    case 'denied':
      return t('picker.locationDenied');
    case 'servicesOff':
      return t('picker.locationServicesOff');
    case 'timedOut':
    case 'imprecise':
    case 'failed':
      return t('picker.locationFailed');
  }
}
