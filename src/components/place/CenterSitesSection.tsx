import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { CENTER_SITES_SHOWN, type CenterSiteRow } from '../../domain/centerSites';
import { type DiveSite } from '../../domain/types';
import { formatCenterSiteFacts, formatDistance, METADATA_SEPARATOR, unnamedSite } from '../../format/display';
import { type UnitSystem } from '../../format/units';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { type Styles } from '../../theme/styles';
import { PlaceRow } from './PlaceRow';

/**
 * ***Where it goes · 19*** (#196, DESIGN.md §0.6): the sites a centre goes to, on its page after
 * *Services* and before the diver's dives with it (the owner's pick 1 A on board b196). Up to five
 * stand whole; from six, the first five and *Show all 19*, which opens the rest in place as *Near you*
 * does in the picker, and stays open while the page does.
 *
 * **Nothing at all for a centre whose sites nobody knows** (pick 2 A), nine centres in ten. The website
 * has the nearest sites there; here the map is one press away, and what is near is not where it goes.
 *
 * `centerSiteRows` chooses and orders the rows. A press opens the site's page.
 */
export function CenterSitesSection({
  rows,
  units,
  styles,
}: {
  rows: readonly CenterSiteRow<DiveSite>[];
  units: UnitSystem;
  styles: Styles;
}) {
  const [whole, setWhole] = useState(false);
  if (rows.length === 0) return null;
  const capped = !whole && rows.length > CENTER_SITES_SHOWN;
  return (
    <View>
      <Text style={styles.siteSectionTitle}>{t('centre.whereItGoesCount', { count: rows.length })}</Text>
      {(capped ? rows.slice(0, CENTER_SITES_SHOWN) : rows).map(({ site, km, dives }) => (
        <PlaceRow
          key={site.id}
          name={site.name ?? unnamedSite()}
          meta={metaOf(formatCenterSiteFacts(site, units), dives, styles)}
          end={km === null ? null : <Text style={styles.pickerRowDistance}>{formatDistance(km, units)}</Text>}
          styles={styles}
          onPress={() => router.push(`/site/${site.id}`)}
        />
      ))}
      {capped && (
        <Pressable style={pressedStyle(styles, 'row', styles.pickerActionRowShort)} onPress={() => setWhole(true)} accessibilityRole="button">
          <Text style={styles.pickerRowMeta}>{t('picker.showAll', { count: rows.length })}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** The line under a site's name. The diver's own dives are in ink on it, so that a place they know
 * stands out by ink and not by colour (§0.1). */
function metaOf(facts: string | null, dives: number, styles: Styles) {
  if (dives === 0) return facts;
  return (
    <>
      {facts === null ? null : `${facts}${METADATA_SEPARATOR}`}
      <Text style={styles.pickerRowMetaInk}>{t('centre.yourDivesAtSite', { count: dives })}</Text>
    </>
  );
}
