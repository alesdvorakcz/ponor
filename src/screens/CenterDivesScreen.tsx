import { useLocalSearchParams } from 'expo-router';
import { Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PlaceDivesBack, PlaceDivesPage } from '../components/place/PlaceDivesPage';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDives } from '../db/useDives';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useUnitSystem } from '../db/useUnitSystem';
import { divesWithCenter } from '../domain/centerDives';
import { catalogueUnreadable } from '../domain/logbook';
import { unnamedCenter } from '../format/display';
import { t, useT } from '../i18n';
import { leaveTo } from '../navigation/leaveScreen';
import { resolveScheme } from '../theme/resolve';
import { screenTopInset } from '../theme/styles';
import { useStyles } from '../theme/useStyles';

/**
 * **Every dive with one centre** (`/center/[id]/dives`, #166, the owner's call of 2026-12-15) — what
 * the centre page's *All N dives with them* row opens, once the diver has more dives with the centre
 * than the page shows (`DIVES_SHOWN`). `SiteDivesScreen`'s twin one table over: the same page
 * (`PlaceDivesPage`), titled *Your dives with them*, with every dive the centre page counts
 * (`divesWithCenter`, the two-tier rule) in the logbook's own order.
 *
 * The centre page's three not-found states, for its reasons (§10): a centre this phone does not hold,
 * a catalogue that could not be read, and one that has not answered yet are three different things.
 * *Back* returns to the page it came from, or to the centre's page from a cold link.
 */
export default function CenterDivesScreen({ id: idProp }: { id?: string } = {}) {
  // A screen root: nothing above it re-renders on a change of language (src/i18n).
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const units = useUnitSystem();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = idProp ?? (Array.isArray(params.id) ? params.id[0] : params.id);

  const catalogue = useDiveCenters();
  const { dives, numbers, error: logbookError } = useDives();
  // The rows' sparklines, read beside the dives and never blanking them (`DiveCenterScreen`'s reason).
  const { shapes } = useDiveSampleShapes();

  const backButton = (
    <View style={styles.pageColumn}>
      <PlaceDivesBack styles={styles} onPress={() => leaveTo(id === undefined ? '/centers' : `/center/${id}`)} />
    </View>
  );
  const center = catalogue.centers.find((row) => row.id === id);

  if (center === undefined) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        {backButton}
        <View style={styles.centerFill}>
          {catalogue.error !== undefined && <Text style={styles.messageText}>{catalogueUnreadable()}</Text>}
          {catalogue.error === undefined && catalogue.resolved && <Text style={styles.messageText}>{t('centre.notFound')}</Text>}
        </View>
      </View>
    );
  }

  return (
    <PlaceDivesPage
      title={t('centre.yourDivesWithThem')}
      name={center.name ?? unnamedCenter()}
      dives={divesWithCenter(dives, center)}
      numbers={numbers}
      shapes={shapes}
      logbookError={logbookError}
      scheme={scheme}
      units={units}
      styles={styles}
      backButton={backButton}
    />
  );
}
