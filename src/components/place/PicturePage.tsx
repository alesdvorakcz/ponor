import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type ShownPicture } from '../../hooks/useSitePicture';
import { useWindowLayout } from '../../hooks/useWideLayout';
import { PAGE_BAR, screenTopInset } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { PlacePicture } from './PlacePicture';

/** What the bar stands on: the page, or a picture, where its words are light in both themes. */
export interface BarGround {
  scheme: ColorScheme;
  overPicture: boolean;
}

/** The phone's own clock and battery, light over a picture. Only on the page in front: the next one has its own ground. */
function LightStatusBar() {
  return useIsFocused() ? <StatusBar style="light" /> : null;
}

/**
 * **A page that may open with a place's picture** (#267, DESIGN.md §0.6; the owner's pick 1 B): a site's, and a dive's
 * at it. It owns what the two share, the bar, the scroll and the foot, and where the picture stands.
 *
 * **On a phone the picture runs on behind the bar**, to the top of the screen. The bar's words are light on it, in the
 * light theme too, and so are the phone's own. Once the picture has gone from under the bar, the bar gets the page's
 * ground and the page's ink, so that no words run through it.
 *
 * **In a window with the rail** the picture is a card in the page's column, under a bar that is the page's own. **A
 * page without a picture** is laid out as it always was.
 */
export function PicturePage({
  shown,
  name,
  scheme,
  bar,
  scrollStyle,
  contentStyle,
  children,
  foot,
}: {
  shown: ShownPicture | null;
  /** The place the picture is of, for who hears it. */
  name: string;
  scheme: ColorScheme;
  bar: (ground: BarGround) => ReactNode;
  scrollStyle: StyleProp<ViewStyle>;
  contentStyle: StyleProp<ViewStyle>;
  children: ReactNode;
  foot?: ReactNode;
}) {
  const styles = useStyles(scheme);
  const top = screenTopInset(useSafeAreaInsets().top);
  const onPhone = useWindowLayout().rail === 'none';
  const [pictureEnds, setPictureEnds] = useState<number | null>(null);
  const [past, setPast] = useState(false);

  if (shown === null || !onPhone) {
    return (
      <View style={[styles.screen, { paddingTop: top }]}>
        {bar({ scheme, overPicture: false })}
        <ScrollView style={scrollStyle} contentContainerStyle={contentStyle}>
          {shown !== null && <PlacePicture shown={shown} name={name} scheme={scheme} behind={null} />}
          {children}
        </ScrollView>
        {foot}
      </View>
    );
  }

  const room = top + PAGE_BAR;
  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPast(pictureEnds !== null && nativeEvent.contentOffset.y > pictureEnds - room);
  };
  return (
    <View style={styles.screen}>
      {!past && <LightStatusBar />}
      <ScrollView style={scrollStyle} contentContainerStyle={[contentStyle, { paddingTop: 0, gap: 0 }]} onScroll={onScroll} scrollEventThrottle={16}>
        <PlacePicture shown={shown} name={name} scheme={scheme} behind={room} onEnd={setPictureEnds} />
        {children}
      </ScrollView>
      <View style={[styles.pictureBar, past && styles.pictureBarSolid, { paddingTop: top }]}>
        {bar({ scheme: past ? scheme : 'dark', overPicture: !past })}
      </View>
      {foot}
    </View>
  );
}
