import { useRef, useState } from 'react';
import { Text, View, useColorScheme } from 'react-native';

import { unblockDiver, type Block } from '../cloud/reviews';
import { reviewsChanged } from '../cloud/reviewsChanged';
import { cloud } from '../cloud/supabase';
import { useAuthSession } from '../cloud/useAuthSession';
import { OutlinePill } from '../components/OutlinePill';
import { Signature } from '../components/ReviewCard';
import { SettingsPage } from '../components/SettingsPage';
import { reviewSignature } from '../format/reviewFormat';
import { useBlocks } from '../hooks/useReviews';
import { t, useT } from '../i18n';
import { backToAccountData } from '../navigation/leaveScreen';
import { resolveScheme } from '../theme/resolve';
import { useStyles } from '../theme/useStyles';

/**
 * **Blocked divers** (#43, strip 8 of board b43) — `/blocked`, from *Account & data*, whose row stands there only
 * while somebody is blocked. Each with *Unblock*, at once and without a question: it undoes itself by blocking
 * again. What they wrote is back on every page that is open (`reviewsChanged`).
 */
export default function BlockedDiversScreen() {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const { session, resolved } = useAuthSession();
  const blocks = useBlocks(session !== null);
  const [running, setRunning] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);

  const unblock = async (block: Block) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRunning(block.id);
    setFailed(false);
    try {
      if (!cloud.configured) throw new Error('no backend in this build');
      await unblockDiver(cloud.client, block.id);
      reviewsChanged();
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setRunning(null);
    }
  };

  const guest = resolved && session === null;
  const rows = blocks.kind === 'ready' && !guest ? blocks.data : [];
  return (
    <SettingsPage title={t('review.blocked.title')} scheme={scheme} onBack={backToAccountData}>
      <View>
        <View style={styles.settingsCaption}>
          <Text style={styles.settingsCaptionText}>
            {guest || (blocks.kind === 'ready' && rows.length === 0) ? t('review.blocked.none') : t('review.blocked.line')}
          </Text>
          {failed && <Text style={styles.settingsCaptionText}>{t('review.blocked.failed')}</Text>}
        </View>
        {!guest && blocks.kind === 'failed' && (
          <View style={styles.reviewFailed}>
            <Text style={styles.siteSummary}>{t('review.blocked.notLoaded')}</Text>
            <OutlinePill label={t('map.tryAgain')} onPress={blocks.again} scheme={scheme} />
          </View>
        )}
        {rows.map((block) => (
          <View key={block.id} style={styles.blockedRow}>
            <View style={styles.blockedWho}>
              <Signature review={block} scheme={scheme} />
            </View>
            <OutlinePill
              label={t('review.blocked.unblock')}
              announce={t('review.blocked.unblockWho', { who: reviewSignature(block).who })}
              onPress={() => void unblock(block)}
              scheme={scheme}
              disabled={running !== null}
              running={running === block.id}
            />
          </View>
        ))}
      </View>
    </SettingsPage>
  );
}
