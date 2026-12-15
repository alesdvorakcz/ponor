import { type ReactNode } from 'react';
import { router } from 'expo-router';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DiveRow } from '../DiveRow';
import { logbookUnreadable } from '../../domain/logbook';
import { type ProfilePoint } from '../../domain/profile';
import { type Dive } from '../../domain/types';
import { type UnitSystem } from '../../format/units';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { screenBottomInset, screenTopInset, type Styles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';

/**
 * **Every dive at one place** — what a place page's *All N dives* row opens: `/site/[id]/dives`
 * (#93 strip 10's pick A) and `/center/[id]/dives` (#166). *Back*, the title, the place's name in
 * the summary's muted line, the logbook's error when there is one, then every dive the caller hands
 * over as the logbook's own rows, in the order given (newest first), each opening its dive. No
 * averages over them: strip 10 left the canvas's two out, and an average depth would take no band
 * colour anyway (§0.1).
 *
 * The screen around it finds the place and its dives and keeps its own not-found states; this is
 * the page once the place is there.
 */
export function PlaceDivesPage({
  title,
  name,
  dives,
  numbers,
  shapes,
  logbookError,
  scheme,
  units,
  styles,
  backButton,
}: {
  title: string;
  name: string;
  dives: readonly Dive[];
  numbers: ReadonlyMap<string, number>;
  shapes: ReadonlyMap<string, ProfilePoint[]>;
  logbookError: unknown;
  scheme: ColorScheme;
  units: UnitSystem;
  styles: Styles;
  /** *Back*, already stood in the column by the screen (`pageColumn` around `PlaceDivesBack`). The
   * screen draws the same element in its not-found branch, which is where `pageColumnParity` reads it:
   * a prop is out of the guard's sight here, so hand over that one element, not one written inline. */
  backButton: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const header = (
    <View style={styles.siteDivesHead}>
      <Text style={styles.siteHeading}>{title}</Text>
      <Text style={styles.siteSummary}>{name}</Text>
      {logbookError !== undefined && <Text style={styles.siteSummary}>{logbookUnreadable()}</Text>}
    </View>
  );
  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      {backButton}
      <FlatList
        style={styles.siteScroll}
        data={dives}
        keyExtractor={(dive) => dive.id}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <DiveRow
            dive={item}
            number={numbers.get(item.id)}
            points={shapes.get(item.id)}
            scheme={scheme}
            units={units}
            onPress={(diveId) => router.push(`/dive/${diveId}`)}
          />
        )}
        // Pushed over the tab bar, so the list runs to the bottom of the display (`screenBottomInset`).
        contentContainerStyle={[styles.siteDivesContent, { paddingBottom: screenBottomInset(insets.bottom) }]}
      />
    </View>
  );
}

/** The way back from either page: *Back*, popping to where the page was opened from. The screen stands
 * it in the column (`pageColumn`), where `pageColumnParity` can see it. */
export function PlaceDivesBack({ styles, onPress }: { styles: Styles; onPress: () => void }) {
  return (
    <Pressable style={pressedStyle(styles, 'dim', styles.detailBack)} onPress={onPress} accessibilityRole="button" accessibilityLabel={t('back.anyLabel')}>
      <Text style={styles.detailBackLabel}>{t('back.any')}</Text>
    </Pressable>
  );
}
