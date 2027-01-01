import { Text, View } from 'react-native';

import { beginAsking, useAskedDownload } from '../cloud/askedDownload';
import { keptLogbookRefused } from '../cloud/auth';
import { syncEngine, type SyncOutcome } from '../cloud/syncEngine';
import { t, useT } from '../i18n';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { OutlinePill } from './OutlinePill';

/**
 * How long the ring stands after a press at the least, in milliseconds. With no signal a try fails at once,
 * and a ring that is gone before it can be seen leaves a button that seems to do nothing.
 */
export const RING_AT_LEAST_MS = 600;

/**
 * **The first download of the catalogue failed, and the diver can ask for it again** (#106, board b106,
 * the owner's picks 1 B and 2 A): one card, wherever a device that never had the whole catalogue would
 * show an empty one. The Map, *Dive sites*, *Dive centres*, what the diver added (#150), the search page that
 * opens the three, and the pages a dive's place is chosen on, the list's and the map's.
 * Whoever draws it has asked `useCatalogueDownload` and been told `failed`.
 *
 * **The press is the engine's own request** (`cloud/syncEngine.ts`), so a guest's brings the catalogue and
 * a member's is a whole sync, and one made while a cycle runs waits behind it. The card goes as soon as a
 * page has landed, because the download is running again then and not failed.
 *
 * **A press is answered.** The ring stands long enough to be seen (`RING_AT_LEAST_MS`), and the first try that
 * was asked for and failed changes the words; the next ones have the ring. Ponor's own retries change
 * nothing here, as `useCatalogueDownload` has it. The words name no cause (#8). **The try and its answer are
 * the app's and not this card's** (`cloud/askedDownload.ts`): a card that is drawn anew goes on from there.
 */
export function CatalogueDownloadNotice({
  scheme,
  leading = false,
}: {
  scheme: ColorScheme;
  /** Nothing above the card brings a gap of its own: a title with no count under it, a search field. */
  leading?: boolean;
}) {
  useT();
  const styles = makeStyles(scheme);
  const { running, answer } = useAskedDownload();

  const ask = async () => {
    // Also the double-press guard: the disabled pill is a render behind the press it follows.
    const end = beginAsking();
    if (end === null) return;
    // `request` does not reject (§1). Should it ever, no ring may turn for the life of the app.
    const tried = syncEngine.request().catch((): SyncOutcome => ({ kind: 'failed' }));
    const [outcome] = await Promise.all([tried, new Promise((seen) => setTimeout(seen, RING_AT_LEAST_MS))]);
    end(outcome);
  };

  return (
    <View style={leading ? [styles.downloadNotice, styles.downloadNoticeLeading] : styles.downloadNotice}>
      <Text style={styles.downloadNoticeText} accessibilityLiveRegion="polite">
        {wording(answer)}
      </Text>
      <View style={styles.noticeAct}>
        <OutlinePill label={t('map.tryAgain')} running={running} onPress={() => void ask()} scheme={scheme} />
      </View>
    </View>
  );
}

function wording(answer: SyncOutcome | null): string {
  switch (answer?.kind) {
    // `skipped` is a keychain that would not be read: to whoever pressed, a try that failed. It answers again
    // once the phone is unlocked, and that is a return to the app, which tries by itself.
    case 'failed':
    case 'skipped':
      return t('map.downloadFailedAgain');
    // The try ended the session: the phone keeps another account's logbook (#115). A press that signs the
    // diver out says why, as a pull on the Dives list does.
    case 'refused':
      return keptLogbookRefused(answer.previous, answer.pending);
    default:
      return t('map.downloadFailed');
  }
}
