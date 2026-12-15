import { router, type Href } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { DiveRow } from '../DiveRow';
import { RowMark } from '../RowMark';
import { type ProfilePoint } from '../../domain/profile';
import { DIVES_SHOWN, showsAllDivesRow } from '../../domain/sitePage';
import { type Dive } from '../../domain/types';
import { type UnitSystem } from '../../format/units';
import { pressedStyle } from '../../theme/pressed';
import { type Styles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';

/**
 * **A place's own dives, at the foot of its page** (#93 strip 10's pick A; a centre's page since
 * #166, the owner's call of 2026-12-15): the title with the count, the two latest dives as the
 * logbook's own rows, newest first (the order the caller hands them in), and from the third dive on
 * a row ending in › (#5) to the page of them all. **Nothing at all for a place with no dives.**
 *
 * One drawing for a site's page and a centre's, so the two cannot drift apart. Each page finds its
 * own dives (`divesAtSite`, `divesWithCenter`) and says where *All* goes.
 */
export function PlaceDivesSection({
  dives,
  numbers,
  shapes,
  scheme,
  units,
  styles,
  title,
  allLabel,
  allHref,
}: {
  dives: readonly Dive[];
  numbers: ReadonlyMap<string, number>;
  shapes: ReadonlyMap<string, ProfilePoint[]>;
  scheme: ColorScheme;
  units: UnitSystem;
  styles: Styles;
  title: string;
  allLabel: string;
  allHref: Href;
}) {
  if (dives.length === 0) return null;
  return (
    <View>
      <Text style={styles.siteSectionTitle}>{title}</Text>
      {dives.slice(0, DIVES_SHOWN).map((dive) => (
        <DiveRow
          key={dive.id}
          dive={dive}
          number={numbers.get(dive.id)}
          points={shapes.get(dive.id)}
          scheme={scheme}
          units={units}
          onPress={(diveId) => router.push(`/dive/${diveId}`)}
        />
      ))}
      {showsAllDivesRow(dives.length) && (
        <Pressable style={pressedStyle(styles, 'row', styles.allRow)} onPress={() => router.push(allHref)} accessibilityRole="button">
          <Text style={styles.allRowLabel}>{allLabel}</Text>
          <RowMark kind="page" scheme={scheme} />
        </Pressable>
      )}
    </View>
  );
}
