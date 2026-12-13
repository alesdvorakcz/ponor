import { router, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DiveRow } from '../components/DiveRow';
import { useDives } from '../db/useDives';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useDiveSites } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { divesAtSite } from '../domain/siteDives';
import { unnamedSite } from '../format/display';
import { t, useT } from '../i18n';
import { leaveTo } from '../navigation/leaveScreen';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { makeStyles, screenBottomInset, screenTopInset } from '../theme/styles';

/**
 * **Every dive at one place** (`/site/[id]/dives`, #93 strip 10's pick A) — what the site page's
 * *All N dives here* row opens, once a place has more dives than the page shows (`DIVES_SHOWN`).
 *
 * *Back*, the title *Your dives here*, the place's name in the summary's muted line, then every dive
 * at the place (`divesAtSite`) as the logbook's own rows, in the logbook's own order — newest first,
 * a day the diver ordered by hand included — each opening its dive. No averages over them: strip 10
 * left the canvas's two out, and an average depth would take no band colour anyway (§0.1).
 *
 * The site page's three not-found states, for its reasons (§10): a place this phone does not hold, a
 * catalogue that could not be read, and one that has not answered yet are three different things.
 * *Back* returns to the page it came from, or to the place's page from a cold link.
 */
export default function SiteDivesScreen({ id: idProp }: { id?: string } = {}) {
  // A screen root: nothing above it re-renders on a change of language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const units = useUnitSystem();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = idProp ?? (Array.isArray(params.id) ? params.id[0] : params.id);

  const catalogue = useDiveSites();
  const { dives, numbers, error: logbookError } = useDives();
  // The rows' sparklines, read beside the dives and never blanking them (`DiveSiteScreen`'s reason).
  const { shapes } = useDiveSampleShapes();

  const back = () => leaveTo(id === undefined ? '/sites' : `/site/${id}`);
  const backButton = (
    <View style={styles.pageColumn}>
      <Pressable style={pressedStyle(styles, 'dim', styles.detailBack)} onPress={back} accessibilityRole="button" accessibilityLabel={t('back.anyLabel')}>
        <Text style={styles.detailBackLabel}>{t('back.any')}</Text>
      </Pressable>
    </View>
  );

  const site = catalogue.sites.find((row) => row.id === id);

  if (site === undefined) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        {backButton}
        <View style={styles.centerFill}>
          {catalogue.error !== undefined && <Text style={styles.messageText}>{catalogueUnreadable()}</Text>}
          {catalogue.error === undefined && catalogue.resolved && (
            <Text style={styles.messageText}>{t('site.notFound')}</Text>
          )}
        </View>
      </View>
    );
  }

  const header = (
    <View style={styles.siteDivesHead}>
      <Text style={styles.siteHeading}>{t('site.yourDivesHere')}</Text>
      <Text style={styles.siteSummary}>{site.name ?? unnamedSite()}</Text>
      {logbookError !== undefined && <Text style={styles.siteSummary}>{logbookUnreadable()}</Text>}
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      {backButton}
      <FlatList
        style={styles.siteScroll}
        data={divesAtSite(dives, site)}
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
