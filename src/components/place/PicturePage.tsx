import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { Platform, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type ShownPicture } from '../../hooks/useSitePicture';
import { useWindowLayout } from '../../hooks/useWideLayout';
import { PAGE_BAR, screenTopInset } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { PictureLayers, PlacePicture } from './PlacePicture';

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
 * A browser brings what Tab has come to just inside the top of what scrolls, which on this page is behind the bar. The
 * word is the browser's own, and React Native has no name for it.
 */
const clearOfTheBar = (room: number): ViewStyle | null => (Platform.OS === 'web' ? ({ scrollPaddingTop: room } as object) : null);

/**
 * **A page that may open with a place's picture** (#267, DESIGN.md §0.6; the owner's pick 1 B): a site's, and a dive's
 * at it. It owns what the two share, the bar, the scroll and the foot, and where the picture stands.
 *
 * **On a phone the picture runs on behind the bar**, to the top of the screen. The bar's words are light on it, in the
 * light theme too, and so are the phone's own. **What they stand on stands still**: the bar has the picture's own dark
 * top for its ground, and the picture goes under it, since a bare sky is no ground for light words. Once the picture
 * has gone from under the bar, the bar gets the page's ground and the page's ink.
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
  const room = top + PAGE_BAR;
  // Kept in both layouts: a window made narrow under a scrolled page opens this one in the middle of the page.
  const at = useRef<{ offset: number; ends: number | null }>({ offset: 0, ends: null });
  const [past, setPast] = useState(false);
  const moved = (now: Partial<typeof at.current>) => {
    at.current = { ...at.current, ...now };
    setPast(at.current.ends !== null && at.current.offset > at.current.ends - room);
  };
  const scroll = {
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => moved({ offset: nativeEvent.contentOffset.y }),
    scrollEventThrottle: 16,
  };

  if (shown === null || !onPhone) {
    return (
      <View style={[styles.screen, { paddingTop: top }]}>
        {bar({ scheme, overPicture: false })}
        <ScrollView key="page" style={scrollStyle} contentContainerStyle={contentStyle} {...scroll}>
          {shown !== null && <PlacePicture shown={shown} name={name} scheme={scheme} behind={null} />}
          {children}
        </ScrollView>
        {foot}
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {!past && <LightStatusBar />}
      {/* Before the page in the order it is read and tabbed through, as on every page; over it by its zIndex. */}
      <View style={[styles.pictureBar, past && styles.pictureBarSolid, { paddingTop: top }]}>
        {!past && (
          <View style={[styles.pictureBarGround, { paddingTop: room }]}>
            <PictureLayers shown={shown} scheme={scheme} />
          </View>
        )}
        {bar({ scheme: past ? scheme : 'dark', overPicture: !past })}
      </View>
      <ScrollView key="page" style={[scrollStyle, clearOfTheBar(room)]} contentContainerStyle={[contentStyle, { paddingTop: 0, gap: 0 }]} {...scroll}>
        <PlacePicture shown={shown} name={name} scheme={scheme} behind={room} onEnd={(ends) => moved({ ends })} />
        {children}
      </ScrollView>
      {foot}
    </View>
  );
}
