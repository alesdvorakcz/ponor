import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { useAuthSession } from '../cloud/useAuthSession';
import { ReportForm } from '../components/ReportForm';
import { db } from '../db/client';
import { queueReport } from '../db/reportQueue';
import { useDiveRegions } from '../db/useDiveRegions';
import { usePlaceRow } from '../db/usePlaceRow';
import { type PlaceKind } from '../domain/placePicker';
import { placeStateOf } from '../domain/placeState';
import { regionLineParts } from '../domain/sitePage';
import { markSuggestionSent } from '../domain/suggestion';
import { ACTIVE_CATALOGUE_STATUS, type DiveSite } from '../domain/types';
import { formatRegionLine, unnamedCenter, unnamedSite } from '../format/display';
import { t, useT } from '../i18n';
import { backToPlace } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenTopInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * **The report page** (#57, spec §6.4) — `/site/[id]/report` and `/center/[id]/report`, reached from a
 * public place's ⋯ sheet. It is the Suggest page's cousin: *Cancel*, the title, the place's name and where it
 * is, and the form a review's report shares (`ReportForm`).
 *
 * Send writes one row into the phone's queue (`queueReport`, which never needs signal), marks the place
 * for the one-time *Report sent* line on its page, and goes back; the queue is sent with the next sync.
 *
 * **When there is nothing to send, the page says why and does not pretend:** the place is not in the
 * phone's catalogue or is not public (a stale link, a race with a hide) → *nothing to report*, only
 * *Cancel*; the diver is suspended → the line names the address, whatever they choose. **A guest** never
 * reaches the page (the ⋯ sheet offers sign-in instead); one who does by a stale link sees *Reports come
 * from signed-in divers.* above a quiet Send — the same quiet button, so the page has one way to say no.
 */
export default function ReportScreen({ kind, id }: { kind: PlaceKind; id: string }) {
  // The subscription that repaints this screen when the diver changes the language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  const { resolved: authResolved } = useAuthSession();
  const viewer = usePlaceViewer();
  const regions = useDiveRegions();
  const { place, resolved } = usePlaceRow(kind, id);

  const cancel = (
    <Pressable style={pressedStyle(styles, 'dim', styles.newPlaceBack)} onPress={() => backToPlace(kind, id)} accessibilityRole="button" accessibilityLabel={t('back.cancelLabel')}>
      <Text style={styles.newPlaceBackLabel}>{t('back.cancel')}</Text>
    </Pressable>
  );

  // Reportable: in the catalogue, public as this viewer sees it, and live (not a row on its way to review).
  const reportable = place !== null && placeStateOf(place, viewer) === 'public' && place.status === ACTIVE_CATALOGUE_STATUS;
  if (!reportable) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        {cancel}
        <View style={styles.centerFill}>
          {resolved && authResolved && <Text style={styles.messageText}>{t('report.gone')}</Text>}
        </View>
      </View>
    );
  }

  const where =
    kind === 'site'
      ? (() => {
          const { country, region } = regionLineParts(place as DiveSite, regions.byId);
          return formatRegionLine(country, region?.name ?? null);
        })()
      : formatRegionLine(place.country, null);
  const name = place.name ?? (kind === 'site' ? unnamedSite() : unnamedCenter());

  return (
    <ReportForm
      title={t(`report.action.${kind}`)}
      name={name}
      where={where}
      hint={t('report.factsHint')}
      cancel={cancel}
      onSend={(report) => queueReport(db, { kind, placeId: place.id, ...report })}
      onSent={() => {
        markSuggestionSent(place.id, 'reported');
        backToPlace(kind, id);
      }}
      scheme={scheme}
    />
  );
}
