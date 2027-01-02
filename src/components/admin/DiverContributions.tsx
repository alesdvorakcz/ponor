import { useState, type ReactNode } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';

import type { AdminDiverDetail, DiverPlace, DiverReview, DiverSuggestion } from '../../cloud/admin';
import type { AdminItemRef } from '../../domain/adminRoute';
import type { PlaceKind } from '../../domain/placePicker';
import { compareRows, shortDate } from '../../format/adminFormat';
import { formatDiveDate, formatRating, METADATA_SEPARATOR, unnamedCenter, unnamedSite } from '../../format/display';
import { t, useT, type TranslationKey } from '../../i18n';
import type { AdminSlotContext } from '../../screens/AdminScreen';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { RowMark } from '../RowMark';
import { ActionButton } from '../ActionButton';
import { ClusterLabel } from './AdminRows';
import { countryDivesLine, placeKicker } from './PlacesList';

/** How many rows of each list show before *Show all*. */
export const SHOWN = 5;

const unnamedOf = (kind: PlaceKind): string => (kind === 'center' ? unnamedCenter() : unnamedSite());
const nameOf = (name: string | null, kind: PlaceKind): string => (name !== null && name.trim() !== '' ? name : unnamedOf(kind));
const withDay = (head: string, iso: string | null): string => {
  const day = shortDate(iso);
  return day === '' ? head : [head, day].join(METADATA_SEPARATOR);
};

/** What a place row says under its name: *into X* for a merged one, else *Croatia · 14 dives*. */
function placeSub(place: DiverPlace): string {
  if (place.status === 'merged') return place.mergedIntoName === null ? '' : t('admin.places.rowInto', { name: place.mergedIntoName });
  return countryDivesLine(place.country, place.dives);
}

/** The labels of the fields a suggestion changes, the way a suggestion's own page labels them (a key with no label is itself). */
function fieldsLine(kind: PlaceKind, keys: readonly string[]): string {
  const sent = Object.fromEntries(keys.map((key) => [key, null]));
  return compareRows(kind, sent, null, {})
    .map((row) => row.label)
    .join(METADATA_SEPARATOR);
}

function MiniRow({
  kicker,
  name,
  sub,
  spoken,
  onOpen,
}: {
  kicker: string;
  name: string;
  sub: string;
  /** What a screen reader hears; only a row that opens has one. */
  spoken: string;
  onOpen: (() => void) | null;
}) {
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const text = (
    <View style={styles.adminMiniRowText}>
      <Text style={styles.adminRowKicker}>{kicker}</Text>
      <Text style={styles.adminRowName}>{name}</Text>
      {sub !== '' && (
        <Text style={styles.adminMiniRowSub} numberOfLines={2}>
          {sub}
        </Text>
      )}
    </View>
  );
  if (onOpen === null) return <View style={styles.adminMiniRow}>{text}</View>;
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.adminMiniRow)}
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={spoken}
    >
      {text}
      <View style={styles.rowMarkAfterGap}>
        <RowMark kind="page" scheme={scheme} />
      </View>
    </Pressable>
  );
}

/** A list with its label and total, five rows and *Show all N* — which shows the rest in place and goes. The server sends at most the newest 200, so when the total is more than that the button says *Show the newest N of M* instead. */
function Section<T>({
  label,
  total,
  items,
  busy,
  render,
}: {
  label: string;
  total: number;
  items: readonly T[];
  busy: boolean;
  render: (item: T) => ReactNode;
}) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const more = !all && total > SHOWN && items.length > SHOWN;
  return (
    <>
      <View style={styles.adminClusterCount}>
        <ClusterLabel text={label} />
        <Text style={styles.adminClusterTotal}>{total}</Text>
      </View>
      <View>{(all ? items : items.slice(0, SHOWN)).map(render)}</View>
      {more && (
        <View style={styles.adminShowAll}>
          <ActionButton kind="secondary" label={
              total > items.length
                ? t('admin.divers.showNewest', { shown: items.length, count: total })
                : t('admin.divers.showAll', { count: total })
            } onPress={() => setAll(true)} busy={busy} running={false} />
        </View>
      )}
    </>
  );
}

const placePage = (placeKind: PlaceKind, id: string): AdminItemRef => ({ kind: 'place-page', placeKind, id });

/**
 * **What a diver added** (#56), under the record on their page: the places they put in the community
 * the suggestions they sent and, since #43, the reviews they wrote, newest first, five of each and *Show all N*.
 * A review opens under Divers whatever it stands at, which is how a hidden one is found and shown again. A place opens in
 * *Places*, a waiting suggestion in *Waiting* (where it is acted on), a decided one as its place — each
 * with a history entry (`ctx.goTo`), so Back returns to the diver. A place the admin turned down, and a
 * suggestion whose place is gone, cannot be opened (the server shows neither), and carry no mark. An
 * empty list is not drawn.
 */
export function DiverContributions({ diver, ctx, busy }: { diver: AdminDiverDetail; ctx: AdminSlotContext; busy: boolean }) {
  useT();
  return (
    <>
      <Section
        label={t('admin.divers.placesAdded')}
        total={diver.placesTotal}
        items={diver.places}
        busy={busy}
        render={(place: DiverPlace) => {
          const kicker = placeKicker(place.kind, place.status);
          const name = nameOf(place.name, place.kind);
          return (
            <MiniRow
              key={`${place.kind}:${place.id}`}
              kicker={withDay(kicker, place.createdAt)}
              name={name}
              sub={placeSub(place)}
              spoken={t('admin.places.rowSpoken', { kicker, name })}
              onOpen={place.status === 'notAdded' ? null : () => ctx.goTo('places', placePage(place.kind, place.id))}
            />
          );
        }}
      />
      <Section
        label={t('admin.divers.suggestionsSent')}
        total={diver.editsTotal}
        items={diver.edits}
        busy={busy}
        render={(edit: DiverSuggestion) => {
          const head = [
            t(`admin.divers.suggestionKicker.${edit.placeKind === 'center' ? 'centre' : 'site'}` as TranslationKey),
            ...(edit.status === null ? [] : [t(`admin.divers.suggestionState.${edit.status}` as TranslationKey)]),
          ].join(METADATA_SEPARATOR);
          const name = nameOf(edit.placeName, edit.placeKind);
          const gone = edit.placeName === null && edit.placeStatus === null;
          const opens = gone || edit.placeStatus === 'private'
            ? null
            : edit.status === 'open'
              ? () => ctx.goTo('waiting', { kind: 'suggestion', placeKind: edit.placeKind, id: edit.id })
              : () => ctx.goTo('places', placePage(edit.placeKind, edit.placeId));
          return (
            <MiniRow
              key={`${edit.placeKind}:${edit.id}`}
              kicker={withDay(head, edit.createdAt)}
              name={name}
              sub={fieldsLine(edit.placeKind, edit.fields)}
              spoken={t('admin.places.rowSpoken', { kicker: head, name })}
              onOpen={opens}
            />
          );
        }}
      />
      <Section
        label={t('admin.divers.reviewsWritten')}
        total={diver.reviewsTotal}
        items={diver.reviews}
        busy={busy}
        render={(review: DiverReview) => {
          const head = [
            t(`admin.divers.reviewKicker.${review.placeKind === 'center' ? 'centre' : 'site'}` as TranslationKey),
            ...(review.state === 'public' ? [] : [t(`admin.divers.reviewState.${review.state}` as TranslationKey)]),
          ].join(METADATA_SEPARATOR);
          const name = nameOf(review.placeName, review.placeKind);
          return (
            <MiniRow
              key={review.id}
              kicker={review.day === null ? head : [head, formatDiveDate(review.day)].join(METADATA_SEPARATOR)}
              name={name}
              sub={[formatRating(review.rating), review.words].filter((part) => part !== null).join(METADATA_SEPARATOR)}
              spoken={t('admin.places.rowSpoken', { kicker: head, name })}
              onOpen={() => ctx.goTo('divers', { kind: 'review', placeKind: review.placeKind, id: review.id })}
            />
          );
        }}
      />
    </>
  );
}
