import { View } from 'react-native';

import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/**
 * **The dropped pin's drawing** (issue #30, the owner's look A) — an ink head over a tip whose point
 * is the spot. Its own file rather than DiveMap's, because two screens draw it: the picker's map
 * hangs it on a dropped point as a marker (`DiveMap`'s `pin`), and the placing screen holds it over
 * its map's centre while the map moves under it. One drawing, so the pin a diver drops and the pin
 * they place with are the same mark; and a file with no map in it, so the placing screen's import
 * resolves on every platform whatever `DiveMap.web.tsx` stubs out.
 *
 * The tip is drawn first so the head sits over its top. The drawing is `MAP_PIN_HEIGHT` tall with
 * the point on its bottom edge, centred across — where a caller anchors it.
 */
export function DroppedPinDrawing({ scheme }: { scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  return (
    <View style={styles.mapDroppedPin}>
      <View style={styles.mapDroppedPinTip} />
      <View style={styles.mapDroppedPinHead}>
        <View style={styles.mapDroppedPinDot} />
      </View>
    </View>
  );
}
