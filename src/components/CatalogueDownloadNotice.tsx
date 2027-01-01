import { useRef, useState } from 'react';
import { Text, View } from 'react-native';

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
 * show an empty one. The Map, *Dive sites*, *Dive centres*, the search page that opens them, and the pages a
 * dive's place is chosen on, the list's and the map's.
 * Whoever draws it has asked `useCatalogueDownload` and been told `failed`.
 *
 * **The press is the engine's own request** (`cloud/syncEngine.ts`), so a guest's brings the catalogue and
 * a member's is a whole sync, and one made while a cycle runs waits behind it. The card goes as soon as a
 * page has landed, because the download is running again then and not failed.
 *
 * **A press is answered.** The ring stands long enough to be seen (`RING_AT_LEAST_MS`), and the first try that
 * was asked for and failed changes the words; the next ones have the ring. Ponor's own retries change
 * nothing here, as `useCatalogueDownload` has it. The words name no cause (#8).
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
  const [running, setRunning] = useState(false);
  // How the last try the diver asked for ended; null until one has.
  const [answer, setAnswer] = useState<SyncOutcome | null>(null);
  // The double-press guard: the disabled pill is a render behind the press it follows.
  const asking = useRef(false);

  const ask = async () => {
    if (asking.current) return;
    asking.current = true;
    setRunning(true);
    try {
      const [outcome] = await Promise.all([syncEngine.request(), new Promise((seen) => setTimeout(seen, RING_AT_LEAST_MS))]);
      setAnswer(outcome);
    } finally {
      asking.current = false;
      setRunning(false);
    }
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
