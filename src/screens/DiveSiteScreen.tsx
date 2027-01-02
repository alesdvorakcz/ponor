import { useRef, useState, type ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '../components/ActionButton';
import { conditionIconFor } from '../components/ConditionIcon';
import { ConditionTiles, type ConditionTile } from '../components/ConditionTiles';
import { PlaceDivesSection } from '../components/place/PlaceDivesSection';
import { MapCard } from '../components/MapCard';
import { ReviewsSection } from '../components/review/ReviewsSection';
import { useReviewActions } from '../components/review/useReviewActions';
import { ConditionsSection } from '../components/site/ConditionsSection';
import { FactRow } from '../components/site/FactRow';
import { NoticeCard, type PlaceMark } from '../components/site/NoticeCard';
import { SectionSources } from '../components/site/SectionSources';
import { SourcedText } from '../components/site/SourceRefs';
import { SourcesSection } from '../components/site/SourcesSection';
import { TextListSection } from '../components/site/TextListSection';
import { OwnVersionLine, publicPositionLine, publicValueLine } from '../components/place/OwnVersionLine';
import { PlaceStateSection } from '../components/place/PlaceStateSection';
import { PicturePage, type BarGround } from '../components/place/PicturePage';
import { PlaceFigures } from '../components/place/PlaceFigures';
import { PlaceTopWord } from '../components/place/PlaceTopWord';
import { SuggestionSentLine } from '../components/place/SuggestionSentLine';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { placeStateOf, type PlaceState } from '../domain/placeState';
import { db } from '../db/client';
import { dropOwnField } from '../db/placeVersions';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives } from '../db/useDives';
import { useMissing } from '../db/useMissing';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useDiveSites } from '../db/useDiveSites';
import { usePlaceVersion } from '../db/usePlaceVersion';
import { useUnitSystem } from '../db/useUnitSystem';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { logbookStats } from '../domain/logbookStats';
import { pointOf, waterTempRange } from '../domain/mapSites';
import { heldEmpty, type OwnField } from '../domain/ownVersion';
import { salinityFor, SITE_DEFAULT_FIELDS, siteDefaultValue, type SiteDefaultField } from '../domain/siteDefaults';
import { type SiteDetails } from '../domain/siteDetails';
import { divesAtSite } from '../domain/siteDives';
import {
  creditLines,
  diveSummaryShown,
  knownSources,
  markCards,
  OWN_FIELD_ROWS,
  ownRows,
  regionLineParts,
  sectionSources,
  showsQuietLine,
  variantsFor,
  withoutOwnRows,
  type SiteRow,
} from '../domain/sitePage';
import { type DiveSite, type Salinity, type WaterBody } from '../domain/types';
import { wordsOf } from '../domain/words';
import {
  formatAltNames,
  formatCoordinates,
  formatAltitude,
  formatPlaceToken,
  formatPlaceTokens,
  formatRegionLine,
  formatSalinity,
  formatSiteRange,
  formatSiteSummary,
  formatSuitableFor,
  formatVariants,
  formatWaterBody,
  formatWreck,
  unnamedSite,
} from '../format/display';
import { placeFigures } from '../format/placeFigures';
import { usePlaceReviews } from '../hooks/useReviews';
import { useSiteDetails } from '../hooks/useSiteDetails';
import { useSitePicture } from '../hooks/useSitePicture';
import { t, useT } from '../i18n';
import { backToSites } from '../navigation/leaveScreen';
import { completePlacePick, depthParam, firstParam, placePickRequest } from '../navigation/placePick';
import { useLogDive } from '../navigation/useLogDive';
import { showOnMap } from '../platform/showOnMap';
import { type UnitSystem } from '../format/units';
import { RowMark } from '../components/RowMark';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import {
  liftedBottomInset,
  screenBottomInset,
  screenTopInset,
  SITE_REGION_HIT_SLOP,
  type Styles,
} from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';

/**
 * **One dive site's own page** (`/site/[id]`, M3f) — the screen `dive_sites` never had, and the
 * one every dive in the app already refers to.
 *
 * A dive *centre* got a page and a directory in M3c, and until now the newer and emptier of the
 * two concepts had more surface than the one every dive names: a site could be shown only inside
 * the Map tab's sheet, which is reachable by finding a mark, has no route, cannot be linked to,
 * and says almost nothing about a site the diver has never dived. M3e's own closing note is the
 * brief for this file.
 *
 * ── What it shows, and what a site has that a centre does not ─────────────────────────────
 *
 * Two halves, and the second is what makes a site's page a different page rather than the centre
 * one with a noun swapped.
 *
 * **The diver's own dives here**, which is the half no table holds — the logbook groups by trip,
 * the Map groups by place, Stats counts the logbook, and none of them answers "what have I done
 * at this rock". `divesAtSite` (domain/siteDives.ts) owns which dives those are.
 *
 * **What the catalogue knows**, which for a site is §6's `country`, `entry`, `salinity`,
 * `water_body` and its own `max_depth_m` — where a centre has a `website` — and #31's facts. Three
 * of them are §2.1's **site defaults**, and the page is where a diver can see what picking this site
 * will put into a new dive. **They stand in one cluster with the rest, and a note under it names
 * them** (the owner's pick C, 2026-11-17) — a list with nothing said would give a diver no way to
 * tell the facts that *do something* from the facts that merely describe, and §2.1's precedence is
 * a rule worth being able to see before it fires rather than only after it has.
 *
 * ── The site's own depth is not any dive's, and this page is where the two meet ────────────
 *
 * §6 calls `max_depth_m` *"(site depth)"* and §2.3 refuses to seed it from a dive, because *"a
 * 12 m dive on a 40 m wall would publish 'this site is 12 m deep'"*. This is the one screen in the
 * app that shows both figures at once — `deepest 18.2 m` in the summary line is the diver's own
 * deepest dive here, `Site depth 42.0 m` in the cluster is the rock — so the row is labelled *Site
 * depth* rather than *Depth*: the two numbers sit inches apart and the shorter label is exactly
 * the confusion M2o's report says bit.
 *
 * ── The four states, kept apart ──────────────────────────────────────────────────────────
 *
 * A site this device does not hold, a catalogue that could not be read, and a catalogue that has
 * not answered yet are three different things and each gets its own branch — §10's "a screen with
 * no answer must not state one", which `DiveDetailScreen`'s not-found branch records at length:
 * `useLiveQuery` hands back `[]` on the renders before its query returns, so *"Site not found"*
 * said unconditionally would be a claim about a database nothing has yet asked.
 *
 * **The fourth is a site that is still on its way** (#181): the first download of the catalogue is
 * running, or failed and will be tried again. A link from the website opens this page in a browser
 * that has never opened the app, and the site it names was not missing there. The page says what the
 * Map tab says, and it fills in by itself.
 *
 * **A merged site is "not found", and that is the answer rather than a gap** (§5, M2r).
 * `db/catalogue.ts`'s `pickable` hands back live, `status = 'active'` rows only, so a duplicate an
 * admin folded away has no page — and nothing here reads `merged_into`, because the pull that
 * delivers a merge repoints the dives themselves (`domain/merges.ts`). The consequence is that
 * this branch is nearly unreachable through the app's own links: a dive's *Site* row links by
 * `site_id`, and by the time the merge is on the device that id is the survivor's. What is left is
 * a stale deep link and a device that has been told about the merge but not yet given the
 * survivor — and for both of those, "not found" is true.
 *
 * ── Opened from a near-match, it can be picked ─────────────────────────────────────────────
 *
 * *New dive site* lists §2.3's near-matches above Save, and a tap opens the match here with the
 * dive form's pick token as `pick` (owner's call on PR #35: a diver checks that it really is the
 * same place before using it). Then, and only while the registry still holds that request, the
 * page carries **Use this site** — the inverted primary button, in the form's footer — which hands
 * the site to the form through `completePlacePick` and closes this page, the create page and the
 * picker (three screens with no `depth`; the opener passes one more than its own, so a page opened
 * from the map's card closes the map too). `‹ Back` returns to the create page as it was left. Either one is the way off, once: the
 * pick's dismiss and a `‹ Back` landing during it would otherwise pop the dive form too.
 *
 * ── What research found, openly sourced (#93) ───────────────────────────────────────────────
 *
 * A place research has reached carries a document (`useSiteDetails`: the phone's copy first, a
 * fresh one asked for on every open), and the page grows around the compact part in the board's
 * order: the region line, the mark cards, the description with its raised numbers, *Conditions*,
 * *What to expect*, *Hazards*, *The site* with its disputed rows' variants lines, *History*, the
 * two latest dives with a row to all of them, and the numbered *Sources* with the credit.
 *
 * **Nothing is said before it is known** (§10). While the document is on its way the page is its
 * compact part; with no copy and a failed fetch, a place known to have detail says once that it
 * could not be loaded (`showsQuietLine`), naming no cause (§10's rule from #8). **A number is
 * drawn only while the list it points at is on the page** — every text's and line's numbers go through the list's own set (`knownSources`,
 * `sectionSources`), so a document from another build can point at a source it lacks and the
 * page still never does. **Every section with nothing in it is absent, heading and all**, so a
 * thin OpenStreetMap place is a short page — its line, the map, *The site*, the credit — rather
 * than a broken one, and a place a diver added carries no credit at all.
 *
 * ── What other divers say (#43) ─────────────────────────────────────────────────────────────
 *
 * Their reviews stand after *Hazards* and before *The site*, and what their dives came to inside *Conditions*,
 * so a site research has not reached can have that section from divers alone. Both are asked of the server on
 * every open and never kept on the phone. A place that is not public has none to ask for.
 */

/** What this page calls the site it is showing — its name, or `unnamedSite`.
 *
 * **A deliberate near-duplicate of `diveSiteLabel`, of `MapScreen`'s `siteLabel` and of
 * `DiveCenterScreen`'s `centerLabel`, and §4.1 requires it to say so.** `diveSiteLabel` answers
 * "what is this DIVE called" and falls through the dive's site and then its centre; this answers
 * it for a catalogue *site* row, which has only a name to lose. The words for having none are
 * `format/display.ts`'s, never a literal here, because a heading a screen reader announces as
 * nothing is worse than one it announces as unnamed. §5 asks a new site only for a name, so this
 * is an edge — but `dive_sites.name` is nullable in both databases (§6, so §7's one-transaction
 * push can never reject a diver's whole sync over one row) and a null can arrive in a pull. */
function siteLabel(site: Pick<DiveSite, 'name'>): string {
  return site.name ?? unnamedSite();
}

/**
 * What on *The site* each of §2.1's three defaults stands in, in the page's order: since issue #6 the
 * water body and the ways in are tiles and the salinity a row (the owner's call), so each default
 * names its own thing, by the label it is drawn with.
 */
const PREFILL_ROWS = ['salinity', 'waterBody', 'entry'] as const;

type PrefillRow = (typeof PREFILL_ROWS)[number];

/**
 * **Which thing each of §2.1's three defaults stands in** — derived from `SITE_DEFAULT_FIELDS`
 * (domain/siteDefaults.ts) rather than listed again here.
 *
 * §4.1's *"derive, or tie at compile time"*, and it is the tie: this is a `Record` over the field
 * union, so a fourth default added to that module does not compile until this page decides what it
 * fills and so whether the note names it. A hand-written list would agree today and go stale the day
 * the list moves — which is the failure `siteDefaults.ts`' own type assertion exists to have caught
 * once already, in the other direction. Salinity and water body shared one *Water* row (`Salt ·
 * Ocean`) until issue #6 made the water body a tile.
 */
const ROW_OF_DEFAULT: Record<SiteDefaultField, PrefillRow> = {
  salinity: 'salinity',
  waterBody: 'waterBody',
  entry: 'entry',
};

/** Each one's label — the one its row or tiles are drawn with and the one the note names it by, so
 * the two cannot read differently. */
const PREFILL_ROW_LABEL: Record<PrefillRow, () => string> = {
  salinity: () => t('field.salinity'),
  waterBody: () => t('field.waterBody'),
  entry: () => t('field.entry'),
};

/**
 * A site's salinity as the catalogue records it, read through `siteDefaultValue` so a blank or
 * unreadable value draws no row. **The row is the recorded fact; the note is what a dive gets**: the
 * note names Salinity only when `salinityFor` gives the site's own answer (`fillsIn`), so an ocean
 * site draws *Salinity · Salt* while its note names only the water body — the ocean's salt is the
 * ocean's, and the form draws no Salinity row for it (PR #81's review; the canvas draws the row
 * too). A value is a word this build may not know (§10's store-and-flag), which the formatter takes
 * as a word.
 */
function salinityLine(site: DiveSite): string | null {
  const salinity = siteDefaultValue(site, 'salinity');
  return salinity === null ? null : formatSalinity(salinity as Salinity);
}

/** Text as the page draws it — as written — and blank text as nothing. */
function said(text: string | null): string | null {
  return text !== null && text.trim() !== '' ? text : null;
}

/** The water body as its tile words it, by the prefill's own reading (`siteDefaultValue`). */
function waterBodyWord(site: DiveSite): string | null {
  const body = siteDefaultValue(site, 'waterBody');
  return body === null ? null : (formatWaterBody(body as WaterBody) ?? body);
}

/**
 * **How this page names and draws each field a diver can make their own** (#55, strip 3): the name
 * a line says where it stands apart from its field (and a screen reader hears with the state), and the
 * value as this page draws it — what *Public version* opens on the place as held, `—` when it has none.
 * One entry per field of `PLACE_FIELDS.site`; the position, a pair, is worded by `publicPositionLine`.
 */
const SITE_FIELD_VIEW: Record<string, { name: () => string; drawn: (site: DiveSite, units: UnitSystem) => string | null }> = {
  name: { name: () => t('newPlace.name'), drawn: (site) => said(site.name) },
  country: { name: () => t('field.country'), drawn: (site) => formatRegionLine(site.country, null) },
  description: { name: () => t('field.description'), drawn: (site) => said(site.description) },
  site_types: { name: () => t('field.siteTypes'), drawn: (site) => formatPlaceTokens('siteTypes', site.siteTypes) },
  water_body: { name: PREFILL_ROW_LABEL.waterBody, drawn: waterBodyWord },
  entry: { name: PREFILL_ROW_LABEL.entry, drawn: (site) => formatPlaceTokens('entry', site.entry) },
  suitable_for: { name: () => t('field.suitableFor'), drawn: (site) => formatSuitableFor(site.suitableFor) },
  max_depth_m: {
    name: () => t('field.siteDepth'),
    drawn: (site, units) => formatSiteRange(site.minDepthM, site.maxDepthM, 'depth', units),
  },
  altitude_m: { name: () => t('field.altitude'), drawn: (site, units) => formatAltitude(site.altitudeM, units) },
  wreck_name: { name: () => t('field.wreckName'), drawn: (site) => formatWreck(site.wreckName, null) },
  wreck_sunk_year: { name: () => t('field.wreckSunkYear'), drawn: (site) => formatWreck(null, site.wreckSunkYear) },
  salinity: { name: PREFILL_ROW_LABEL.salinity, drawn: salinityLine },
  alt_names: { name: () => t('field.altNames'), drawn: (site) => formatAltNames(site.altNames) },
};

/**
 * **Before the diver's version is read, every field research describes counts as theirs** (#55, strip
 * 3b): the row on screen may already be their version (`useDiveSites` overlays it), and research's
 * marks describe the public value — so none is drawn until the read says which fields are public.
 */
const UNREAD_OWN_FIELDS: ReadonlySet<OwnField> = new Set(Object.keys(OWN_FIELD_ROWS));

/** The line under a field that is the diver's own, or nothing; `named` where it stands apart, and
 * `underControl` where it stands straight under one (its slop all below, `OwnVersionLine`). */
type OwnLineOf = (field: OwnField, named?: boolean, underControl?: boolean) => ReactNode;

/** Whether the diver emptied `field` for themselves and it is theirs (#55): the page keeps its row with
 * *(hidden)* in the value's place and the line under it — a tile field, with no tile to draw, its named
 * line under the tiles (the owner's call of 2026-12-09). */
type EmptiedOf = (field: OwnField) => boolean;

/**
 * **The site's tiles** (issue #6): its types, its water body and its ways in, each its drawing, its
 * word and its field, as the dive detail's conditions are. The water body by the prefill's own rule
 * (`siteDefaultValue`), so a tile stands exactly when the note can name it; every way in, as the set
 * holds them. Keyed by position, so a token stored twice cannot collide. A word this build does not
 * know keeps its word on an undrawn tile (§10's store-and-flag).
 */
function siteTiles(site: DiveSite): ConditionTile[] {
  const tiles: ConditionTile[] = wordsOf(site.siteTypes).map((type, index) => ({
    key: `type-${index}-${type}`,
    icon: conditionIconFor('siteType', type),
    value: formatPlaceToken('siteTypes', type),
    label: t('field.siteTypes'),
  }));
  const body = siteDefaultValue(site, 'waterBody');
  if (body !== null) {
    tiles.push({
      key: `body-${body}`,
      icon: conditionIconFor('waterBody', body),
      value: formatWaterBody(body as WaterBody) ?? body,
      label: PREFILL_ROW_LABEL.waterBody(),
    });
  }
  wordsOf(site.entry).forEach((way, index) =>
    tiles.push({
      key: `entry-${index}-${way}`,
      icon: conditionIconFor('entry', way),
      value: formatPlaceToken('entry', way),
      label: PREFILL_ROW_LABEL.entry(),
    }),
  );
  return tiles;
}

/**
 * **Whether moving a dive to `site` writes `field`** — `siteDefaultValue`, the prefill's reading, and
 * for *Salinity* the rule's own answer for a dive in the site's water (`salinityFor`, #53). That
 * answers the ocean first: an ocean's salt is the ocean's, and the form draws no Salinity row for
 * it, so an ocean site never promises one, whatever salinity it records (PR #81's review). A site
 * with a salinity and no water body names it: it fills every dive except one in the ocean, where the
 * ocean decides.
 */
function fillsIn(site: DiveSite, field: SiteDefaultField): boolean {
  if (siteDefaultValue(site, field) === null) return false;
  if (field !== 'salinity') return true;
  return salinityFor({ waterBody: site.waterBody, typed: undefined, site, inherited: {} }).source === 'site';
}

/**
 * **The note under *The site*: which of its rows moving a dive here fills in**, or `null` when none
 * does.
 *
 * Decided field by field by the prefill's own reading (`fillsIn`), so the page and the prefill
 * cannot disagree: *Water body* when the site states one, *Entry* only when the set holds exactly
 * one way in — several are left to the diver (§2.1, #63), so the tiles draw them and the note does
 * not promise them — and *Salinity* when the site's own salinity is what a dive moved here gets.
 * Since #53 the site sets what it knows over anything the rows held, a value the diver typed
 * included, on a new dive and on a stored one moved here, so the note says *over anything already
 * there*. It names a change of site as the moment (the owner's wording, 2026-11-27): re-picking
 * the site a dive already has writes nothing (§2.1), and opening a dive logged here never refills it.
 */
function prefillNote(site: DiveSite): string | null {
  const filled = new Set(SITE_DEFAULT_FIELDS.filter((field) => fillsIn(site, field)).map((field) => ROW_OF_DEFAULT[field]));
  const names = PREFILL_ROWS.filter((row) => filled.has(row)).map((row) => PREFILL_ROW_LABEL[row]());
  const count = names.length;
  const last = names.pop();
  if (last === undefined) return null;
  // "A", "A and B", and for three "A, B and C": the last joined by the language's own *and*.
  const rows = names.length === 0 ? last : t('site.prefillRows', { first: names.join(', '), second: last });
  return t('site.prefillNote', { rows, count });
}

/**
 * The way out, in §0.6's one treatment for leaving — mono, muted, small, and never competing with
 * the content beside it (`backControl`, theme/styles.ts, shared with the dive detail's back and
 * the form's `‹ Cancel`).
 *
 * Rendered on **every** branch, the not-found one included, for `DiveDetailScreen`'s own stated
 * reason: a page reached by an unknown id is more of a dead end than a real one, not less.
 * `backToSites` (navigation/leaveScreen.ts) owns where it lands.
 *
 * **It says *Back*, not *‹ Sites*, and that is the owner's own finding** (M3k): this page is
 * reached from the sites directory, from a mark on the Map's community layer, and from a dive's
 * own *Site* row, and `leaveTo` pops the stack — so on two of those three entrances the label was
 * naming somewhere the diver had not been. The navigation was right the whole time. **A way out
 * names a destination only when the screen has exactly one way in**, and this one has several (a
 * centre's list of where it goes since #196); the directory in `backToSites` is a fallback for a
 * cold deep link, not a promise the control may make. M3c recorded the same thing about the centre page and read it as a precedent rather than
 * as a defect (*"consistent rather than new"*), which is how it reached a second page.
 */
function BackButton({ styles, onPress = backToSites, overPicture = false }: { styles: Styles; onPress?: () => void; overPicture?: boolean }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.detailBack)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('back.anyLabel')}
    >
      <Text style={[styles.detailBackLabel, overPicture && styles.backOverPicture]}>{t('back.any')}</Text>
    </Pressable>
  );
}

interface DiveSiteScreenProps {
  /** Overrides the route's own `id` param, on `DiveDetailScreen`'s and `DiveCenterScreen`'s
   * precedent — the routed case (`/site/[id]`) passes none and reads `useLocalSearchParams()`. */
  id?: string;
}

export default function DiveSiteScreen({ id: idProp }: DiveSiteScreenProps = {}) {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const units = useUnitSystem();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string | string[]; pick?: string | string[]; depth?: string | string[] }>();
  const routeId = Array.isArray(params.id) ? params.id[0] : params.id;
  const id = idProp ?? routeId;
  // Opened from a near-match on *New dive site*: the form's token, and whether its request is still
  // there to answer — read once, as the picker and the create page read theirs.
  const pickToken = firstParam(params.pick);
  const [picking] = useState(() => pickToken !== undefined && placePickRequest(pickToken) !== null);
  const leaving = useRef(false);
  const once = (go: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    go();
  };
  // Only while picking is `‹ Back` claimed with *Use this site*; otherwise it is the page's own.
  const back = picking ? () => once(backToSites) : backToSites;
  // None over a dive that is being filled in (#157), and then the page has no foot at all.
  const logDive = useLogDive();
  const footed = picking || logDive !== null;

  const viewer = usePlaceViewer();
  const catalogue = useDiveSites();
  // A site that is not here may be on its way: a link from the website opens this page in a browser that
  // has never opened the app (#181). The Map tab's own words say so, and the page fills in by itself.
  const download = useCatalogueDownload();
  const { dives, numbers, resolved: logbookResolved, error: logbookError } = useDives();
  // Task 6's row sparkline map — its own hook, read alongside `useDives()` with neither of its
  // own `resolved`/`error` consulted: a failed sample-series read must not blank this screen
  // the way a failed DIVES read does.
  const { shapes } = useDiveSampleShapes();
  const site = catalogue.sites.find((row) => row.id === id);
  const missing = useMissing('site', id ?? '', site === undefined && catalogue.resolved && download === 'done');
  // #93: the researched document (the phone's copy, then a fresh one) and the region list, each its
  // own read — asked here, above the not-found branch, so the hooks run in one order every render.
  // Only for a place this phone holds: a stale link to a merged place asks the server nothing.
  const detailsState = useSiteDetails(site?.id);
  // #267: the place's own picture, the file this phone kept or the one on its way.
  const shown = useSitePicture(site?.pictures);
  // #43: what divers say, at a place they can all see. The ⋯ on a review opens the page's one sheet.
  const reviews = usePlaceReviews('site', site !== undefined && placeStateOf(site, viewer) === 'public' ? site.id : undefined);
  const fromDivers = reviews.kind === 'ready' ? reviews.data : null;
  const reviewActions = useReviewActions({ scheme, place: site === undefined ? '' : siteLabel(site) });
  const regions = useDiveRegions();
  // #55: the place as held beside the diver's version of it, and which of its fields are theirs.
  const own = usePlaceVersion('site', id ?? null);

  if (site === undefined) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <View style={styles.pageColumn}>
          <BackButton styles={styles} onPress={back} />
        </View>
        <View style={styles.centerFill}>
          {/* Four states, one branch each. A failed read must never read as "not found", and a
              read that has not answered says nothing at all — the frame is drawn, and the sentence
              arrives under it when there is one (§10, `DiveDetailScreen`). */}
          {catalogue.error !== undefined && <Text style={styles.messageText}>{catalogueUnreadable()}</Text>}
          {catalogue.error === undefined && catalogue.resolved && (missing || download === 'running' || download === 'failed') && (
            <Text style={styles.messageText}>
              {t(missing ? 'site.notFound' : download === 'failed' ? 'map.downloadFailed' : 'map.downloading')}
            </Text>
          )}
        </View>
      </View>
    );
  }

  const myDives = divesAtSite(dives, site);

  /**
   * What the page says about the diver's own dives here, or nothing at all while the logbook has
   * not answered.
   *
   * `formatSiteSummary` (format/display.ts) is the same sentence the Map tab's own sheet carries
   * about a place, asked of the same two owners (`logbookStats` and `waterTempRange`) — §3's
   * *depth/temp* pair, said once. **Since #93 it is absent at a place with no dives** (the owner's
   * call, 2026-12-04: the board's thin and marked pages draw none), where it used to say *0 dives*
   * — most places at release are places the diver has never been.
   */
  const summary =
    logbookError || !logbookResolved || !diveSummaryShown(myDives.length)
      ? null
      : formatSiteSummary(logbookStats(myDives), waterTempRange(myDives), units);

  const point = pointOf(site);
  const state = placeStateOf(site, viewer);
  const coordinates = formatCoordinates(site.latitude, site.longitude);
  const description = said(site.description);

  // **The diver's own version** (#55, strip 3): the place as held, which *Public version* opens, and
  // the fields that are theirs — none until every read has answered, and for research's marks every
  // field it describes until then (`UNREAD_OWN_FIELDS`).
  const publicSite = own.resolved && own.publicPlace?.id === site.id ? (own.publicPlace as DiveSite) : null;
  const ownFields: ReadonlySet<OwnField> = own.resolved ? new Set(own.states.keys()) : UNREAD_OWN_FIELDS;
  const mine = ownRows(ownFields);
  const ownLine: OwnLineOf = (field, named = false, underControl = false) => {
    const state = own.states.get(field);
    const view = SITE_FIELD_VIEW[field];
    if (state === undefined || publicSite === null || (field !== 'position' && view === undefined)) return null;
    return (
      <OwnVersionLine
        key={`own-${field}`}
        field={field}
        name={view?.name() ?? t('newPlace.position')}
        named={named}
        underControl={underControl}
        state={state}
        publicText={
          view === undefined ? publicPositionLine(publicSite, site, units) : publicValueLine(view.drawn(publicSite, units))
        }
        // At once, with no question (strip 3); the line goes when the live read answers. A failed write
        // leaves the version as it was, and the line still says so.
        onUsePublic={() => {
          dropOwnField(db, 'site', site.id, field).catch(() => {});
        }}
        scheme={scheme}
      />
    );
  };
  // A field the diver emptied for themselves keeps its row, *(hidden)* where its value would be, and the
  // line under it as ever (the owner's call of 2026-12-09); a field the page leaves out for another reason
  // has neither.
  const emptied: EmptiedOf = (field) => publicSite !== null && own.states.has(field) && heldEmpty(own.version, field);

  // The document the page draws from: a fresh answer, or the phone's copy; none while it is on its
  // way or could not be had. `offlineCopyAt` is the copy's age when the fresh ask failed.
  const details =
    detailsState.kind === 'fresh' || detailsState.kind === 'copy' ? detailsState.details : null;
  const offlineCopyAt = detailsState.kind === 'copy' && detailsState.offline ? detailsState.fetchedAt : null;
  // The numbers the *Sources* list holds — the only ones any line or text on the page may name.
  const listed: ReadonlySet<number> = new Set((details?.sources ?? []).map((source) => source.n));

  const { country, region } = regionLineParts(site, regions.byId);
  const regionLine = formatRegionLine(country, region?.name ?? null);

  /** A mark card's sentence: research's for a notice once the document is here, ours for *unclear*. */
  const cardSentence = (mark: PlaceMark) => {
    if (mark === 'unclear') return { text: t('site.mark.unclearText'), numbers: [] };
    const notice = details?.noticeText ?? null;
    return notice === null ? null : { text: notice.text, numbers: knownSources(notice.sources, listed) };
  };

  const header = (
    <View>
      <Text style={[styles.placeName, shown !== null && styles.placeNameUnderPicture]}>{siteLabel(site)}</Text>
      {ownLine('name')}
      {/* **The region line** (#93): the country in the app's language and the region's English
          name. It opens the Sites directory filtered to the region — a 26 pt line made a 48 pt
          target by slop (`SITE_REGION_HIT_SLOP`) — and is only words when there is no region. */}
      {regionLine !== null &&
        (region !== null ? (
          <Pressable
            style={pressedStyle(styles, 'row', styles.siteRegionLine)}
            hitSlop={SITE_REGION_HIT_SLOP}
            onPress={() => router.push(`/sites?region=${encodeURIComponent(region.id)}`)}
            accessibilityRole="button"
            accessibilityHint={t('site.regionLineHint')}
          >
            {/* › after the words (#5): the line is short mono, so the mark is the line size. */}
            <View style={styles.siteRegionRow}>
              <Text style={styles.siteRegion}>{regionLine}</Text>
              <RowMark kind="page" size="line" scheme={scheme} />
            </View>
          </Pressable>
        ) : (
          <View style={styles.siteRegionLine}>
            <Text style={styles.siteRegion}>{regionLine}</Text>
          </View>
        ))}
      {/* The country is drawn by the region line, so its line stands under it, named (#55) — and
          leaves the line, when it opens the directory, its whole target. */}
      {ownLine('country', true, regionLine !== null && region !== null)}
      {/* After *Send suggestion* (#54): under the head, once, until the diver leaves. */}
      <SuggestionSentLine scheme={scheme} kind="site" placeId={site.id} />
      {/* **Where it stands** (#54): the diver's own place that is not public yet says so, under the
          name, and a public place has no card. */}
      {state !== 'public' && (
        <PlaceStateSection
          scheme={scheme}
          kind="site"
          id={site.id}
          state={state}
          signedIn={viewer.signedIn}
          hasPosition={pointOf(site) !== null}
          rejectionNote={site.rejectionNote}
        />
      )}
      {summary !== null && <Text style={styles.siteSummary}>{summary}</Text>}
      {/* The one failure that has to be said here: the site is on screen and readable, and it is
          the logbook underneath it that could not be opened — `logbookUnreadable()`
          (domain/logbook.ts), the same sentence five other screens say about the same event. */}
      {logbookError !== undefined && <Text style={styles.siteSummary}>{logbookUnreadable()}</Text>}
      {/* **The figures** (#267): what the place is at a glance, before anything longer is read. */}
      <PlaceFigures figures={placeFigures(site, units)} styles={styles} />
      {/* **The mark cards** (#93, strip 4): under the name, before the description, the notice
          first. A notice's sentence is the document's, so before it arrives the card is its name. */}
      {markCards(site).map((mark) => (
        <NoticeCard key={mark} mark={mark} sentence={cardSentence(mark)} styles={styles} scheme={scheme} />
      ))}
      {/* The description (#31) comes first, under the page's own lines: what a diver opened the
          page to read. Only when it says something; its newlines are the author's and nothing
          cuts it short. Its sources are raised after it once the document is here (#93). */}
      {description !== null ? (
        <>
          <SourcedText
            text={description}
            // The diver's own words carry no numbers: they would credit web pages with them (#55, 3b).
            numbers={mine.has('description') ? [] : knownSources(details?.fieldSources.description ?? [], listed)}
            style={styles.siteDescription}
            styles={styles}
          />
          {ownLine('description')}
        </>
      ) : emptied('description') ? (
        // Emptied for themselves: *(hidden)* in the paragraph's place, muted, and the line under it.
        <>
          <Text
            style={styles.descriptionHidden}
            accessibilityLabel={t('ownVersion.hiddenHeard', { field: t('field.description') })}
          >
            {t('ownVersion.hidden')}
          </Text>
          {ownLine('description')}
        </>
      ) : null}
      {/* **"Show on map"** (issue #21) — the dive detail's card, under the description where the
          design canvas draws it, and only for a site with a position a map can show (`pointOf`).
          It opens Ponor's map pointed at this site (`platform/showOnMap.ts`), selecting the diver's own mark where they have dived it — that is the mark
          standing there (`domain/mapFocus.ts`). */}
      {point !== null && coordinates !== null && (
        <>
          <MapCard
            styles={styles}
            scheme={scheme}
            coordinates={coordinates}
            onPress={() => showOnMap({ kind: 'site', id: site.id, overItsPage: true }, point, siteLabel(site))}
          />
          {ownLine('position', false, true)}
        </>
      )}
      {/* **The quiet line** (#93, strip 7): only a place known to have detail, with no copy here and
          a fetch that failed. Nothing in its place while the fetch is still running. Its words name
          no cause: a failed fetch cannot tell a phone offline from a paused server (§10's rule from
          #8, which the board's *…when you're online* gave way to). */}
      {showsQuietLine(site, detailsState) && <Text style={styles.quietLine}>{t('site.quietLine')}</Text>}
      <ConditionsSection details={details} divers={fromDivers?.site ?? null} listed={listed} units={units} styles={styles} scheme={scheme} />
      {details !== null && (
        <>
          <TextListSection title={t('site.expect')} items={details.highlights} listed={listed} styles={styles} />
          <TextListSection title={t('site.hazards')} items={details.hazards} listed={listed} styles={styles} />
        </>
      )}
      <ReviewsSection kind="site" id={site.id} data={fromDivers} scheme={scheme} units={units} onMore={reviewActions.open} onAgain={reviews.kind === 'failed' && reviews.lost ? reviews.again : undefined} />
      <SiteFacts
        site={site}
        details={details}
        listed={listed}
        ownFields={ownFields}
        ownLine={ownLine}
        emptied={emptied}
        units={units}
        styles={styles}
        scheme={scheme}
      />
      {details !== null && details.history !== null && (
        <View>
          <Text style={styles.siteSectionTitle}>{t('site.history')}</Text>
          <SourcedText
            text={details.history.text}
            numbers={knownSources(details.history.sources, listed)}
            style={styles.siteHistory}
            styles={styles}
          />
        </View>
      )}
      {/* **Your dives here** (#93, strip 10's pick A): the two latest and, from the third, a row to
          all of them — the drawing a centre's page shares since #166. */}
      <PlaceDivesSection
        dives={myDives}
        numbers={numbers}
        shapes={shapes}
        scheme={scheme}
        units={units}
        styles={styles}
        title={t('site.yourDivesHereCount', { count: myDives.length })}
        allLabel={t('site.allDivesHere', { count: myDives.length })}
        allHref={`/site/${site.id}/dives`}
      />
      <SourcesSection
        sources={details?.sources ?? []}
        credit={creditLines({ details, source: site.source, offlineCopyAt })}
        styles={styles}
        scheme={scheme}
      />
    </View>
  );

  const pickThisSite = () =>
    once(() => {
      if (pickToken !== undefined) completePlacePick(pickToken, { id: site.id, name: site.name ?? '' }, depthParam(params.depth, 3));
    });

  return (
    <PicturePage
      shown={shown}
      name={siteLabel(site)}
      scheme={scheme}
      bar={(ground) => <PageBar scheme={scheme} ground={ground} back={back} site={site} state={state} region={regionLine} signedIn={viewer.signedIn} />}
      // A scroll of one column since #93: the diver's dives are a capped block in it now, so the
      // list the page used to be has nothing left to virtualise.
      scrollStyle={styles.siteScroll}
      // Over a footer the content ends in plain air: the footer is the one that clears the home indicator.
      contentStyle={[styles.siteContent, { paddingBottom: footed ? 24 : screenBottomInset(insets.bottom) }]}
      // **The one thing to do with the place** (#157, the owner's pick 1 B): a dive logged here, or while
      // a dive is being given its site, this one as the answer.
      foot={
        footed && (
          <View style={[styles.formFooter, { paddingBottom: liftedBottomInset(insets.bottom, 24, false) }]}>
            {picking ? (
              <ActionButton kind="primary" label={t('site.useThisSite')} onPress={pickThisSite} running={false} />
            ) : (
              <ActionButton kind="primary" label={t('dives.logDive')} onPress={() => logDive?.('site', site.id)} running={false} />
            )}
          </View>
        )
      }
    >
      {header}
      {reviewActions.sheets}
    </PicturePage>
  );
}

/** The page's bar: the way out, and *Edit* or ⋯. Its ground is the page's or the picture's (#267). */
function PageBar({
  scheme,
  ground,
  back,
  site,
  state,
  region,
  signedIn,
}: {
  scheme: ColorScheme;
  ground: BarGround;
  back: () => void;
  site: DiveSite;
  state: PlaceState;
  region: string | null;
  signedIn: boolean;
}) {
  const styles = useStyles(ground.scheme);
  return (
    <View style={styles.detailTopBar}>
      <BackButton styles={styles} onPress={back} overPicture={ground.overPicture} />
      <View style={styles.detailTopActions}>
        <PlaceTopWord scheme={scheme} barScheme={ground.scheme} kind="site" id={site.id} state={state} name={siteLabel(site)} region={region} signedIn={signedIn} />
      </View>
    </View>
  );
}

/**
 * **What the catalogue knows, in one cluster, and a note under it saying which rows do something**
 * (the owner's pick C on the board *#31 · Site defaults, altitude offer*, 2026-11-17).
 *
 * *The site* holds every fact in the canvas's order — its type, the level it suits, its own depth,
 * its altitude, its wreck, its water, its ways in and its other names (#31) — each only when filled.
 * Three of them are what §2.1's defaults will **do**: picking this site for a dive writes them into
 * it, over anything its rows already held (#53). The note names those rows (`prefillNote`), by the
 * prefill's own rule, so a page that lists everything together still lets a diver see the rule
 * before it fires. It replaced a *Site defaults* cluster of its own, which the canvas never drew.
 *
 * **Since #93**: no *Country* row (the line under the name says it); *Site depth* a range; under
 * *Suitable for* the sources' own wording when research found one — standing with an empty value
 * where we have no rating of our own; a disputed row (depth, wreck year) with its variants line, a
 * disputed water body with one line under the tiles; and one *Sources* line after the note.
 *
 * **Since #55**: a field that is the diver's own has its line — the tiles' fields under the tiles,
 * named, one line each; a row's inside the row, under its value (the wreck's two fields named, since
 * the row holds both). A field the diver emptied keeps its row, *(hidden)* in the value's place and its
 * line under it (the owner's call of 2026-12-09) — a tile field its named line under the tiles, since
 * there is no tile to draw. Such a field carries none
 * of research's marks — no variants line, no sources' wording — and its sources leave the *Sources*
 * line (`ownRows`, `withoutOwnRows`: domain/sitePage.ts is the one reader of which). A wreck's name is
 * not research's, so the diver's own name leaves the public year's marks in place.
 *
 * **The cluster and the note are absent when they hold nothing**, which is the shape §0.6 requires on
 * the dive detail and `DiveCenterScreen` already follows: a heading over zero rows is worse than no
 * heading. §5 asks a new site only for a name, so a row that draws no cluster is the ordinary shape
 * rather than a degraded one (§1: a sparse row is normal, not broken) — and `null` in one of these
 * columns means *the catalogue does not know*, never *the answer is empty* (`domain/siteDefaults.ts`),
 * which is exactly why an absent row is the honest rendering of it and an em dash would not be.
 */
function SiteFacts({
  site,
  details,
  listed,
  ownFields,
  ownLine,
  emptied,
  units,
  styles,
  scheme,
}: {
  site: DiveSite;
  details: SiteDetails | null;
  listed: ReadonlySet<number>;
  /** The fields that are the diver's own (#55): they carry no research mark. */
  ownFields: ReadonlySet<OwnField>;
  ownLine: OwnLineOf;
  emptied: EmptiedOf;
  units: UnitSystem;
  styles: Styles;
  scheme: ColorScheme;
}) {
  // **The site's types, water body and ways in lead as tiles** (issue #6, the owner's call), each
  // its drawing and its word, as the dive detail's conditions are; see `siteTiles`.
  const tiles = siteTiles(site);
  const body = siteDefaultValue(site, 'waterBody');
  const mine = ownRows(ownFields);
  const variantsOf = (row: 'siteDepth' | 'wreck', shown: { min: number | null; max: number | null } | null) => {
    const figures = details === null || mine.has(row) ? null : variantsFor(row, details, shown);
    return figures === null ? null : formatVariants(figures, row, units);
  };
  const bodyFigures =
    details === null || body === null || mine.has('waterBody') ? null : variantsFor('waterBody', details, null);
  const bodyVariants =
    bodyFigures === null
      ? null
      : t('field.labelValue', { label: PREFILL_ROW_LABEL.waterBody(), value: formatVariants(bodyFigures, 'waterBody', units) });

  // The sources' own wording for the level (`source_level`), shown whenever research found one —
  // under our rating, or under the label alone where we have none (14 places today).
  const sourceLevel = mine.has('suitableFor') ? null : (details?.sourceLevel?.text ?? null);
  const suitable = formatSuitableFor(site.suitableFor) ?? (sourceLevel === null ? null : '');
  const depth = formatSiteRange(site.minDepthM, site.maxDepthM, 'depth', units);
  const wreck = formatWreck(site.wreckName, site.wreckSunkYear);

  // The canvas's order, each row only when it holds something (§1); `row` is what research field
  // it rests on, for the *Sources* line (none for altitude and salinity, which research has not), and
  // `fields` the ones a diver can make their own (#55).
  const facts = [
    { row: 'suitableFor', fields: ['suitable_for'], label: t('field.suitableFor'), value: suitable, under: sourceLevel },
    // **"Site depth", never "Depth"** — §6's own parenthesis, and the summary line a few points
    // above is already showing the diver's deepest dive here. A range since #93, ink, no band (§0.1).
    {
      row: 'siteDepth',
      fields: ['max_depth_m'],
      label: t('field.siteDepth'),
      value: depth,
      under: depth === null ? null : variantsOf('siteDepth', { min: site.minDepthM, max: site.maxDepthM }),
    },
    // A height above sea level, not a depth: whole units, signed, ink — no band colour (§0.1).
    { row: null, fields: ['altitude_m'], label: t('field.altitude'), value: formatAltitude(site.altitudeM, units), under: null },
    {
      row: 'wreck',
      fields: ['wreck_name', 'wreck_sunk_year'],
      label: t('field.wreck'),
      value: wreck,
      under: wreck === null ? null : variantsOf('wreck', null),
    },
    // The salinity, the one of the three with no shape to draw; the water body and the ways in are
    // tiles above (issue #6), and the note says when any of them is a default.
    { row: null, fields: ['salinity'], label: PREFILL_ROW_LABEL.salinity(), value: salinityLine(site), under: null },
    { row: 'altNames', fields: ['alt_names'], label: t('field.altNames'), value: formatAltNames(site.altNames), under: null },
  ] satisfies { row: SiteRow | null; fields: OwnField[]; label: string; value: string | null; under: string | null }[];
  const shownFacts = facts.filter((fact): fact is (typeof facts)[number] & { value: string } => fact.value !== null);
  const note = prefillNote(site);

  // #55: the tiles' fields' lines under the tiles, named, one each — a field the diver emptied
  // included; a row's inside it, under its value. A row the diver emptied stays, *(hidden)* in its
  // value's place, with the line of each emptied field under it.
  const tileLines = (
    [
      ['site_types', wordsOf(site.siteTypes).length > 0],
      ['water_body', body !== null],
      ['entry', wordsOf(site.entry).length > 0],
    ] as const
  ).map(([field, drawn]) => (drawn || emptied(field) ? ownLine(field, true) : null));
  const rows = facts.map((fact) => ({
    fact,
    lines: fact.fields.map((field) =>
      fact.value !== null || emptied(field) ? ownLine(field, fact.fields.length > 1) : null,
    ),
  }));
  const hasLine = (lines: ReactNode[]) => lines.some((line) => line !== null);

  if (shownFacts.length === 0 && tiles.length === 0 && !hasLine(tileLines) && !rows.some((row) => hasLine(row.lines))) {
    return null;
  }

  const shownRows: SiteRow[] = [
    ...(wordsOf(site.siteTypes).length > 0 ? (['siteTypes'] as const) : []),
    ...(body !== null ? (['waterBody'] as const) : []),
    ...(wordsOf(site.entry).length > 0 ? (['entry'] as const) : []),
    ...shownFacts.flatMap((fact) => (fact.row === null ? [] : [fact.row])),
  ];

  return (
    <View>
      <Text style={styles.siteSectionTitle}>{t('site.facts')}</Text>
      <ConditionTiles tiles={tiles} scheme={scheme} />
      {bodyVariants !== null && <Text style={styles.tileVariantLine}>{bodyVariants}</Text>}
      {tileLines}
      {rows.map(({ fact, lines }) =>
        fact.value === null && !hasLine(lines) ? null : (
          <FactRow
            key={fact.label}
            label={fact.label}
            value={fact.value}
            under={fact.under}
            own={hasLine(lines) ? lines : undefined}
            styles={styles}
          />
        ),
      )}
      {/* One sentence under the cluster rather than a mark on each row — §0.6's own reasoning about
          the carried-over return mark applied one screen over: a second symbol is new vocabulary
          for a single case, and this case has a sentence's worth to say. */}
      {note !== null && (
        <View style={styles.siteFactsNote}>
          <Text style={styles.siteFactsNoteText}>{note}</Text>
        </View>
      )}
      <SectionSources
        numbers={sectionSources(details?.fieldSources, withoutOwnRows(shownRows, ownFields), listed)}
        styles={styles}
      />
    </View>
  );
}
