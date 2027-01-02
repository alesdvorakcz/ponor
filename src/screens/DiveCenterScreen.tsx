import { useRef, useState, type ReactNode } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Platform, Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '../components/ActionButton';
import { MapCard } from '../components/MapCard';
import { CreditLines } from '../components/site/CreditLines';
import { OwnVersionLine, publicPositionLine, publicValueLine } from '../components/place/OwnVersionLine';
import { CenterSitesSection } from '../components/place/CenterSitesSection';
import { PlaceDivesSection } from '../components/place/PlaceDivesSection';
import { ReviewsSection } from '../components/review/ReviewsSection';
import { useReviewActions } from '../components/review/useReviewActions';
import { PlaceStateSection } from '../components/place/PlaceStateSection';
import { PlaceTopWord } from '../components/place/PlaceTopWord';
import { SuggestionSentLine } from '../components/place/SuggestionSentLine';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { placeStateOf } from '../domain/placeState';
import { db } from '../db/client';
import { dropOwnField } from '../db/placeVersions';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDives } from '../db/useDives';
import { useDiveSites } from '../db/useDiveSites';
import { useMissing } from '../db/useMissing';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { usePlaceVersion } from '../db/usePlaceVersion';
import { useUnitSystem } from '../db/useUnitSystem';
import { divesWithCenter } from '../domain/centerDives';
import { centerSiteRows } from '../domain/centerSites';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { logbookStats } from '../domain/logbookStats';
import { pointOf, waterTempRange } from '../domain/mapSites';
import { heldEmpty, type OwnField } from '../domain/ownVersion';
import { creditLines, diveSummaryShown } from '../domain/sitePage';
import { type DiveCenter } from '../domain/types';
import { formatCoordinates, formatPlaceTokens, formatRegionLine, formatSiteSummary, unnamedCenter } from '../format/display';
import { usePlaceReviews } from '../hooks/useReviews';
import { t, useT } from '../i18n';
import { backToCenters } from '../navigation/leaveScreen';
import { completePlacePick, depthParam, firstParam, placePickRequest } from '../navigation/placePick';
import { useLogDive } from '../navigation/useLogDive';
import { mapsSearchUrl, openAddressInMaps } from '../platform/mapsLink';
import { mailtoUrl, openContactUrl, telUrl } from '../platform/openContact';
import { isOpenableWebsite, openWebsite } from '../platform/openWebsite';
import { outsideLink } from '../platform/outsideLink';
import { showOnMap } from '../platform/showOnMap';
import { RowMark } from '../components/RowMark';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { type ColorScheme } from '../theme/tokens';
import { liftedBottomInset, screenBottomInset, screenTopInset, type Styles } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * **One dive centre's own page** (`/center/[id]`, M3c) — the screen `dive_centers` never had.
 *
 * Nothing in `src/` read that table on screen before this milestone: a diver could add a centre
 * from the dive form (§2.3, M2o), watch `usePendingChanges` count it, watch it sync, and never
 * see it again anywhere in the app. §6 has held `name`, `country`, `website`, `location` since
 * M2a with no reader, which makes this closer to a defect than to a feature.
 *
 * ── What it shows, and what makes it worth opening for the common centre ──────────────────
 *
 * §2.3 is explicit that **a centre inherits its name alone**: the dive form's pin is where the
 * diver got into the water, so writing it to a centre would file a dive site as the shop's
 * address, and there is no country either, because §2.3 derives a country from a pin and from
 * nothing else. Since issue #19 the *New dive centre* page lets a diver give one a position
 * (*Set position* on the map page since #162, and the country that comes with it) and a website,
 * but only by asking — both are optional — **so the ordinary centre in this app is still mostly
 * nulls**, and a page that only knew how to display catalogue facts would be an empty screen for
 * most centres a diver creates.
 *
 * What makes it worth opening anyway is the half the catalogue does not hold: **the diver's own
 * dives with them**. That is a question nothing else in the app answers — the logbook groups by
 * trip (`tripKeyOf`, which reads the centre but never lists by it), the Map groups by site, and
 * Stats counts the logbook — so a centre with nothing but a name still opens on `3 dives ·
 * deepest 18.2 m · 18–24 °C` over the dives themselves. The catalogue's own facts, and since #196
 * the sites the centre goes to (`CenterSitesSection`), are clusters that are simply absent when the
 * row carries none, exactly as an unrecorded field is absent on a dive's detail (§1: a sparse row is
 * normal, not broken).
 *
 * ── Which dives count ─────────────────────────────────────────────────────────────────────
 *
 * `divesWithCenter` (domain/centerDives.ts) owns it, and its docblock carries the whole rule and
 * why it is not `siteIdentityOf`. Two consequences are visible here: a dive that carries a
 * `center_id` is decided by that id alone, so this page never claims another centre's dives; and
 * every dive with this centre counts (#40), one written before diving included.
 *
 * ── The four states, kept apart ──────────────────────────────────────────────────────────
 *
 * A centre this device does not hold, a catalogue that could not be read, and a catalogue that
 * has not answered yet are three different things and each gets its own branch — §10's "a screen
 * with no answer must not state one", which `DiveDetailScreen`'s own not-found branch records at
 * length: `useLiveQuery` hands back `[]` on the renders before its query returns, so *"Centre not
 * found"* said unconditionally would be a claim about the database that nothing has yet asked it.
 * The fourth is a centre that is still on its way, while the first download of the catalogue runs or
 * has failed (#181, `DiveSiteScreen`).
 *
 * `db/catalogue.ts`'s `pickable` is what decides whether a centre is here at all: live, and
 * `status = 'active'`. So a centre an admin merged away is **not found** rather than shown beside
 * its survivor — and nothing on this screen reads `merged_into`, because M2r repoints the dives
 * themselves on the pull that delivers the merge (§5, and `domain/merges.ts` owns the rule).
 */

/** What this page calls the centre it is showing — its name, or `unnamedCenter`.
 *
 * **A deliberate near-duplicate of `diveSiteLabel`, and of `MapScreen`'s own `siteLabel`, and
 * §4.1 requires it to say so.** `diveSiteLabel` answers "what is this DIVE called" and falls
 * through the dive's site and then its centre; `siteLabel` answers it for a catalogue *site*
 * row; this answers it for a catalogue *centre* row, which has only a name to lose. The words
 * for having none are `format/display.ts`'s, never a literal here, because a heading a screen
 * reader announces as nothing is worse than one it announces as unnamed. */
function centerLabel(center: { name: string | null }): string {
  return center.name ?? unnamedCenter();
}

/**
 * The way out, in §0.6's one treatment for leaving — mono, muted, small, and never competing
 * with the content beside it (`backControl`, theme/styles.ts, shared with the dive detail's back
 * and the form's `‹ Cancel`).
 *
 * Rendered on **every** branch, the not-found one included, for `DiveDetailScreen`'s own stated
 * reason: a page reached by an unknown id is more of a dead end than a real one, not less.
 * `backToCenters` (navigation/leaveScreen.ts) owns where it lands.
 *
 * **It says *Back*, not *‹ Centres*** (M3k). M3c's own report noticed that this label names the
 * fallback however the page was reached, and filed it as consistent with the dive detail rather
 * than as a defect — so the same wrong claim was made on a second page, and then on a third when
 * M3f built the site's. **A way out names a destination only when the screen has exactly one way
 * in**; this page has three (the directory, a mark on the Map's centres layer, and a dive's own
 * *Centre* row), and the directory in `backToCenters` is a fallback for a cold deep link rather
 * than a promise the control may make.
 *
 * ── Opened from a pick, it can be picked (#161) ─────────────────────────────────────────────
 *
 * The centre picker's card opens a place's page with the dive form's pick token as `pick` and, in
 * `depth`, how many screens stand between this page and the form — so a diver can read about a
 * centre before using it, the way a near-match's site page lets them check a site. Then, and only
 * while the registry still holds that request, the page carries **Use this centre** in the form's
 * footer, which hands the centre to the form through `completePlacePick` and closes that many
 * screens (two with no `depth`). `‹ Back` goes to where the diver came from. Either one is the way
 * off, once: the pick's dismiss and a `‹ Back` landing during it would otherwise pop the dive
 * form too. Opened any other way, the foot is *Log a dive* (#157).
 */
function BackButton({ styles, onPress = backToCenters }: { styles: Styles; onPress?: () => void }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.detailBack)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('back.anyLabel')}
    >
      <Text style={styles.detailBackLabel}>{t('back.any')}</Text>
    </Pressable>
  );
}

/** Text as the page shows it — as it was typed — and blank text as nothing. */
function filled(value: string | null): string | null {
  return value !== null && value.trim() !== '' ? value : null;
}

/**
 * **How this page names and draws each field a diver can make their own** (#55, strip 3): the name a
 * line says where it stands apart from its field (and a screen reader hears with the state), and the
 * value as this page draws it — what *Public version* opens on the centre as held, `—` when it has
 * none. One entry per field of `PLACE_FIELDS.center`; the position, a pair, is `publicPositionLine`'s.
 */
const CENTRE_FIELD_VIEW: Record<string, { name: () => string; drawn: (center: DiveCenter) => string | null }> = {
  name: { name: () => t('newPlace.name'), drawn: (center) => filled(center.name) },
  country: { name: () => t('field.country'), drawn: (center) => filled(center.country) },
  website: { name: () => t('field.website'), drawn: (center) => filled(center.website) },
  address: { name: () => t('field.address'), drawn: (center) => filled(center.address) },
  phone: { name: () => t('field.phone'), drawn: (center) => filled(center.phone) },
  email: { name: () => t('field.email'), drawn: (center) => filled(center.email) },
  opening_hours: { name: () => t('field.openingHours'), drawn: (center) => filled(center.openingHours) },
  services: { name: () => t('field.services'), drawn: (center) => formatPlaceTokens('services', center.services) },
  agencies: { name: () => t('field.agenciesShort'), drawn: (center) => formatPlaceTokens('agencies', center.agencies) },
  description: { name: () => t('field.description'), drawn: (center) => filled(center.description) },
};

/** One catalogue fact, in the row grammar §0.6 gives every label-and-value pair in the app
 * (`formField`/`formFieldRow`/`formFieldLabel`, read exactly as Settings and the Stats tab read
 * them). Not a new vocabulary for one screen.
 *
 * **`under`** (#55): the line saying the row's field is the diver's own, under the value and before the
 * next row's rule — the slot the site page's `FactRow` has, drawn after the row's box on the column.
 *
 * **A `null` value is a field the diver emptied for themselves** (#55, the owner's call of 2026-12-09):
 * the row stays — a plain row, never a link, since there is nothing to open — with *(hidden)* in muted
 * ink in the value's place (`factHiddenValue`), heard as one thing (*Email, hidden*), its line under it. */
function FactRow({
  label,
  value,
  mono = false,
  under,
  styles,
}: {
  label: string;
  value: string | null;
  mono?: boolean;
  under?: ReactNode;
  styles: Styles;
}) {
  const hidden = value === null;
  return (
    <>
      <View
        style={styles.formField}
        accessible={hidden || undefined}
        accessibilityLabel={hidden ? t('ownVersion.hiddenHeard', { field: label }) : undefined}
      >
        <View style={styles.formFieldRow}>
          <Text style={styles.factLabel}>{label}</Text>
          {hidden ? (
            <Text style={styles.factHiddenValue}>{t('ownVersion.hidden')}</Text>
          ) : (
            <Text style={mono ? styles.centerFactFigure : styles.centerFactValue}>{value}</Text>
          )}
        </View>
      </View>
      {under}
    </>
  );
}

interface DiveCenterScreenProps {
  /** Overrides the route's own `id` param, on `DiveDetailScreen`'s precedent — the routed case
   * (`/center/[id]`) passes none and reads `useLocalSearchParams()`. */
  id?: string;
}

export default function DiveCenterScreen({ id: idProp }: DiveCenterScreenProps = {}) {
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
  // Opened from a pick: the form's token, and whether its request is still there to answer — read
  // once, as the site page reads its own.
  const pickToken = firstParam(params.pick);
  const [picking] = useState(() => pickToken !== undefined && placePickRequest(pickToken) !== null);
  const leaving = useRef(false);
  const once = (go: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    go();
  };
  // Only while picking is `‹ Back` claimed with *Use this centre*; otherwise it is the page's own.
  const back = picking ? () => once(backToCenters) : backToCenters;
  // None over a dive that is being filled in (#157), and then the page has no foot at all.
  const logDive = useLogDive();
  const footed = picking || logDive !== null;

  const viewer = usePlaceViewer();
  const catalogue = useDiveCenters();
  // #55: the place as held beside the diver's version of it, and which of its fields are theirs —
  // asked above the not-found branch, so the hooks run in one order every render.
  const own = usePlaceVersion('center', id ?? null);
  // A centre that is not here may be on its way: a link from the website opens this page in a browser that
  // has never opened the app (#181). The Map tab's own words say so, and the page fills in by itself.
  const download = useCatalogueDownload();
  const { dives, numbers, resolved: logbookResolved, error: logbookError } = useDives();
  // Task 6's row sparkline map — its own hook, read alongside `useDives()` with neither of its
  // own `resolved`/`error` consulted: a failed sample-series read must not blank this screen
  // the way a failed DIVES read does.
  const { shapes } = useDiveSampleShapes();
  const sites = useDiveSites();

  const center = catalogue.centers.find((row) => row.id === id);
  // #43: what divers say, at a centre they can all see. The ⋯ on a review opens the page's one sheet.
  const reviews = usePlaceReviews('center', center !== undefined && placeStateOf(center, viewer) === 'public' ? center.id : undefined);
  const reviewActions = useReviewActions({ scheme, place: center === undefined ? '' : centerLabel(center) });
  const missing = useMissing('center', id ?? '', center === undefined && catalogue.resolved && download === 'done');

  if (center === undefined) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <View style={styles.pageColumn}>
          <BackButton styles={styles} />
        </View>
        <View style={styles.centerFill}>
          {/* Four states, one branch each. A failed read must never read as "not found", and
              a read that has not answered says nothing at all — the frame is drawn, and the
              sentence arrives under it when there is one (§10, `DiveDetailScreen`). */}
          {catalogue.error !== undefined && <Text style={styles.messageText}>{catalogueUnreadable()}</Text>}
          {catalogue.error === undefined && catalogue.resolved && (missing || download === 'running' || download === 'failed') && (
            <Text style={styles.messageText}>
              {t(missing ? 'centre.notFound' : download === 'failed' ? 'map.downloadFailed' : 'map.downloading')}
            </Text>
          )}
        </View>
      </View>
    );
  }

  const myDives = divesWithCenter(dives, center);
  const website = center.website;
  // Every fact is absent on most centres this app creates (§2.3), so a cluster is drawn only when
  // the catalogue actually knows something for it — the same rule the dive detail applies to its
  // own clusters, rather than a heading standing over nothing. Text is shown as it was typed and
  // blank text is nothing (`filled`).
  const description = filled(center.description);
  const address = filled(center.address);
  const phone = filled(center.phone);
  const email = filled(center.email);
  const hours = filled(center.openingHours);
  const siteWeb = filled(website);
  const country = filled(center.country);
  // What a press may hand to the outside world is decided by `platform/openContact.ts` and
  // `openWebsite.ts` alone; a value they refuse is shown as text with nothing to press.
  const telHref = telUrl(phone);
  const mailHref = mailtoUrl(email);
  const services = formatPlaceTokens('services', center.services);
  const agencies = formatPlaceTokens('agencies', center.agencies);

  // **The diver's own version** (#55, strip 3): the centre as held, which *Public version* opens, and
  // a line under each field that is theirs — none until every read has answered.
  const publicCentre = own.resolved && own.publicPlace?.id === center.id ? (own.publicPlace as DiveCenter) : null;
  // `underControl` where the line stands straight under a control: its slop then goes below it only. No
  // line here names its field: each stands under its own row (a field the diver emptied included).
  const ownLine = (field: OwnField, underControl = false): ReactNode => {
    const state = own.states.get(field);
    const view = CENTRE_FIELD_VIEW[field];
    if (state === undefined || publicCentre === null || (field !== 'position' && view === undefined)) return null;
    return (
      <OwnVersionLine
        key={`own-${field}`}
        field={field}
        name={view?.name() ?? t('newPlace.position')}
        underControl={underControl}
        state={state}
        publicText={
          view === undefined ? publicPositionLine(publicCentre, center, units) : publicValueLine(view.drawn(publicCentre))
        }
        // At once, with no question (strip 3); the line goes when the live read answers. A failed write
        // leaves the version as it was, and the line still says so.
        onUsePublic={() => {
          dropOwnField(db, 'center', center.id, field).catch(() => {});
        }}
        scheme={scheme}
      />
    );
  };
  // A field the diver emptied for themselves keeps its row — a plain one, *(hidden)* where its value would
  // be — and the line under it as ever (the owner's call of 2026-12-09); its section stays for it.
  const emptied = (field: OwnField) => publicCentre !== null && own.states.has(field) && heldEmpty(own.version, field);
  const hiddenRow = (field: OwnField, label: string): ReactNode =>
    emptied(field) ? <FactRow label={label} value={null} under={ownLine(field)} styles={styles} /> : null;
  const hasContact =
    [address, phone, email, hours, siteWeb, country].some((value) => value !== null) ||
    ['address', 'phone', 'email', 'opening_hours', 'website', 'country'].some(emptied);
  const hasServices = services !== null || agencies !== null || emptied('services') || emptied('agencies');

  /**
   * What the page says about the diver's own dives with this centre, or nothing at all while
   * the logbook has not answered.
   *
   * `formatSiteSummary` (format/display.ts) is reused rather than reimplemented: it is §3's
   * *depth/temp* pair said about a set of dives, which is exactly this question asked of a shop
   * instead of a rock, and `logbookStats` and `waterTempRange` are the same two owners the Map
   * tab's site sheet asks. **Since #166 it is absent at a centre with no dives**, where it said
   * *0 dives*, as a site's page since #93 (`diveSummaryShown`): most centres at release are ones the
   * diver has never been to (the owner's call, 2026-12-15).
   */
  const summary = logbookError || !logbookResolved || !diveSummaryShown(myDives.length)
    ? null
    : formatSiteSummary(logbookStats(myDives), waterTempRange(myDives), units);

  // §2.3 gives a centre no position of its own, so the card is drawn only for one somebody placed:
  // a catalogue that surveyed it, or a diver setting one on the map page from the create page —
  // the same reason the Map tab draws so few of them.
  const point = pointOf(center);
  const state = placeStateOf(center, viewer);
  const coordinates = formatCoordinates(center.latitude, center.longitude);

  const header = (
    <View>
      <Text style={styles.centerHeading}>{centerLabel(center)}</Text>
      {ownLine('name')}
      {/* After *Send suggestion* (#54): under the head, once, until the diver leaves. */}
      <SuggestionSentLine scheme={scheme} kind="center" placeId={center.id} />
      {/* **Where it stands** (#54): the diver's own place that is not public yet says so, under the
          name, and a public place has no card. */}
      {state !== 'public' && (
        <PlaceStateSection
          scheme={scheme}
          kind="center"
          id={center.id}
          state={state}
          signedIn={viewer.signedIn}
          hasPosition={pointOf(center) !== null}
          rejectionNote={center.rejectionNote}
        />
      )}
      {summary !== null ? (
        <Text style={styles.centerSummary}>{summary}</Text>
      ) : (
        // No line under the name, but its 8 below it (#161): without them *Show on map*'s card,
        // or whatever comes first, sits against the name.
        logbookError === undefined && <View style={styles.centerSummaryGap} />
      )}
      {/* The one failure that has to be said here: the centre is on screen and readable, and it
          is the logbook underneath it that could not be opened — `logbookUnreadable()`
          (domain/logbook.ts), the same sentence four other screens say about the same event. */}
      {logbookError !== undefined && <Text style={styles.centerSummary}>{logbookUnreadable()}</Text>}
      {/* The same of the sites (#196), at a centre that has a list: without the sentence the page would
          read as that of a centre whose sites nobody knows. */}
      {sites.error !== undefined && center.siteIds.length > 0 && <Text style={styles.centerSummary}>{catalogueUnreadable()}</Text>}
      {/* The description (#31) comes first, under the page's own lines; newlines kept, no cut. */}
      {description !== null ? (
        <>
          <Text style={styles.centerDescription}>{description}</Text>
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
          design canvas draws it, and only for a centre with a position a map can show (`pointOf`).
          It opens Ponor's map pointed at this centre (`platform/showOnMap.ts`), its outlined mark inverted. */}
      {point !== null && coordinates !== null && (
        <>
          <MapCard
            styles={styles}
            scheme={scheme}
            coordinates={coordinates}
            onPress={() => showOnMap({ kind: 'center', id: center.id, overItsPage: true }, point, centerLabel(center))}
          />
          {ownLine('position', true)}
        </>
      )}
      {hasContact && (
        <View>
          <Text style={styles.centerSectionTitle}>{t('place.contact')}</Text>
          {/* Each of the three links is a press only when its text passed its owner's test; a
              phone of "ask at the bar" is a fact to read, and nothing is handed to `openURL`
              that was built from text that failed. */}
          {address !== null ? (
            <LinkRow
              label={t('field.address')}
              value={address}
              leads={{ url: mapsSearchUrl(address, Platform.OS), open: () => openAddressInMaps(address) }}
              announce={t('centre.showAddress', { address })}
              under={ownLine('address', true)}
              styles={styles}
              scheme={scheme}
            />
          ) : (
            hiddenRow('address', t('field.address'))
          )}
          {phone !== null ? (
            <LinkRow
              label={t('field.phone')}
              value={phone}
              leads={telHref === null ? null : { url: telHref, open: openContactUrl }}
              announce={t('centre.call', { phone })}
              mono
              under={ownLine('phone', telHref !== null)}
              styles={styles}
              scheme={scheme}
            />
          ) : (
            hiddenRow('phone', t('field.phone'))
          )}
          {email !== null ? (
            <LinkRow
              label={t('field.email')}
              value={email}
              leads={mailHref === null ? null : { url: mailHref, open: openContactUrl }}
              announce={t('centre.mail', { email })}
              under={ownLine('email', mailHref !== null)}
              styles={styles}
              scheme={scheme}
            />
          ) : (
            hiddenRow('email', t('field.email'))
          )}
          {hours !== null ? (
            <FactRow label={t('field.openingHours')} value={hours} under={ownLine('opening_hours')} styles={styles} />
          ) : (
            hiddenRow('opening_hours', t('field.openingHours'))
          )}
          {siteWeb !== null ? (
            <LinkRow
              label={t('field.website')}
              value={siteWeb}
              leads={isOpenableWebsite(siteWeb) ? { url: siteWeb, open: openWebsite } : null}
              announce={t('common.open', { name: siteWeb })}
              under={ownLine('website', isOpenableWebsite(siteWeb))}
              styles={styles}
              scheme={scheme}
            />
          ) : (
            hiddenRow('website', t('field.website'))
          )}
          {country !== null ? (
            <FactRow label={t('field.country')} value={country} under={ownLine('country')} styles={styles} />
          ) : (
            hiddenRow('country', t('field.country'))
          )}
        </View>
      )}
      {hasServices && (
        <View>
          <Text style={styles.centerSectionTitle}>{t('place.services')}</Text>
          {services !== null ? (
            <FactRow label={t('field.services')} value={services} under={ownLine('services')} styles={styles} />
          ) : (
            hiddenRow('services', t('field.services'))
          )}
          {agencies !== null ? (
            <FactRow label={t('field.agenciesShort')} value={agencies} under={ownLine('agencies')} styles={styles} />
          ) : (
            hiddenRow('agencies', t('field.agenciesShort'))
          )}
        </View>
      )}
    </View>
  );

  // **Where it goes** (#196), once both the sites and the logbook have answered: the diver's own sites
  // lead, so a list drawn before its dives would change its order under the finger. A logbook that
  // could not be read has answered too, and the list stands without the counts.
  const goesTo = sites.resolved && logbookResolved ? centerSiteRows(center, sites.sites, dives) : [];

  const pickThisCenter = () =>
    once(() => {
      if (pickToken !== undefined) completePlacePick(pickToken, { id: center.id, name: center.name ?? '' }, depthParam(params.depth, 2));
    });

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <View style={styles.detailTopBar}>
        <BackButton styles={styles} onPress={back} />
        <View style={styles.detailTopActions}>
          <PlaceTopWord
            scheme={scheme}
            kind="center"
            id={center.id}
            state={state}
            name={centerLabel(center)}
            region={formatRegionLine(country, null)}
            signedIn={viewer.signedIn}
          />
        </View>
      </View>
      <ScrollView
        style={styles.centerScroll}
        // Over a footer the content ends in plain air: the footer is the one that clears the home indicator.
        contentContainerStyle={[styles.centerContent, { paddingBottom: footed ? 24 : screenBottomInset(insets.bottom) }]}
      >
        {header}
        {/* **Reviews** (#43): after what the centre says of itself, before where it goes. */}
        <ReviewsSection
          kind="center"
          id={center.id}
          data={reviews.kind === 'ready' ? reviews.data : null}
          scheme={scheme}
          units={units}
          onMore={reviewActions.open}
          onAgain={reviews.kind === 'failed' && reviews.lost ? reviews.again : undefined}
        />
        <CenterSitesSection rows={goesTo} units={units} styles={styles} />
        {/* **Your dives with them** (#166, the owner's call of 2026-12-15): as a site's page ends —
            the two latest and, from the third, a row to the page of them all. */}
        <PlaceDivesSection
          dives={myDives}
          numbers={numbers}
          shapes={shapes}
          scheme={scheme}
          units={units}
          styles={styles}
          title={t('centre.yourDivesWithThemCount', { count: myDives.length })}
          allLabel={t('centre.allDivesWithThem', { count: myDives.length })}
          allHref={`/center/${center.id}/dives`}
        />
        {/* **The credit at the page's foot** (#93, the owner's call: in this PR): OpenStreetMap's line
            for a centre imported from it — the site page's component and rule (`creditLines`), told by
            the server-authored `source`, never by a missing creator. A centre has no research and no
            saved copy; a diver's own centre has no such line. Where the list of sites is from comes
            before it (#196), at any centre that has a list. */}
        <CreditLines lines={creditLines({ details: null, source: center.source, offlineCopyAt: null, listsSites: goesTo.length > 0 })} styles={styles} />
      </ScrollView>
      {reviewActions.sheets}
      {/* **The one thing to do with the place** (#157), as at the foot of a site's page. */}
      {footed && (
        <View style={[styles.formFooter, { paddingBottom: liftedBottomInset(insets.bottom, 24, false) }]}>
          {picking ? (
            <ActionButton kind="primary" label={t('picker.useThisCenter')} onPress={pickThisCenter} running={false} />
          ) : (
            <ActionButton kind="primary" label={t('dives.logDive')} onPress={() => logDive?.('center', center.id)} running={false} />
          )}
        </View>
      )}
    </View>
  );
}

/**
 * A fact that may also be a control — the website, the address, the number, the email.
 *
 * The caller decides whether the text is something the app will hand to the outside world
 * (`platform/openWebsite.ts`, `openContact.ts`, `mapsLink.ts`: §4.1's owners of that) and passes
 * `leads` only if it is. **`null` is a plain `FactRow`**: a bare `aquasplit.hr`, a phone of
 * "ask at the bar" is shown and not pressable, because a row that looked pressable and did
 * nothing is the dead control §0.6 objects to four separate times, and guessing a scheme on
 * another diver's behalf invents a fact about somebody else's shop.
 *
 * A pressable row ends in ↗ (#5): it opens outside Ponor — maps, the dialler, mail, the browser.
 * It announces what a press will do (`Call +385 21 555 0123`, `Open <address>`) rather than the
 * text alone — §0.6's rule for every navigation row on Settings, where "a row announced as a
 * bare name says nothing about where a tap would land".
 *
 * **`under`** (#55): `FactRow`'s slot — the line saying the field is the diver's own. It stands after
 * the link, never inside it: a control inside a link is one a screen reader cannot reach, and a press
 * meant for the line must not call the number.
 */
function LinkRow({
  label,
  value,
  leads,
  announce,
  mono = false,
  under,
  styles,
  scheme,
}: {
  label: string;
  value: string;
  /** Where the press leads and what hands it over, or `null` for a value that opens nothing. */
  leads: { url: string; open: (url: string) => unknown } | null;
  announce: string;
  mono?: boolean;
  under?: ReactNode;
  styles: Styles;
  scheme: ColorScheme;
}) {
  if (leads === null) return <FactRow label={label} value={value} mono={mono} under={under} styles={styles} />;
  return (
    <>
      <Pressable
        {...outsideLink(leads.url, leads.open)}
        style={pressedStyle(styles, 'row', styles.formField)}
        accessibilityLabel={announce}
      >
        <View style={styles.centerLinkRow}>
          <Text style={styles.factLabel}>{label}</Text>
          <View style={styles.formFieldEnd}>
            <Text style={mono ? styles.centerFactFigure : styles.centerFactValue}>{value}</Text>
            {/* ↗ leaves Ponor (#5): after the value, on its first line (`centerLinkMark`). */}
            <View style={styles.centerLinkMark}>
              <RowMark kind="out" scheme={scheme} />
            </View>
          </View>
        </View>
      </Pressable>
      {under}
    </>
  );
}
