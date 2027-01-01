import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { pictureCredit } from '../../format/pictureCredit';
import { type ShownPicture } from '../../hooks/useSitePicture';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { PictureSheet } from './PictureSheet';

/** The preview is 24 points wide, drawn over a whole screen: this takes the steps between them out. */
const PREVIEW_BLUR = 1;

/**
 * **A place's own picture with its credit under it** (#267). The whole picture, as tall as it is: the file carries its
 * own blurred top (`scripts/pictures/file.mjs`), and `behind` says how much of that is seen, the phone's top and the
 * page's bar. Null stands it in the page as a card.
 *
 * **The page is laid out before the file is here** (the owner's pick 2 A): the height is known from the first frame,
 * and the preview that came with the place stands in until the file does. It stays when the file cannot be had, with
 * one sentence. The sentence names no cause, since a phone cannot tell a missing signal from a server that is down.
 *
 * **The credit cannot be switched off**: CC BY and CC BY-SA ask for it beside the picture. A press on either opens
 * whose it is, the licence and the original.
 */
export function PlacePicture({
  shown: { picture, uri, failed },
  name,
  scheme,
  behind,
  onEnd,
}: {
  shown: ShownPicture;
  name: string;
  scheme: ColorScheme;
  behind: number | null;
  /** Where the picture ends, from the top of the page. */
  onEnd?: (height: number) => void;
}) {
  const styles = useStyles(scheme);
  const [asked, setAsked] = useState(false);
  const credit = pictureCredit(picture);
  const file = { aspectRatio: picture.width / picture.height };
  return (
    <>
      <Pressable
        style={pressedStyle(styles, 'dim', styles.picturePress)}
        onPress={() => setAsked(true)}
        accessibilityRole="imagebutton"
        accessibilityLabel={t('picture.heard', { name, credit })}
        accessibilityHint={t('picture.hint')}
      >
        <View
          style={[styles.picture, behind === null ? styles.pictureCard : { paddingTop: behind }]}
          onLayout={({ nativeEvent }) => onEnd?.(nativeEvent.layout.height)}
        >
          <View style={{ aspectRatio: picture.width / (picture.height - picture.top) }}>
            {uri === null && picture.preview !== null && (
              <Image source={{ uri: `data:image/webp;base64,${picture.preview}` }} blurRadius={PREVIEW_BLUR} style={[styles.pictureFile, file]} />
            )}
            {uri !== null && <Image source={{ uri }} style={[styles.pictureFile, file]} />}
          </View>
          {failed && (
            <View style={styles.pictureMissing}>
              <Text style={styles.pictureMissingText}>{t('picture.couldntLoad')}</Text>
            </View>
          )}
        </View>
        <Text style={styles.pictureCredit}>{credit}</Text>
      </Pressable>
      <PictureSheet scheme={scheme} picture={picture} visible={asked} onClose={() => setAsked(false)} />
    </>
  );
}
