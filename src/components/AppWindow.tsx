import { useState, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useRailFold } from '../hooks/railFoldContext';
import { canFoldRail, windowLayout } from '../hooks/useWideLayout';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { AppRail } from './AppRail';
import { coveredProps } from './covered';

interface AppWindowProps {
  scheme: ColorScheme;
  /** The root `Stack`: every page of the app. */
  children: ReactNode;
}

/**
 * **The rail and the pages beside it** (#143): the root layout's frame. Anywhere but on a phone the four tabs
 * are a column on the left that no page covers, and the tab navigators hide their own bar
 * (`(tabs)/_layout`).
 *
 * The pages' container is keyed and always here, rail or not, and that is what keeps every screen
 * mounted, and a half-written dive with it, when an iPad turns, a browser window is dragged across
 * the line or the rail is folded. It has a safe area of its own, so a page never clears an edge
 * that only the rail touches.
 */
export function AppWindow({ scheme, children }: AppWindowProps) {
  const styles = makeStyles(scheme);
  const { width } = useWindowDimensions();
  const layout = windowLayout(width, useRailFold().folded);
  // The rail opened over the pages, where it has no room beside them.
  const [covered, setCovered] = useState(false);
  return (
    <View style={styles.windowRow}>
      {layout.rail !== 'none' && <AppRail key="rail" scheme={scheme} rail={layout.rail} foldable={canFoldRail(width)} onCover={setCovered} />}
      <View key="pages" testID="app-pages" style={styles.windowPages} {...coveredProps(covered)}>
        <SafeAreaProvider>{children}</SafeAreaProvider>
      </View>
    </View>
  );
}
