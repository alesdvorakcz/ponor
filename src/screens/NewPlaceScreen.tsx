import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Keyboard, Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '../components/ActionButton';
import { ConfirmSheet } from '../components/ConfirmSheet';
import { FormPage } from '../components/FormPage';
import { FormGroup } from '../components/FormGroup';
import { OptionChips } from '../components/OptionChips';
import { RowMark } from '../components/RowMark';
import { symbolName, type PlatformSymbol } from '../components/symbolName';
import { TokenChips } from '../components/TokenChips';
import { WalkField } from '../components/WalkField';
import { drawnIcon } from '../components/ConditionIcon';
import { addCenter, addSite, editCenter, editSite, findSiteTwins, type KnownAddressCountry, type KnownCountry, type SiteTwin } from '../cloud/addToCatalogue';
import { useAuthSession } from '../cloud/useAuthSession';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { db } from '../db/client';
import { saveOwnChanges } from '../db/placeVersions';
import { queueSuggestion } from '../db/suggestionQueue';
import { usePlaceRow } from '../db/usePlaceRow';
import { usePlaceVersion } from '../db/usePlaceVersion';
import { useSuspended } from '../db/useSuspended';
import { useTrusted } from '../db/useTrusted';
import { useUnitSystem } from '../db/useUnitSystem';
import { toFormNumber } from '../domain/diveFormSchema';
import { distanceKm } from '../domain/geo';
import { type MapPoint } from '../domain/mapSites';
import { type OwnField, type OwnFieldState } from '../domain/ownVersion';
import { type PlaceKind } from '../domain/placePicker';
import { SUPPORT_EMAIL } from '../domain/support';
import { asksForPosition, canSave, sharingLine, suggestLine, type SharingChoice } from '../domain/placeSharing';
import { placeStateOf, type PlaceState } from '../domain/placeState';
import { ALT_NAMES_MAX, capText, DESCRIPTION_CAP, ONE_LINE_CAP } from '../domain/catalogueCaps';
import { cleanAltNames } from '../domain/search';
import { fieldsUnlike, markSuggestionSent, suggestionFields } from '../domain/suggestion';
import { isOcean, salinityFor, type InheritedValues } from '../domain/siteDefaults';
import {
  AGENCY_VALUES,
  ENTRY_VALUES,
  SALINITY_VALUES,
  SERVICE_VALUES,
  SITE_TYPE_VALUES,
  SUITABLE_FOR_VALUES,
  WATER_BODY_VALUES,
  ACTIVE_CATALOGUE_STATUS,
  type Agency,
  type DiveCenter,
  type DiveSite,
  type Entry,
  type Salinity,
  type Service,
  type SiteType,
  type SuitableFor,
  type WaterBody,
} from '../domain/types';
import {
  formatAltitude,
  formatCoordinates,
  formatDepth,
  formatPlaceToken,
  formatPlaceTokens,
  formatSalinity,
  formatSiteTwinMeta,
  formatSuitableFor,
  formatWaterBody,
  METADATA_SEPARATOR,
  NO_FIGURE,
} from '../format/display';
import { displayNumber, displayValueFor, parseAltitudeMetres, storedValueFor, unitLabel } from '../format/units';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { t, useT } from '../i18n';
import { backToPlace, backToPlaces } from '../navigation/leaveScreen';
import { completePlacePick, depthParam, placePickSettled, firstParam, placePickRequest, pointFromParams, type PlacePick } from '../navigation/placePick';
import { openPositionPicker } from '../navigation/positionPick';
import { countryFor, countryForAddress } from '../platform/geocode';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenTopInset, type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';

/** *Set position*'s glyph (#162): the map page's pin, which is where a press goes — monochrome,
 * through `symbolName` like every other in the app. Exported so `symbolName.test.tsx` can pin its
 * Android and web names. */
export const SET_POSITION_GLYPH: PlatformSymbol = { ios: 'mappin.and.ellipse', android: 'pin_drop' };

/** *from this dive* while a value is still the one the dive handed the page; nothing once it is not. */
function fromDive<T>(value: T | null, dives: T | null | undefined): string | undefined {
  return value !== null && value === dives ? t('newPlace.fromThisDive') : undefined;
}

/**
 * The entry row's caption. A site's entry is a set (#31), so its row says *any that apply*, as
 * *Site type* does — except while the set is still exactly what the dive handed the page, when it
 * says *from this dive*, as the other three do. One slot, and the mark wins while it holds: it is
 * the one that can stop being true, and pressing a second way in shows what the row is.
 */
function entryCaption(value: readonly Entry[], dives: readonly Entry[] | undefined): string {
  const handed = dives !== undefined && dives.length > 0 && dives.length === value.length && dives.every((way) => value.includes(way));
  return t(handed ? 'newPlace.fromThisDive' : 'newPlace.anyThatApply');
}

/** A typed line as the row stores it: trimmed, held to its cap (#59), and `null` once nothing is
 * left (§1: a sparse row is normal). */
function textOrNull(text: string, cap: number): string | null {
  // Trimmed again after the cut, which can land just after a space.
  const kept = capText(text.trim(), cap).trimEnd();
  return kept === '' ? null : kept;
}

/** One of a site's other names, as the walk knows it. */
const altNameField = (index: number) => `altNames.${index}`;

/**
 * How near a point handed back from the map page must be to the one it opened on to be that same
 * point, in metres (ruling R4, final review of #162): the map reports its centre with float drift,
 * and a diver who moved the map has moved it by far more than this.
 */
const UNMOVED_M = 1;

/**
 * The page's text fields by name, top to bottom, for the arrows over the keys and the return key
 * (#154, `FocusChain`). A field that is not on the page, or is folded away, is stepped over.
 */
const SITE_FIELDS = [
  'note',
  'name',
  'description',
  'depth',
  'altitude',
  'wreckName',
  'wreckYear',
  ...Array.from({ length: ALT_NAMES_MAX }, (_, index) => altNameField(index)),
];
const CENTRE_FIELDS = ['note', 'name', 'address', 'description', 'website', 'phone', 'email', 'openingHours'];

/**
 * A centre's address, phone and email are the shop's, published to every diver — never the
 * diver's own. Saying nothing does not keep the diver's out (Android's Autofill picks a field by its
 * input type), so each of the three opts out in so many words (`FormField`). The keyboard's own
 * suggestions are the keyboard's.
 */
const NOT_THE_DIVERS = { textContentType: 'none', autoComplete: 'off', importantForAutofill: 'no' } as const;

/** The page's four groups (#31) — a site's two, then a centre's two. */
type PlaceGroup = 'site' | 'otherNames' | 'contact' | 'services';

/**
 * §2.3's answer, worded by how the match relates to the site being made (`match.relation`,
 * `twinRelation`'s — the page folds no name itself): the same name is not a question (*“Lom
 * Leštinka” is already a site.*), nor is another name for it (#31: *“Kamena vrata” is another name
 * for Stone Gate.*); anything else is *Did you mean …?* — and when the server says the guess came
 * through one of the site's other names (`match.alsoCalled`), it names that one too, so *Kamena
 * vrat* typed reads *Did you mean “Stone Gate” (also called Kamena vrata)?* (the owner's call,
 * 2026-11-17). Each is the one tap that opens the existing row.
 */
function matchSentence(match: SiteTwin): string {
  switch (match.relation.kind) {
    case 'sameName':
      return t('newPlace.sameName', { name: match.value });
    case 'otherName':
      return t('newPlace.otherName', { alias: match.relation.alias, name: match.relation.name });
    case 'similar':
      return match.alsoCalled === null
        ? t('form.didYouMean', { name: match.value })
        : t('newPlace.didYouMeanAlsoCalled', { name: match.value, alias: match.alsoCalled });
  }
}

/**
 * A near-match's own page, opened over this one with the form's token as `pick`, so the page can
 * offer *Use this site* (`DiveSiteScreen`), and one screen deeper than this one (`depth`), so its pick
 * closes this page as well. Checked by typed routes.
 */
function twinHref(id: string, token: string, depth: number): Href {
  return { pathname: '/site/[id]', params: { id, pick: token, depth: String(depth) } };
}

/**
 * **New dive site / New dive centre** (`/site/new`, `/center/new`; issue #19) — pushed from the
 * picker's *Create “…”* row with the form's token and the typed name. The site-picker design's
 * *Creating* is the description this follows.
 *
 * ── What a new row starts with ────────────────────────────────────────────────────────────
 *
 * The typed name; for a site, the dive's water body, salinity and entry, each marked *from this
 * dive* until the diver changes it — the salinity following its water body (#53): not drawn for the
 * ocean, and *from the water body* when the rule chose it (§2.3: a site inherits them, never
 * `max_depth_m`) — the entry as a set holding the dive's one way in, since a site's entry is every
 * way it offers (#31), so the diver adds the others rather than replacing it; for a centre, the
 * name alone. **The position starts empty** — a dive has carried none of its own since #39, its
 * place being its site — **or on the map's pin**, when the page was opened from one on the picker's
 * map (#30). **It is only ever set on the map page** (#162): with none, the page draws one card,
 * *Set position* (*on the map, where you are or anywhere*); with one, a plain *Position* row with
 * the coordinates, like *Country* under it; either opens the map page (`openPositionPicker`), on
 * the pin when there is one. The page itself never asks the phone where it is: the map page does,
 * and only when the diver presses *Show where I am* there. With the point, the map page hands back
 * the phone's altitude when the pin was set on the phone's own position, and a site offers it under
 * *Altitude* — never written without a tap (#31). *Country* is `countryFor`'s answer for the
 * position on screen, for the diver to read — and, once it has come back, the one stored: Save hands
 * it to `addSite`/`addCenter` with the point it is for, so the geocoder is asked once. Saved before
 * it answers, the row's country is theirs to derive from the row's own pin, as it always was.
 *
 * ── What else a place says (issue #31, the canvas's round 3) ──────────────────────────────
 *
 * The **description** is an ordinary row straight under the name — and, for a centre, under its
 * **address**, which sits directly under the name — because it is what a diver opens a place to
 * learn; it is public, and the row says so (*everyone can read it*). The rest sit in §2.2's
 * collapsed groups below *Country*: a site's *The site* (the dive's three, then its types, the
 * level it suits, its own depth, and a wreck's name and year only while *Wreck* is a type) and
 * *Other names*; a centre's *Contact* (its website among them) and *Services*. Each closed group
 * says what it holds. **A group opens when it holds a value** — no data, closed; data carried,
 * open — which on a page that starts empty means *The site* when the dive handed it water or an
 * entry; the header has it from there. Unlike the dive form's, these are not remembered: the page
 * is opened per place, and nothing about one place says how the next is filled. A closed group
 * still saves what it holds.
 *
 * ── Saving, once ──────────────────────────────────────────────────────────────────────────
 *
 * **A shared place with no position asks first** (#162, the owner's call — it replaced #54's quiet Save
 * and the ink line under the chips that said why, which a diver who had not scrolled to the chips never
 * read). Save is live as soon as there is a name, and a press with *Everyone* and no position
 * (`asksForPosition`) writes nothing, runs no near-match check and opens `ConfirmSheet`: the line on why,
 * then *Set position* — the map page, exactly as the position's own card opens it; back on the form the point is
 * shown and nothing is saved until Save is pressed again — and *Save for me only*: the chips turn to
 * *Only me* and the same save runs at once with that choice handed in (`save('onlyMe')`), so it does
 * not wait for a re-render, and on Edit of a private place that is its starting choice, so no status is
 * restated. *Cancel*, the scrim and Android's back leave the form untouched. The sheet is modal, so
 * `inFlight` is not taken while it is open and a closed sheet leaves the page as it was. The keyboard is
 * put away as it opens, and the sheet stands beside the page rather than in its footer, which the
 * keyboard moves (`FormPage`). A guest (no chips), a suspended diver (*Only me* forced, #57) and the
 * Suggest page (no such rule) are never asked.
 *
 * A site asks §2.3's question first (`findSiteTwins`, with the other names as Save will write them —
 * #31's check runs both ways); its matches stand above the button, each worded by how it relates,
 * with its country and how far it is from the position on screen, and the button becomes *Save as a new
 * site anyway*. **A tap on a match opens that site's own page** (owner's call on PR #35: *"so he can
 * check if it's really a duplicate"*), whose *Use this site* picks it through the same
 * `completePlacePick` and closes all three pages; `‹ Back` there returns here exactly as it was left. A centre
 * saves straight away. The row is then written, handed to the form two screens down and both pages
 * close (`completePlacePick(…, 2)`, or the `depth` the opener passed) — or, for a token the registry lost to a reload, the row is
 * written and this page just goes back. A failed write says so and changes nothing on the dive.
 *
 * Three refs keep each press to one outcome (Review Focus 1, 2): `inFlight` shuts Save from the
 * moment it is pressed — before any re-render could disable it — until a question or a failure hands
 * it back; `leaving` lets exactly one way off happen (`‹ Back`, opening a match, or a save that went
 * through) and is released when the page is focused again, since a match's page comes back here, as
 * the picker releases its own for *Create*; `alive` drops any answer that lands after the page has
 * closed. A write already out when
 * the page closes still makes its row — it is the diver's own place, and the picker underneath lists
 * it — but nothing reaches the form.
 *
 * **What is saved is what is on screen.** Every field, chip and *+ Add a name*, and the way to the
 * map page, are held still from Save until the question or the failure hands them back, so nothing
 * typed or placed meanwhile is left out of the row. A new position, or an other name changed,
 * forgets a standing question, as a new name does: the question was asked about the old one.
 * A blank row is saved as `null`; a site depth is typed in the diver's units and stored in metres;
 * a wreck's name and year are saved only while *Wreck* is a type (and kept on the page should it
 * be chosen again); other names are saved clean (`cleanAltNames`).
 */
export default function NewPlaceScreen({ kind, mode = 'new', id }: { kind: PlaceKind; mode?: 'new' | 'edit' | 'suggest'; id?: string }) {
  return mode === 'new' ? <PlaceForm kind={kind} mode="new" /> : <PlaceGate kind={kind} mode={mode} id={id ?? null} />;
}

/** The states a diver can still edit: their own place while it is in review, private, or declined. */
const EDITABLE: readonly PlaceState[] = ['inReview', 'onlyYours', 'notAdded'];

/**
 * **The gate of the two pages that open on an existing place** (#54). The route is reachable by URL,
 * so the page decides for itself whether it is a form. *Edit*: only the viewer's own place that is in
 * review, only theirs, or not added. *Suggest a correction*: only a live public place — for a
 * signed-in diver and, since #55, a guest too (strip 6), once the session has said which of the two
 * this is, since the form differs. Anything else — someone else's place in review, a missing or
 * tombstoned one — is *not found* too, never a writable form, and a read that has not answered yet
 * says nothing (§10), as `DiveSiteScreen` does.
 *
 * **Which row each opens on** (#55): *Suggest* on the place as the diver sees it (`usePlaceRow`, their
 * version laid over), with the place as held beside it (`usePlaceVersion`) for what is public and
 * which fields are theirs. *Edit* on the place **as held** — it writes the place itself, and the
 * overlay is for reading, never writing, so a version can never be saved into the place by Edit.
 */
function PlaceGate({ kind, mode, id }: { kind: PlaceKind; mode: 'edit' | 'suggest'; id: string | null }) {
  useT();
  const styles = useStyles(resolveScheme(useColorScheme()));
  const insets = useSafeAreaInsets();
  const viewer = usePlaceViewer();
  const { resolved: authResolved } = useAuthSession();
  const seen = usePlaceRow(kind, id);
  const { publicPlace: held, states, resolved: heldResolved } = usePlaceVersion(kind, id);
  const resolved = seen.resolved && heldResolved;
  const place = mode === 'edit' ? held : seen.place;
  // Read off the row as held: the overlay lays fields over it, never its status or its maker.
  const state = held === null ? null : placeStateOf(held, viewer);
  const allowed =
    resolved &&
    place !== null &&
    held !== null &&
    state !== null &&
    (mode === 'edit' ? EDITABLE.includes(state) : authResolved && state === 'public' && held.status === ACTIVE_CATALOGUE_STATUS);
  if (allowed) return <PlaceForm kind={kind} mode={mode} place={place} placeState={state} publicPlace={held} ownStates={states} />;
  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <Pressable style={pressedStyle(styles, 'dim', styles.newPlaceBack)} onPress={() => backToPlace(kind, id)} accessibilityRole="button" accessibilityLabel={t('back.anyLabel')}>
        <Text style={styles.newPlaceBackLabel}>{t('back.any')}</Text>
      </Pressable>
      <View style={styles.centerFill}>{resolved && authResolved && <Text style={styles.messageText}>{t(kind === 'site' ? 'site.notFound' : 'centre.notFound')}</Text>}</View>
    </View>
  );
}

function PlaceForm({
  kind,
  mode,
  place: livePlace = null,
  placeState = null,
  publicPlace: livePublicPlace = null,
  ownStates: liveOwnStates = NO_OWN_STATES,
}: {
  kind: PlaceKind;
  mode: 'new' | 'edit' | 'suggest';
  /** Edit and Suggest: the row the fields start from — as held for Edit, as the diver sees it for Suggest. */
  place?: DiveSite | DiveCenter | null;
  /** Edit: its state, which the chips and the line under them start from. */
  placeState?: PlaceState | null;
  /** Suggest (#55): the place as held — what the diver's version is saved against and a suggestion sent by. */
  publicPlace?: DiveSite | DiveCenter | null;
  /** Suggest (#55): which fields are the diver's, for the line under a field they leave as it is. */
  ownStates?: ReadonlyMap<OwnField, OwnFieldState>;
}) {
  // The row as the page opened on it, once: `usePlaceRow` is live, so a pull during the visit must not
  // move what the fields, the *was* lines and a suggestion are measured against. The place as held and
  // the fields' states with it, so a line under a field speaks of the value the field shows.
  const [place] = useState(livePlace);
  const [publicPlace] = useState(livePublicPlace);
  const [ownStates] = useState(liveOwnStates);
  const editing = mode === 'edit';
  const suggesting = mode === 'suggest';
  // Edit and Suggest both open on an existing row: seeded from it, no hand-back to answer.
  const existing = place !== null;
  // The row's own fields, by kind — `place` is a site exactly when `kind` is `site`.
  const siteRow = kind === 'site' ? (place as DiveSite | null) : null;
  const centreRow = kind === 'center' ? (place as DiveCenter | null) : null;
  // The subscription that repaints this screen when the diver changes the language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const { session, resolved } = useAuthSession();
  const units = useUnitSystem();
  const params = useLocalSearchParams<{
    token?: string | string[];
    name?: string | string[];
    latitude?: string | string[];
    longitude?: string | string[];
    depth?: string | string[];
  }>();
  const token = firstParam(params.token) ?? '';
  // How many screens this page closes to reach the form: two from the picker, three from the map's
  // card — the opener says so. Its near-match's page is one deeper.
  const pickDepth = depthParam(params.depth, 2);
  // Read once, as the picker reads it: completing forgets the token.
  // Edit answers no pick: the page is opened from the place's own page.
  const [request] = useState(() => (existing ? null : placePickRequest(token)));
  const dive = request?.dive ?? null;

  // Held to the field's cap (#59): the picker's search takes any length, and `maxLength` cuts no
  // value it is handed, only what is typed.
  const [name, setName] = useState(() => capText(place?.name ?? firstParam(params.name) ?? '', ONE_LINE_CAP));
  // Empty until the diver sets one on the map page: a dive hands no position over since #39. Opened
  // from a pin on the picker's map (#30), it starts on that point — one the diver chose, never the
  // phone's unasked.
  const [openedAt] = useState(() =>
    place?.latitude != null && place.longitude != null
      ? { latitude: place.latitude, longitude: place.longitude }
      : pointFromParams(firstParam(params.latitude), firstParam(params.longitude)),
  );
  const [position, setPosition] = useState<MapPoint | null>(openedAt);
  // **The water body sets the salinity** (#53), here as on the dive form: the dive's own pair
  // when it handed one over, salt for the ocean, and otherwise fresh *from the water body*.
  const handed: InheritedValues = { waterBody: dive?.waterBody ?? null, salinity: dive?.salinity ?? null };
  // An edited site starts from its own salinity: nothing is inherited, so none is *from the water body*.
  const [startingSalinity] = useState(() =>
    siteRow !== null
      ? { value: siteRow.salinity, source: null }
      : salinityFor({ waterBody: dive?.waterBody ?? null, typed: undefined, site: null, inherited: handed }),
  );
  const [salinity, setSalinity] = useState<Salinity | null>(startingSalinity.value as Salinity | null);
  const [salinityFromWaterBody, setSalinityFromWaterBody] = useState(startingSalinity.source === 'waterBody');
  const [waterBody, setWaterBody] = useState<WaterBody | null>(siteRow?.waterBody ?? dive?.waterBody ?? null);
  // A set (#31): every way in the site offers, seeded with the dive's one (`siteFactsFrom`).
  const [entry, setEntry] = useState<Entry[]>(siteRow?.entry ?? dive?.entry ?? []);
  const [description, setDescription] = useState(place?.description ?? '');
  // A site's facts beyond the dive's three.
  const [siteTypes, setSiteTypes] = useState<SiteType[]>(siteRow?.siteTypes ?? []);
  const [suitableFor, setSuitableFor] = useState<SuitableFor | null>(siteRow?.suitableFor ?? null);
  const [depth, setDepth] = useState(() => {
    const shown = displayValueFor('depth', siteRow?.maxDepthM ?? null, units);
    return shown === null ? '' : String(shown);
  });
  // Typed in the diver's units, or filled from the GPS offer below; stored as whole metres.
  const [seededAltitude] = useState(() =>
    siteRow?.altitudeM == null ? '' : String(displayNumber('altitude', siteRow.altitudeM, units)),
  );
  const [altitude, setAltitude] = useState(seededAltitude);
  // The phone's altitude in metres, as the map page handed it back with the point (#162), offered
  // under the row until tapped — never written into it unasked (the owner's call: a diver often logs
  // a dive somewhere else than the site). Null for a point that came back without one — a pin away
  // from the phone, or a fix that carried none (always on Android) — and before any.
  const [altitudeOffer, setAltitudeOffer] = useState<number | null>(null);
  const [wreckName, setWreckName] = useState(siteRow?.wreckName ?? '');
  const [wreckYear, setWreckYear] = useState(siteRow?.wreckSunkYear == null ? '' : String(siteRow.wreckSunkYear));
  // One empty row to type into; *+ Add a name* appends another. Rows are never removed or
  // reordered — a blank one is simply not saved — so a row's index is its identity.
  const [altNames, setAltNames] = useState<string[]>(siteRow !== null && siteRow.altNames.length > 0 ? [...siteRow.altNames] : ['']);
  // A centre's.
  const [address, setAddress] = useState(centreRow?.address ?? '');
  const [website, setWebsite] = useState(centreRow?.website ?? '');
  const [phone, setPhone] = useState(centreRow?.phone ?? '');
  const [email, setEmail] = useState(centreRow?.email ?? '');
  const [openingHours, setOpeningHours] = useState(centreRow?.openingHours ?? '');
  const [services, setServices] = useState<Service[]>(centreRow?.services ?? []);
  const [agencies, setAgencies] = useState<Agency[]>(centreRow?.agencies ?? []);
  // §2.2: open exactly when the group holds a value, decided as the page opens. Everything starts
  // empty but what the dive handed *The site*, so that is the one group that can open.
  const [opened, setOpened] = useState<Record<PlaceGroup, boolean>>(() => ({
    site:
      salinity !== null ||
      waterBody !== null ||
      entry.length > 0 ||
      siteTypes.length > 0 ||
      suitableFor !== null ||
      depth !== '' ||
      altitude !== '' ||
      wreckName !== '' ||
      wreckYear !== '',
    otherNames: siteRow !== null && siteRow.altNames.length > 0,
    contact: [website, phone, email, openingHours].some((text) => text !== ''),
    services: services.length > 0 || agencies.length > 0,
  }));
  const [saving, setSaving] = useState(false);
  // Save's question about a shared place with no position (#162): the sheet is open.
  const [askOpen, setAskOpen] = useState(false);
  // §2.3's near-matches once the check has found some; their presence is also "the diver has been
  // asked", which is what makes the next press mean *anyway*.
  const [matches, setMatches] = useState<readonly SiteTwin[]>([]);
  const [failed, setFailed] = useState(false);
  // The Suggest page's *Everyone* save that kept the diver's version but could not queue the suggestion
  // (R18): its own line in the failure's place, since "nothing has changed" would be false.
  const [savedNotQueued, setSavedNotQueued] = useState(false);

  const alive = useRef(true);
  const leaving = useRef(false);
  const inFlight = useRef(false);
  // Which press of Save counts, and whether it has got as far as the row.
  const attempt = useRef(0);
  const writing = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // A match's page and the map page are the ways off that come back: `‹ Back` or *Use this position*
  // there returns to this page as it was.
  useFocusEffect(
    useCallback(() => {
      leaving.current = false;
    }, []),
  );

  // *Country*, for whatever position is on screen. An answer is kept with the point it is for, so one
  // about a position since replaced is never shown, and the cleanup drops one landing after the page
  // has closed.
  const latitude = position?.latitude ?? null;
  const longitude = position?.longitude ?? null;
  // Edit starts from the row's own country for its own position, so an unanswered geocode (no
  // signal) never replaces it with nothing; moving the pin asks again.
  const [looked, setLooked] = useState<KnownCountry | null>(() =>
    existing && openedAt !== null ? { ...openedAt, country: place.country ?? null } : null,
  );
  useEffect(() => {
    if (latitude === null || longitude === null) return;
    // The edited row's own point is answered already (above).
    if (existing && place?.latitude === latitude && place?.longitude === longitude) return;
    let current = true;
    void countryFor(latitude, longitude).then((country) => {
      if (current) setLooked({ latitude, longitude, country });
    });
    return () => {
      current = false;
    };
  }, [latitude, longitude, existing, place]);
  // The answer for the position on screen, or none while that position has not been answered for:
  // what the *Country* row reads, and what Save hands on.
  const shown = looked !== null && looked.latitude === latitude && looked.longitude === longitude ? looked : null;
  const pinCountry = shown?.country ?? null;

  // A centre's *Country* when it has an address and no pin (issue #31): asked as the diver leaves the
  // Address box, kept with the address it is for, and current only while that is still the box's
  // text. Never for a site, never while there is a position (the pin's answer wins), and the page
  // closing drops an answer still out (`alive`).
  const trimmedAddress = address.trim();
  // Edit: a centre with an address and no pin starts from the row's own country for that address.
  const [addressLooked, setAddressLooked] = useState<KnownAddressCountry | null>(() =>
    existing && centreRow !== null && openedAt === null && trimmedAddress !== '' ? { address: trimmedAddress, country: centreRow.country ?? null } : null,
  );
  const addressAsked = useRef<string | null>(addressLooked?.address ?? null);
  // The lookup still out, so Save waits for it rather than asking a second time.
  const addressPending = useRef<{ address: string; answer: Promise<string | null> } | null>(null);
  const askAddress = () => {
    if (kind !== 'center' || latitude !== null || trimmedAddress === '' || addressAsked.current === trimmedAddress) return;
    const asked = trimmedAddress;
    addressAsked.current = asked;
    const pending = countryForAddress(asked);
    addressPending.current = { address: asked, answer: pending };
    void pending.then((answer) => {
      if (alive.current && addressAsked.current === asked) setAddressLooked({ address: asked, country: answer });
    });
  };
  const fromAddress = kind === 'center' && addressLooked !== null && addressLooked.address === trimmedAddress ? addressLooked : null;
  const country = latitude !== null ? pinCountry : (fromAddress?.country ?? null);
  const countryFromAddress = latitude === null && fromAddress?.country != null;

  const trimmed = capText(name.trim(), ONE_LINE_CAP).trimEnd();
  const guest = resolved && session === null;
  // Who sees it (#54): only a signed-in diver has the choice, *Everyone* by default. A guest has none
  // and shares nothing — their place is private until they sign in and share it from its page. While
  // the session resolves nobody knows which of the two this is, so Save waits (`unavailable`).
  const diver = resolved && session !== null;
  const trusted = useTrusted();
  // New: *Everyone*. Edit: what the place is now — in review is shared; private (declined or not) is not.
  const startingChoice: SharingChoice = editing && placeState !== 'inReview' ? 'onlyMe' : 'everyone';
  const [picked, setPicked] = useState<SharingChoice>(startingChoice);
  // Sharing off for the account (#57): the server keeps whatever they share to themselves, so the form
  // shows *Only me* — read, not stored, so a form opened on an *Everyone* wish, and a suspension that
  // arrives while it is open, can never save one.
  const suspended = useSuspended();
  const choice: SharingChoice = suspended ? 'onlyMe' : picked;
  // The create page's chips: a suggestion has its own (below), about the diver's changes.
  const sharing: SharingChoice | null = diver && !suggesting ? choice : null;
  // **Who sees the changes** (#55, strip 1 A): a signed-in diver chooses, *Everyone* to begin with; a
  // guest has no choice (strip 6) — their changes stay theirs, on this phone, as *Only me*'s do.
  const everyone = suggesting && diver && choice === 'everyone';
  const wreck = siteTypes.includes('wreck');

  // The note of a suggestion (`changed`, below, is the rest of it).
  const [note, setNote] = useState('');
  /**
   * Everything the page takes, as one value to hold against what it opened with: the picker's name, a
   * pin from the map and the dive's water are on the page already then, and none of them is the diver's
   * work here. An empty row for another name holds nothing, and who sees a place is a change only to a
   * place that exists.
   */
  const written = JSON.stringify([
    name,
    position,
    [salinity, waterBody, entry, siteTypes, suitableFor, depth, altitude, wreckName, wreckYear],
    altNames.filter((other) => other.trim() !== ''),
    [address, website, phone, email, openingHours, services, agencies],
    description,
    note,
    editing ? picked : null,
  ]);
  const [openedWith] = useState(written);
  const dirty = written !== openedWith;
  const leaveFreely = useDiscardGuard({
    dirty,
    subject: kind,
    editing: editing || suggesting,
    // A save still waiting for its check or its lookup is taken back, and Save can be pressed again; one
    // that is writing cannot be, and closes the page under the question.
    onAsk: () => {
      if (!inFlight.current || writing.current) return;
      attempt.current += 1;
      release();
    },
    // Only where there was a pick to answer when the page opened: Edit and Suggest have none, and a
    // token can have been settled before, by a picker that closed (a browser's Forward opens both again).
    decided: () => request !== null && placePickSettled(token),
  });

  const groupProps = (group: PlaceGroup) => ({
    expanded: opened[group],
    onToggle: (expanded: boolean) => setOpened((current) => ({ ...current, [group]: expanded })),
    scheme,
  });
  // A year, never a figure that only starts like one: digits only, four at most (the server casts
  // the column to `integer`).
  const takeYear = (text: string) => setWreckYear(text.replace(/\D/g, '').slice(0, 4));
  const retypeAltName = (index: number, text: string) => {
    setAltNames((current) => current.map((kept, at) => (at === index ? text : kept)));
    // A standing question was asked with the other names that were on the page (#31: both ways).
    setMatches([]);
  };
  const addAltName = () => setAltNames((current) => [...current, '']);

  // The offer as the field would take it — the whole figure in the diver's unit — and as the pill
  // says it, with the unit. Shown while it would change what Save writes: not while the field
  // already holds that value, typed or tapped.
  const offeredFigure = altitudeOffer === null ? null : String(displayNumber('altitude', altitudeOffer, units));
  const offeredText = altitudeOffer === null ? null : formatAltitude(altitudeOffer, units);
  const offerLabel = offeredText === null ? null : t('newPlace.useGpsAltitude', { value: offeredText });
  const offering =
    kind === 'site' &&
    offeredFigure !== null &&
    parseAltitudeMetres(altitude, units) !== parseAltitudeMetres(offeredFigure, units);
  // A tap fills the row and the offer goes. Not while a save is out: what is saved is what is on screen.
  const takeAltitudeOffer = () => {
    if (inFlight.current || offeredFigure === null) return;
    setAltitude(offeredFigure);
    setAltitudeOffer(null);
  };

  /**
   * The first way off the page wins; every later one is a no-op. A second delivery would already be
   * nothing (the registry settles a token once), but `‹ Back` is plain navigation: a second one
   * would leave the picker too, and a save landing after it would close two screens from a stack
   * that has already lost one.
   */
  const leave = (go: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    go();
  };
  // The plain way out: the page underneath, or, when a browser's reload left none (#177), the page this
  // one belongs under — the place it is about, or the directory a new one joins.
  const goBack = () => (place === null ? backToPlaces(kind) : backToPlace(kind, place.id));
  // Back to the form with the place, closing this page and the picker — or, with no request left
  // to answer (Review Focus 3), just this page.
  const deliver = (pick: PlacePick) =>
    leave(() => {
      leaveFreely();
      if (request === null) goBack();
      else completePlacePick(token, pick, pickDepth);
    });
  // With something written the diver is asked first, and the page has to be the same page if the
  // answer is no: so it is not claimed here.
  const back = () => {
    if (leaving.current) return;
    if (dirty) goBack();
    else leave(goBack);
  };

  const release = () => {
    inFlight.current = false;
    writing.current = false;
    setSaving(false);
  };

  const rename = (text: string) => {
    setName(text);
    // A question, or a failure, was about the name that was in the box.
    setMatches([]);
    setFailed(false);
  };

  /**
   * **The map page** (#30; since #162 the one way to set the position): opened on the page's own pin
   * when it holds one, and named for the place. Its point replaces the position, and a standing
   * near-match question goes (`similar_sites` was asked around the old point). With the point it hands
   * back the phone's altitude, only when the pin was set on the phone's own position: for a site that is
   * offered under *Altitude*, never written, and *The site* opens so the offer is in sight. A point
   * moved without one takes an old offer away, since that height was about the old position; the very
   * point the map opened on, handed back unmoved, keeps it, since it was about that point (#162's
   * ruling R4). A centre has no altitude, so it is never offered one.
   */
  const chooseOnMap = () => {
    if (inFlight.current || leaving.current) return;
    // Claimed like any way off the page, so a double tap opens one map page, not two; the focus
    // effect above releases it when the map page hands back or is left.
    leaving.current = true;
    // The page cannot change under the map page, so this is the position when a point comes back.
    const start = position;
    openPositionPicker({
      kind,
      name: name.trim(),
      start,
      onPlace: (point, altitude) => {
        if (!alive.current) return;
        // The map reports its centre with float drift, so the point it opened on comes back a hair
        // off: within a metre is the same point (final review of #162).
        const unmoved = start !== null && distanceKm(point, start) * 1000 < UNMOVED_M;
        // Unmoved, the page's own point stands: nothing about it is replaced, so the country
        // geocoded for it, the offer about it and a standing near-match question all stand.
        if (!unmoved) setPosition(point);
        if (kind === 'site') {
          if (altitude !== undefined) {
            setAltitudeOffer(altitude);
            setOpened((current) => ({ ...current, site: true }));
          } else if (!unmoved) {
            setAltitudeOffer(null);
          }
        }
        if (!unmoved) setMatches([]);
      },
    });
  };

  // The other names as the row will hold them — and so as the question is asked about them.
  // Each cut first, then cleaned (#59): two names that differ only past the cap, or one that is
  // the name itself once cut, are the same name to the server, so they are to this list too.
  const othersNow = () =>
    cleanAltNames(
      trimmed,
      altNames.map((other) => capText(other.trim(), ONE_LINE_CAP)),
    ).slice(0, ALT_NAMES_MAX);
  // The row as the page holds it now: what Save writes, and what a suggestion is measured against.
  const siteFactsFor = (at: MapPoint | null, others: string[]) => ({
    name: trimmed,
    latitude: at?.latitude ?? null,
    longitude: at?.longitude ?? null,
    entry,
    salinity,
    waterBody,
    description: textOrNull(description, DESCRIPTION_CAP),
    siteTypes,
    suitableFor,
    // Typed in the diver's units, stored in metres (§6): an imperial diver's 100 is 30.48 m. An
    // edited depth the diver left alone keeps its stored figure, not its rounded display.
    maxDepthM: storedValueFor('depth', toFormNumber(depth), siteRow?.maxDepthM, units),
    // Left as seeded, the stored figure stands: the field shows it rounded (an imported 412.5), and a
    // rounded figure is not a change.
    altitudeM: altitude === seededAltitude && siteRow?.altitudeM != null ? siteRow.altitudeM : parseAltitudeMetres(altitude, units),
    // Asked only while *Wreck* is a type, and so saved only then.
    wreckName: wreck ? textOrNull(wreckName, ONE_LINE_CAP) : null,
    wreckSunkYear: wreck && wreckYear !== '' ? Number(wreckYear) : null,
    altNames: others,
  });
  const centreInputFor = (at: MapPoint | null) => ({
    name: trimmed,
    latitude: at?.latitude ?? null,
    longitude: at?.longitude ?? null,
    website: textOrNull(website, ONE_LINE_CAP),
    address: textOrNull(address, ONE_LINE_CAP),
    phone: textOrNull(phone, ONE_LINE_CAP),
    email: textOrNull(email, ONE_LINE_CAP),
    openingHours: textOrNull(openingHours, ONE_LINE_CAP),
    description: textOrNull(description, DESCRIPTION_CAP),
    services,
    agencies,
  });

  // **Suggest a correction** (#54, strip 5): the note, and the fields the page now holds that differ
  // from the row it opened on — the diver's own version of it since #55. The country is the page's
  // answer for its position, so a moved pin can carry the new one; an unanswered lookup says nothing
  // rather than clearing it.
  const changed: Record<string, unknown> =
    suggesting && place !== null
      ? suggestionFields(kind, place, {
          ...(kind === 'site' ? siteFactsFor(position, othersNow()) : centreInputFor(position)),
          // A field the page hides keeps its stored value: never proposed as cleared.
          ...(kind === 'site' && !wreck ? { wreckName: undefined, wreckSunkYear: undefined } : {}),
          country: country ?? undefined,
        })
      : {};
  const fieldChanged = Object.keys(changed).length > 0;
  // Quiet until a field changed — or, with *Everyone*, a note is written (#54's rule): a note is not a
  // change of the diver's own, so *Only me* and a guest need a field.
  const nothingToSave = !fieldChanged && (!everyone || note.trim() === '');
  // Under a field the diver left as it is, when it is theirs (#55): its state, in the *was* line's place
  // and style. The position is one value, and says so in its own words.
  const ownLine = (field: OwnField): string | undefined => {
    const state = suggesting ? ownStates.get(field) : undefined;
    if (state === undefined) return undefined;
    if (field === 'position') return t(state === 'waiting' ? 'ownVersion.positionWaiting' : 'ownVersion.positionYours');
    return t(state === 'waiting' ? 'ownVersion.waiting' : 'ownVersion.yours');
  };
  // *was …* under a field the diver changed, with the old value as the page would have shown it; its
  // state otherwise.
  const was = (wire: string, shown: string | null | undefined): string | undefined =>
    wire in changed ? t('suggest.was', { value: shown ?? NO_FIGURE }) : ownLine(wire);
  const wasText = (shown: string | null | undefined) => (shown === null || shown === undefined || shown.trim() === '' ? null : shown);

  /**
   * **Saving a suggestion** (#55, strips 2 and 4): the changed fields become the diver's own version at
   * once, whoever else sees them (`saveOwnChanges`, which folds a field set back to the public value
   * away). With *Everyone*, the changed fields whose new value is not the public one go to everyone
   * with the note — a field set back to the public value suggests nothing, the position as a pair —
   * and nothing is queued when that leaves neither a field nor a note.
   */
  const send = async () => {
    if (leaving.current || inFlight.current || place === null || publicPlace === null || nothingToSave) return;
    inFlight.current = true;
    writing.current = true;
    setSaving(true);
    setFailed(false);
    setSavedNotQueued(false);
    let saved = false;
    let queued = false;
    try {
      // The version first: a retry after a failed queue saves it again as nothing new, and queues once.
      if (fieldChanged) {
        await saveOwnChanges(db, kind, place.id, changed, publicPlace);
        saved = true;
      }
      if (everyone) {
        const fields = fieldsUnlike(kind, changed, publicPlace);
        const sentNote = textOrNull(note, DESCRIPTION_CAP);
        if (Object.keys(fields).length > 0 || sentNote !== null) {
          await queueSuggestion(db, { kind, placeId: place.id, fields, note: sentNote });
          queued = true;
        }
      }
    } catch {
      if (!alive.current || leaving.current) return;
      // Saved for the diver but not queued (R18): the page stays, and pressing again queues it.
      setSavedNotQueued(saved);
      setFailed(true);
      return release();
    }
    // The place's page says which happened when it comes back into view, even if this one was left
    // meanwhile: *sent* when a suggestion was queued, *saved* when only the diver's version was.
    markSuggestionSent(place.id, queued ? 'sent' : 'saved');
    if (!alive.current) return;
    leave(() => {
      leaveFreely();
      goBack();
    });
  };

  /**
   * `shareAs` is who sees the place: the chips' choice, or the one *Save for me only* hands in (#162),
   * which turns the chips too but cannot wait for the re-render that would show it here.
   */
  const save = async (shareAs: SharingChoice | null = sharing) => {
    // Not while the session is still resolving: a signed-in diver would have no chips yet, and the
    // place would be written *Only me* without their choosing it (PR #127's review).
    if (!resolved || leaving.current || inFlight.current || !canSave(trimmed)) return;
    // A shared place with no position asks first (#162): nothing written, nothing checked, and Save
    // not taken — the sheet is modal, and closing it leaves the page as it was. The keyboard goes
    // first: on iOS its window stands above a Modal, so the acts and *Cancel* could sit under the keys
    // (`keyboardShouldPersistTaps` lets Save be pressed with it up).
    if (asksForPosition(shareAs, position !== null)) {
      Keyboard.dismiss();
      setAskOpen(true);
      return;
    }
    inFlight.current = true;
    const mine = ++attempt.current;
    /** Closed, left or taken back while the press was waiting: nothing is written. */
    const over = () => !alive.current || leaving.current || mine !== attempt.current;
    setSaving(true);
    setFailed(false);
    // Both halves or neither — `position` holds a whole point or none.
    const at: MapPoint | null = position;
    // The *Country* row's answer, about exactly `at` (the position cannot move while Save is out).
    const known = shown ?? undefined;
    // The other names as the row will hold them — and so as the question is asked about them.
    const others = othersNow();
    // An address answer still out for the very address on screen is waited for (the geocoder bounds it).
    let addressAnswer = fromAddress;
    if (kind === 'center' && addressAnswer === null && latitude === null && addressPending.current?.address === trimmedAddress) {
      addressAnswer = { address: trimmedAddress, country: await addressPending.current.answer };
      // Closed, or `‹ Back` pressed while the lookup was out: nothing is written, as after the twin
      // check below — a community row cannot be deleted once it exists (§5).
      if (over()) return;
    }

    // Not in Edit: the place exists, and duplicates are the admin's to merge (§10).
    if (!editing && kind === 'site' && matches.length === 0) {
      const found = await findSiteTwins(trimmed, others, at);
      // Closed, or `‹ Back` pressed while the check was out: nothing is written.
      if (over()) return;
      if (found.length > 0) {
        setMatches(found);
        return release();
      }
    }

    // *Everyone* goes up to be checked (a trusted diver's answers `active`); anything else stays private.
    const placeStatus = shareAs === 'everyone' ? 'pending' : 'private';
    // Edit restates the status only when the chips moved — the server's decision (`active`,
    // `pending`) is not the phone's to restate — and a guest has no chips, so never.
    const editSharing = shareAs === null || shareAs === startingChoice ? null : placeStatus;
    let id: string;
    writing.current = true;
    try {
      if (kind === 'site') {
        const facts = siteFactsFor(at, others);
        if (editing && place !== null) {
          id = place.id;
          await editSite(id, facts, editSharing, known);
        } else {
          id = await addSite(facts, placeStatus, known);
        }
      } else {
        const input = centreInputFor(at);
        if (editing && place !== null) {
          id = place.id;
          await editCenter(id, input, editSharing, known, addressAnswer ?? undefined);
        } else {
          id = await addCenter(input, placeStatus, known, addressAnswer ?? undefined);
        }
      }
    } catch {
      if (!alive.current || leaving.current) return;
      setFailed(true);
      return release();
    }
    // Written. Delivered only while the page is still mounted — and `deliver` is a way off, so after
    // `‹ Back` it does nothing. `inFlight` stays shut either way: nothing on a page that is closing
    // can make a second row.
    if (!alive.current) return;
    deliver({ id, name: trimmed });
  };

  // Opens the match's own page; *Use this site* there picks it (`DiveSiteScreen`).
  const openMatch = (match: SiteTwin) => {
    if (inFlight.current) return;
    leave(() => router.push(twinHref(match.id, token, pickDepth + 1)));
  };

  // Live as soon as there is a name (#162): a shared place with no position asks on the press instead.
  const unavailable = !resolved || (suggesting ? nothingToSave : !canSave(trimmed));
  const sharingNote = sharingLine({ kind, mode: editing ? 'edit' : 'new', state: placeState, choice, trusted, suspended });
  // The chips at the end of the form: the create page's *Who sees it*, or the Suggest page's *Who sees your
  // changes* for a signed-in diver (#55) — one look, each with its own label and line.
  const suggestNote = suggestLine(kind, choice, suspended);
  const chips =
    sharing !== null
      ? { label: t(`newPlace.whoSees.${kind}`), line: t(sharingNote.key, { address: SUPPORT_EMAIL }), ink: sharingNote.ink }
      : suggesting && diver
        ? { label: t('suggest.whoSees'), line: t(suggestNote.key, { address: SUPPORT_EMAIL }), ink: suggestNote.ink }
        : null;
  const saveLabel = suggesting
    ? t(everyone ? 'suggest.send' : 'suggest.saveMine')
    : editing
      ? t('newPlace.saveChanges')
      : matches.length > 0
        ? t('newPlace.saveAnyway')
        : t(kind === 'site' ? 'newPlace.saveSite' : 'newPlace.saveCenter');

  /**
   * Save's question when a shared place has no position (#162). It stands beside the page, never in
   * its footer: `FormPage` draws the footer inside the scroll while the keyboard is up and below it
   * while it is down, so anything the footer holds is mounted again when the keyboard comes or goes —
   * an open sheet would close and be presented a second time. The Suggest page never asks it.
   */
  const question = suggesting ? null : (
    <ConfirmSheet
      scheme={scheme}
      visible={askOpen}
      line={t(`newPlace.askPosition.${kind}`)}
      actions={[
        { key: 'setPosition', label: t('newPlace.setPosition'), onAction: chooseOnMap },
        {
          key: 'saveForMeOnly',
          label: t('newPlace.saveForMeOnly'),
          onAction: () => {
            setPicked('onlyMe');
            void save('onlyMe');
          },
        },
      ]}
      onClose={() => setAskOpen(false)}
    />
  );

  const page = (
    <FormPage
      scheme={scheme}
      top={
        <Pressable style={pressedStyle(styles, 'dim', styles.newPlaceBack)} onPress={back} accessibilityRole="button" accessibilityLabel={t(editing || suggesting ? 'back.cancelLabel' : 'back.anyLabel')}>
          <Text style={styles.newPlaceBackLabel}>{t(editing || suggesting ? 'back.cancel' : 'back.any')}</Text>
        </Pressable>
      }
      walk={{ order: kind === 'site' ? SITE_FIELDS : CENTRE_FIELDS }}
      scrollStyle={styles.newPlaceScroll}
      contentStyle={styles.newPlaceContent}
      notice={
        <>
          {/* §2.3's answer stands above the button, so the diver who pressed Save
              sees it without looking for it: the sentence, then the match's country and how far it is
              from the position on screen. A tap opens the site's page, so the row ends in › (#5) — the
              fold chevron stays §0.6's for in-place disclosure (owner's call, PR #35). Inert while a
              write is out: a pick then would be thrown away by the row the write is about to hand the
              form. */}
          {matches.map((match) => {
            const sentence = matchSentence(match);
            const meta = formatSiteTwinMeta(match, position, units);
            return (
              <Pressable
                key={match.id}
                style={pressedStyle(styles, 'row', styles.formSuggestion)}
                onPress={() => openMatch(match)}
                accessibilityRole="button"
                accessibilityLabel={sentence}
                accessibilityHint={meta ?? undefined}
                disabled={saving}
                accessibilityState={{ disabled: saving }}
              >
                <View style={styles.formSuggestionBody}>
                  <Text style={styles.formSuggestionText}>{sentence}</Text>
                  {meta !== null && <Text style={styles.formSuggestionMeta}>{meta}</Text>}
                </View>
                {/* 10 after the words, not 22: the row's own gap taken back (#5). */}
                <View style={styles.rowMarkAfterGap}>
                  <RowMark kind="page" scheme={scheme} />
                </View>
              </Pressable>
            );
          })}
          {failed && (
            <View style={styles.newPlaceNote}>
              <Text style={styles.newPlaceNoteText}>{t(savedNotQueued ? 'suggest.savedNotQueued' : 'newPlace.saveFailed')}</Text>
            </View>
          )}
        </>
      }
      footer={
        <>
          {suggesting && nothingToSave && (
            <View style={styles.newPlaceFooterNote}>
              <Text style={styles.newPlaceNoteText}>{t(everyone ? 'suggest.nothing' : 'suggest.nothingMine')}</Text>
            </View>
          )}
          <ActionButton
            kind="primary"
            label={saveLabel}
            onPress={() => void (suggesting ? send() : save())}
            // The server is asked whether the site is there already, for up to four seconds (#153).
            running={saving}
            unavailable={unavailable}
          />
        </>
      }
    >
        <View style={styles.newPlaceHeader}>
          <Text style={styles.newPlaceHeading} accessibilityRole="header">
            {suggesting ? t('place.suggest') : editing ? t(`newPlace.edit.${kind}`) : t(kind === 'site' ? 'newPlace.titleSite' : 'newPlace.titleCenter')}
          </Text>
          {suggesting ? (
            <Text style={styles.newPlaceHeaderNote}>{t(guest ? 'suggest.headGuest' : `suggest.head.${kind}`)}</Text>
          ) : (
            <>
              <Text style={styles.newPlaceHeaderNote}>{t(guest ? 'newPlace.requiredGuest' : 'newPlace.required')}</Text>
              {guest && <Text style={styles.newPlaceHeaderNote}>{t('newPlace.guestNote')}</Text>}
            </>
          )}
        </View>
        {/* The note comes first (strip 5): what the diver knows that no field holds. Only Ponor reads it,
            and only when it is sent: *Only me* and a guest send nothing (#55, strip 2). */}
        {everyone && (
          <WalkField
            name="note"
            label={t('suggest.note')}
            value={note}
            onChange={setNote}
            scheme={scheme}
            multiline
            caption={t('suggest.noteHint')}
            autoCapitalize="sentences"
            editable={!saving}
            maxLength={DESCRIPTION_CAP}
          />
        )}
        <WalkField
          name="name"
          label={t('newPlace.name')}
          value={name}
          onChange={rename}
          scheme={scheme}
          // The first letter only, as the picker's search (whose text arrives here): see there.
          autoCapitalize="sentences"
          autoCorrect={false}
          spellCheck={false}
          editable={!saving}
          // Each text field stops at the server's cap (#59, `catalogueCaps.ts`), so a diver meets the
          // limit here instead of losing text when the server cuts it; Save holds to it as well.
          maxLength={ONE_LINE_CAP}
        />
        <WasLine message={was('name', place?.name)} styles={styles} />
        {kind === 'center' && (
          <>
            {/* One free-text line, directly under the name as the canvas draws it. Never corrected: a
                street the keyboard does not know is still the street (M3n's finding about names). */}
            <WalkField
              name="address"
              label={t('field.address')}
              value={address}
              onChange={setAddress}
              onBlur={askAddress}
              scheme={scheme}
              autoCapitalize="words"
              autoCorrect={false}
              spellCheck={false}
              {...NOT_THE_DIVERS}
              editable={!saving}
              maxLength={ONE_LINE_CAP}
            />
            <WasLine message={was('address', wasText(centreRow?.address))} styles={styles} />
          </>
        )}
        {/* Public, and said so: what a diver opens a place to learn. 2,000 characters at most (#59).
            Not on a suggestion that stays the diver's (#55, strip 2): nobody else reads it. */}
        <WalkField
          name="description"
          label={t('field.description')}
          value={description}
          onChange={setDescription}
          scheme={scheme}
          multiline
          caption={suggesting && !everyone ? undefined : t('newPlace.everyoneCanRead')}
          autoCapitalize="sentences"
          editable={!saving}
          maxLength={DESCRIPTION_CAP}
        />
        <WasLine message={was('description', wasText(place?.description))} styles={styles} />
        {/* The position (#162): one row, and the map page the one way to it. With none, a card that says
            where a press goes; with one, a plain form row like *Country* under it — the coordinates and
            the › together at its end, the whole row one press — opening the map on the pin. Shut while a
            save is out: what is saved is what is on screen. */}
        {position === null ? (
          <SetPositionCard styles={styles} scheme={scheme} shut={saving} onPress={chooseOnMap} />
        ) : (
          <PositionField styles={styles} scheme={scheme} position={position} shut={saving} onPress={chooseOnMap} />
        )}
        <WasLine
          message={
            place !== null && 'latitude' in changed
              ? t('suggest.was', { value: formatCoordinates(place.latitude, place.longitude) ?? NO_FIGURE })
              : ownLine('position')
          }
          styles={styles}
        />
        {/* Read-only: what the position says, in the stored ISO code a site's own page shows. */}
        <View style={styles.formField}>
          <View style={styles.formFieldRow}>
            <Text style={styles.formFieldLabel}>{t('field.country')}</Text>
            <Text style={country === null ? styles.newPlaceCountryNone : styles.newPlaceCountry}>{country ?? NO_FIGURE}
              {countryFromAddress && (
                <Text style={styles.newPlaceCountrySource}>{METADATA_SEPARATOR + t('newPlace.fromTheAddress')}</Text>
              )}
            </Text>
          </View>
        </View>
        {/* The country follows the position, so it has no *was* of its own; a country of the diver's
            still says so while the position leaves it be. */}
        <WasLine message={'country' in changed ? undefined : ownLine('country')} styles={styles} />
        {kind === 'site' ? (
          <>
            <FormGroup title={t('site.facts')} hint={t('newPlace.siteHint')} {...groupProps('site')}>
              <OptionChips
                label={t('field.waterBody')}
                value={waterBody}
                options={WATER_BODY_VALUES}
                displayLabel={(option) => formatWaterBody(option) ?? option}
                onChange={(chosen) => {
                  const next = chosen === '' ? null : chosen;
                  setWaterBody(next);
                  if (next === waterBody) return;
                  // A new water body sets the salinity with it, over one the diver chose (#53).
                  const answer = salinityFor({ waterBody: next, typed: undefined, site: null, inherited: handed });
                  setSalinity(answer.value as Salinity | null);
                  setSalinityFromWaterBody(answer.source === 'waterBody');
                }}
                scheme={scheme}
                caption={fromDive(waterBody, dive?.waterBody)}
                disabled={saving}
                layout="tiles"
                icon={drawnIcon('waterBody')}
              />
              <WasLine message={was('water_body', formatWaterBody(siteRow?.waterBody ?? null))} styles={styles} />
              {/* After the water body, and not at all for the ocean, whose salinity is salt
                  (#53, as on the dive form): the value is still the page's, and saved. */}
              {!isOcean(waterBody) && (
                <>
                  <OptionChips
                    label={t('field.salinity')}
                    value={salinity}
                    options={SALINITY_VALUES}
                    displayLabel={(option) => formatSalinity(option) ?? option}
                    onChange={(chosen) => {
                      setSalinity(chosen === '' ? null : chosen);
                      setSalinityFromWaterBody(false);
                    }}
                    scheme={scheme}
                    caption={salinityFromWaterBody ? t('field.fromWaterBody') : fromDive(salinity, dive?.salinity)}
                    disabled={saving}
                  />
                  <WasLine message={was('salinity', formatSalinity(siteRow?.salinity ?? null))} styles={styles} />
                </>
              )}
              {/* Every way in the site offers (#31): a set, as *Site type* is. Tiles with their
                  drawings since issue #6, as the dive form's single entry is; *other* is a word. */}
              <TokenChips
                label={t('field.entry')}
                values={entry}
                options={ENTRY_VALUES}
                displayLabel={(option) => formatPlaceToken('entry', option)}
                onChange={setEntry}
                scheme={scheme}
                caption={entryCaption(entry, dive?.entry)}
                disabled={saving}
                layout="tiles"
                icon={drawnIcon('entry')}
              />
              <WasLine message={was('entry', formatPlaceTokens('entry', siteRow?.entry))} styles={styles} />
              <TokenChips
                label={t('field.siteTypes')}
                values={siteTypes}
                options={SITE_TYPE_VALUES}
                displayLabel={(option) => formatPlaceToken('siteTypes', option)}
                onChange={setSiteTypes}
                scheme={scheme}
                caption={t('newPlace.anyThatApply')}
                disabled={saving}
                layout="tiles"
                icon={drawnIcon('siteType')}
              />
              <WasLine message={was('site_types', formatPlaceTokens('siteTypes', siteRow?.siteTypes))} styles={styles} />
              <OptionChips
                label={t('field.suitableFor')}
                value={suitableFor}
                options={SUITABLE_FOR_VALUES}
                displayLabel={(option) => formatSuitableFor(option) ?? option}
                onChange={(chosen) => setSuitableFor(chosen === '' ? null : chosen)}
                scheme={scheme}
                disabled={saving}
              />
              <WasLine message={was('suitable_for', formatSuitableFor(siteRow?.suitableFor ?? null))} styles={styles} />
              {/* The site's own depth, never the dive's (§2.3): typed, in the diver's units. A
                  figure, so mono — and in ink, as the site page draws it. */}
              <WalkField
                name="depth"
                label={t('field.siteDepth')}
                value={depth}
                onChange={setDepth}
                scheme={scheme}
                keyboardType="decimal-pad"
                mono
                unit={unitLabel('depth', units)}
                editable={!saving}
              />
              <WasLine message={was('max_depth_m', formatDepth(siteRow?.maxDepthM ?? null, units))} styles={styles} />
              {/* A height above sea level, never a depth: typed, or taken from the GPS offer below,
                  in the diver's units, below sea level allowed (so the minus is on the keypad). */}
              <WalkField
                name="altitude"
                label={t('field.altitude')}
                value={altitude}
                onChange={setAltitude}
                scheme={scheme}
                keyboardType="numbers-and-punctuation"
                mono
                unit={unitLabel('altitude', units)}
                editable={!saving}
              />
              <WasLine message={was('altitude_m', formatAltitude(siteRow?.altitudeM ?? null, units))} styles={styles} />
              {/* The GPS altitude the map page handed back (#162), offered rather than written (#31,
                  round 4): + Add a name's quiet pill at the row's trailing end, a button labelled by
                  its own words. */}
              {offering && offerLabel !== null && (
                <View style={styles.newPlaceAltitudeOffers}>
                  <Pressable
                    style={styles.newPlaceAltitudeOffer}
                    onPress={takeAltitudeOffer}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel={offerLabel}
                    accessibilityState={{ disabled: saving }}
                  >
                    {(state) => (
                      <View style={pressedStyle(styles, 'pill', styles.newPlaceAltitudeOfferPill)(state)}>
                        <Text style={styles.newPlaceAltitudeOfferLabel}>{offerLabel}</Text>
                      </View>
                    )}
                  </Pressable>
                </View>
              )}
              {wreck && (
                <>
                  {/* A ship's name, bound for the catalogue as the place's own is: never corrected. */}
                  <WalkField
                    name="wreckName"
                    label={t('field.wreckName')}
                    value={wreckName}
                    onChange={setWreckName}
                    scheme={scheme}
                    autoCapitalize="sentences"
                    autoCorrect={false}
                    spellCheck={false}
                    editable={!saving}
                    maxLength={ONE_LINE_CAP}
                  />
                  <WasLine message={was('wreck_name', wasText(siteRow?.wreckName))} styles={styles} />
                  <WalkField
                    name="wreckYear"
                    label={t('field.wreckSunkYear')}
                    value={wreckYear}
                    onChange={takeYear}
                    scheme={scheme}
                    keyboardType="number-pad"
                    mono
                    editable={!saving}
                  />
                  <WasLine message={was('wreck_sunk_year', siteRow?.wreckSunkYear == null ? null : String(siteRow.wreckSunkYear))} styles={styles} />
                </>
              )}
            </FormGroup>
            <FormGroup title={t('field.altNames')} hint={t('newPlace.altNamesHint')} {...groupProps('otherNames')}>
              {altNames.map((other, index) => (
                // A place's name, as the page's own *Name* takes one (see there).
                <WalkField
                  key={index}
                  name={altNameField(index)}
                  label={t('field.altName')}
                  value={other}
                  onChange={(text) => retypeAltName(index, text)}
                  scheme={scheme}
                  autoCapitalize="sentences"
                  autoCorrect={false}
                  spellCheck={false}
                  editable={!saving}
                  maxLength={ONE_LINE_CAP}
                />
              ))}
              <WasLine message={was('alt_names', wasText(siteRow?.altNames.join(', ')))} styles={styles} />
              {/* Ten other names at most (#59): the server keeps no more, so the tenth row is the last. */}
              {altNames.length < ALT_NAMES_MAX && (
                <View style={styles.newPlaceAddNames}>
                  <Pressable
                    style={styles.newPlaceAddName}
                    onPress={addAltName}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel={t('newPlace.addNameLabel')}
                    accessibilityState={{ disabled: saving }}
                  >
                    {(state) => (
                      <View style={pressedStyle(styles, 'pill', styles.newPlaceAddNamePill)(state)}>
                        <Text style={styles.newPlaceAddNameLabel}>{t('newPlace.addName')}</Text>
                      </View>
                    )}
                  </Pressable>
                </View>
              )}
            </FormGroup>
          </>
        ) : (
          <>
            <FormGroup title={t('place.contact')} hint={t('newPlace.contactHint')} {...groupProps('contact')}>
              <WalkField
                name="website"
                label={t('field.website')}
                value={website}
                onChange={setWebsite}
                scheme={scheme}
                keyboardType="url"
                textContentType="URL"
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                editable={!saving}
                maxLength={ONE_LINE_CAP}
              />
              <WasLine message={was('website', wasText(centreRow?.website))} styles={styles} />
              {/* The shop's number and email, not the diver's: both opt out of AutoFill, as the
                  address does (`NOT_THE_DIVERS`). */}
              <WalkField
                name="phone"
                label={t('field.phone')}
                value={phone}
                onChange={setPhone}
                scheme={scheme}
                keyboardType="phone-pad"
                {...NOT_THE_DIVERS}
                editable={!saving}
                maxLength={ONE_LINE_CAP}
              />
              <WasLine message={was('phone', wasText(centreRow?.phone))} styles={styles} />
              <WalkField
                name="email"
                label={t('field.email')}
                value={email}
                onChange={setEmail}
                scheme={scheme}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                {...NOT_THE_DIVERS}
                editable={!saving}
                maxLength={ONE_LINE_CAP}
              />
              <WasLine message={was('email', wasText(centreRow?.email))} styles={styles} />
              <WalkField
                name="openingHours"
                label={t('field.openingHours')}
                value={openingHours}
                onChange={setOpeningHours}
                scheme={scheme}
                editable={!saving}
                maxLength={ONE_LINE_CAP}
              />
              <WasLine message={was('opening_hours', wasText(centreRow?.openingHours))} styles={styles} />
            </FormGroup>
            <FormGroup title={t('place.services')} hint={t('newPlace.servicesHint')} {...groupProps('services')}>
              <TokenChips
                label={t('field.services')}
                values={services}
                options={SERVICE_VALUES}
                displayLabel={(option) => formatPlaceToken('services', option)}
                onChange={setServices}
                scheme={scheme}
                disabled={saving}
              />
              <WasLine message={was('services', formatPlaceTokens('services', centreRow?.services))} styles={styles} />
              <TokenChips
                label={t('field.agencies')}
                values={agencies}
                options={AGENCY_VALUES}
                displayLabel={(option) => formatPlaceToken('agencies', option)}
                onChange={setAgencies}
                scheme={scheme}
                disabled={saving}
              />
              <WasLine message={was('agencies', formatPlaceTokens('agencies', centreRow?.agencies))} styles={styles} />
            </FormGroup>
          </>
        )}
        {/* The last thing the form asks (#162): in the flow, on the form's own column, so Save below
            stays the one thing in the footer. */}
        {chips !== null && (
          <>
            <OptionChips
              label={chips.label}
              value={choice}
              options={SHARING_CHOICES}
              displayLabel={(option) => t(option === 'everyone' ? 'newPlace.everyone' : 'newPlace.onlyMe')}
              // Pressing the chosen chip clears it; there is no cleared state here, so it stays.
              onChange={(chosen) => chosen !== '' && setPicked(chosen)}
              scheme={scheme}
              disabled={saving}
              quietOptions={suspended ? QUIET_WHEN_SUSPENDED : undefined}
            />
            <View style={styles.newPlaceSharingLine}>
              <Text style={chips.ink ? styles.newPlaceNoteInk : styles.newPlaceNoteText}>{chips.line}</Text>
            </View>
          </>
        )}
    </FormPage>
  );
  return (
    <>
      {page}
      {question}
    </>
  );
}

/** *was …* under a field the diver changed (strip 5): mono, muted, at the row's trailing edge. */
function WasLine({ message, styles }: { message: string | undefined; styles: Styles }) {
  return message === undefined ? null : <Text style={styles.suggestionWas}>{message}</Text>;
}

const SHARING_CHOICES: readonly SharingChoice[] = ['everyone', 'onlyMe'];
/** What a suspended diver cannot pick (#57). */
const QUIET_WHEN_SUSPENDED: readonly SharingChoice[] = ['everyone'];

/** A place the diver keeps no version of: no field of it is theirs. */
const NO_OWN_STATES: ReadonlyMap<OwnField, OwnFieldState> = new Map();

/**
 * *Set position* while the page holds no position (#162): one row in the position card's frame — the
 * map page's pin, the words, under them where it is done, and the › that says a press opens a page
 * (#5). On the card's `surface`, so it fills `border` while held.
 */
function SetPositionCard({
  styles,
  scheme,
  shut,
  onPress,
}: {
  styles: Styles;
  scheme: ColorScheme;
  shut: boolean;
  onPress: () => void;
}) {
  const title = t('newPlace.setPosition');
  const hint = t('newPlace.setPositionHint');
  return (
    <View style={styles.newPlacePositionCard}>
      <Pressable
        style={pressedStyle(styles, 'card', styles.newPlacePositionRow)}
        onPress={onPress}
        disabled={shut}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={hint}
        accessibilityState={{ disabled: shut }}
      >
        <SymbolView name={symbolName(SET_POSITION_GLYPH)} size={20} tintColor={styles.newPlaceGlyph.color} />
        <View style={styles.newPlacePositionText}>
          <Text style={styles.newPlacePositionTitle}>{title}</Text>
          <Text style={styles.newPlacePositionMeta}>{hint}</Text>
        </View>
        <View style={styles.rowMarkAfterGap}>
          <RowMark kind="page" scheme={scheme} />
        </View>
      </Pressable>
    </View>
  );
}

/**
 * *Position* once the page holds one (#162): a plain form row like *Country* under it — the label, then
 * the coordinates in mono and the › travelling together at the row's end. The whole row is one press,
 * heard as *Position, 43.06160, 16.18530*, and opens the map page on the pin. On `bg`, so it fills
 * `surface` while held.
 */
function PositionField({
  styles,
  scheme,
  position,
  shut,
  onPress,
}: {
  styles: Styles;
  scheme: ColorScheme;
  position: MapPoint;
  shut: boolean;
  onPress: () => void;
}) {
  const label = t('newPlace.position');
  const coordinates = formatCoordinates(position.latitude, position.longitude) ?? NO_FIGURE;
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.formField)}
      onPress={onPress}
      disabled={shut}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${coordinates}`}
      accessibilityState={{ disabled: shut }}
    >
      <View style={styles.formFieldRow}>
        <Text style={styles.formFieldLabel}>{label}</Text>
        <View style={styles.newPlacePositionValue}>
          {/* Giving way to the › in a narrow row, wrapped rather than cut (`newPlacePositionCoords`). */}
          <Text style={styles.newPlacePositionCoords}>{coordinates}</Text>
          {/* 10 after the figures, not 22: the group's own gap taken back (#5). */}
          <View style={styles.rowMarkAfterGap}>
            <RowMark kind="page" scheme={scheme} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}
