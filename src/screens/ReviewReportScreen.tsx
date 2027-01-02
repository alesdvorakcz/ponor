import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ReportForm } from '../components/ReportForm';
import { reviewReported, reviewToReport } from '../components/review/reviewReports';
import { db } from '../db/client';
import { queueReport } from '../db/reportQueue';
import { METADATA_SEPARATOR } from '../format/display';
import { t, useT } from '../i18n';
import { leaveTo } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { screenTopInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * **Reporting a review** (#43, strip 8 of board b43) — `/review/[id]/report`, from the ⋯ on it. The page a place
 * has since #57, with the same four reasons and the same queue on the phone, so it needs no signal either; whose
 * review it is and where stand where the place's name did.
 *
 * Reviews are not kept on the phone, so the page knows only the one it was opened about (`reviewToReport`). After
 * a reload in a browser it has none, and says to open it again from the review.
 */
export default function ReviewReportScreen({ id }: { id: string }) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const insets = useSafeAreaInsets();
  const about = reviewToReport(id);
  const back = () => leaveTo('/search');

  const cancel = (
    <Pressable style={pressedStyle(styles, 'dim', styles.newPlaceBack)} onPress={back} accessibilityRole="button" accessibilityLabel={t('back.cancelLabel')}>
      <Text style={styles.newPlaceBackLabel}>{t('back.cancel')}</Text>
    </Pressable>
  );

  if (about === null) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        {cancel}
        <View style={styles.centerFill}>
          <Text style={styles.messageText}>{t('review.reportGone')}</Text>
        </View>
      </View>
    );
  }

  return (
    <ReportForm
      title={t('review.act.report')}
      name={[about.who, about.at].filter((part) => part !== null).join(METADATA_SEPARATOR)}
      where={about.place}
      hint={t('review.reportHint')}
      cancel={cancel}
      onSend={(report) => queueReport(db, { kind: 'review', placeId: about.id, ...report })}
      onSent={() => {
        reviewReported(about.id);
        back();
      }}
      scheme={scheme}
    />
  );
}
