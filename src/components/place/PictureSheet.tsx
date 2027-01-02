import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';

import { originalAt, type SitePicture } from '../../domain/sitePictures';
import { pictureAuthor, pictureKind, pictureLicence } from '../../format/pictureCredit';
import { t } from '../../i18n';
import { openWebsite } from '../../platform/openWebsite';
import { outsideLink } from '../../platform/outsideLink';
import { pressedStyle } from '../../theme/pressed';
import { INFO_SHEET_MAX_SHARE } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { RowMark } from '../RowMark';
import { useSheetCard } from '../sheetCard';

/** One line of the sheet: a fact, and what it is. With an address the line is a link, and its ↗ says so. */
function Line({ fact, what, address, scheme }: { fact: string; what: string; address: string | null; scheme: ColorScheme }) {
  const styles = useStyles(scheme);
  const words = (
    <View style={styles.recordSheetActionText}>
      <Text style={styles.recordSheetActionLabel}>{fact}</Text>
      <Text style={styles.recordSheetActionMeta}>{what}</Text>
    </View>
  );
  if (address === null) return <View style={styles.pictureSheetRow}>{words}</View>;
  return (
    <Pressable {...outsideLink(address, openWebsite)} style={pressedStyle(styles, 'card', styles.pictureSheetRow)} accessibilityLabel={`${fact}, ${what}`}>
      {words}
      {/* 10 after the words, not 24: the row's own gap taken back (#5). */}
      <View style={styles.pictureSheetMark}>
        <RowMark kind="out" scheme={scheme} />
      </View>
    </Pressable>
  );
}

/**
 * **Whose picture it is** (#267, board b267 strip 5): what it shows when that is not the place itself, the author, the
 * licence with its text, and the original. CC BY and CC BY-SA ask for all of it and for a word about what was changed.
 * It came with the place, so the sheet says it at sea too.
 */
export function PictureSheet({
  scheme,
  picture,
  plain,
  visible,
  onClose,
}: {
  scheme: ColorScheme;
  picture: SitePicture;
  /** The page shows the file without the blurred top. */
  plain: boolean;
  visible: boolean;
  onClose: () => void;
}) {
  const styles = useStyles(scheme);
  const card = useSheetCard(styles);
  const { height } = useWindowDimensions();
  const kind = pictureKind(picture);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        // pressable-parity: scrim
        style={styles.recordSheetScrim}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('info.close')}
      />
      <View style={[styles.recordSheet, card]} accessibilityViewIsModal>
        <View style={styles.recordSheetHeader}>
          <Text style={styles.recordSheetTitle}>{t('picture.sheet')}</Text>
        </View>
        {/* A large text size makes it longer than the screen, as an explanation is (`InfoSheet`). */}
        <ScrollView style={[styles.infoSheetBody, { maxHeight: height * INFO_SHEET_MAX_SHARE }]}>
          {kind !== null && <Line fact={kind} what={t('picture.shows')} address={null} scheme={scheme} />}
          <Line fact={pictureAuthor(picture)} what={picture.year === null ? t('picture.author') : `${t('picture.author')} · ${picture.year}`} address={null} scheme={scheme} />
          <Line fact={pictureLicence(picture)} what={t('picture.licence')} address={picture.licenceUrl} scheme={scheme} />
          {picture.source !== null && <Line fact={originalAt(picture.source)} what={t('picture.original')} address={picture.source} scheme={scheme} />}
          <Text style={styles.pictureSheetNote}>{t(plain ? 'picture.changedPlain' : 'picture.changed')}</Text>
        </ScrollView>
        <Pressable style={pressedStyle(styles, 'card', styles.recordSheetCancel)} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('info.close')}>
          <Text style={styles.recordSheetCancelLabel}>{t('info.close')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
