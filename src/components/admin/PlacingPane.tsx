import { useState } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';

import type { MapPoint, MapRegion } from '../../domain/mapSites';
import { formatCoordinates } from '../../format/display';
import { t, useT } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { DiveMap } from '../DiveMap';
import { DroppedPinDrawing } from '../DroppedPin';
import type { MapMark } from '../mapMarks';

/** How much of the map the placing pane opens on: about a kilometre and a half, enough to see the shore. */
const OPENING_SPAN = 0.015;

/** Six decimals is about a tenth of a metre; the camera's own longer figure is noise. */
const round = (degrees: number): number => Math.round(degrees * 1e6) / 1e6;

/**
 * **Placing a pin in the browser** (#56): the map with a pin fixed at its centre and a readout of the
 * point under it, as the phone's placing screen holds one (`PlacePositionScreen`) — the map moves under
 * the pin, so the position is whatever the camera settled on (`onRegionSettled`: `DiveMap` has no
 * continuous change). *Use this position* hands that point back; *Cancel* hands back nothing.
 *
 * It starts on `point` — the place's own position — with `nearby` as the map's marks, so a duplicate is
 * in sight. `line` replaces the hint (a research note adds that saving closes it).
 */
export function PlacingPane({
  point,
  nearby,
  onUse,
  onCancel,
  line,
}: {
  point: MapPoint;
  nearby: readonly MapMark[];
  onUse: (point: MapPoint) => void;
  onCancel: () => void;
  line?: string;
}) {
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  // The region it opened on, once: a new one every render would fly the camera back to the start.
  const [opening] = useState<MapRegion>(() => ({ ...point, latitudeDelta: OPENING_SPAN, longitudeDelta: OPENING_SPAN }));
  const [centre, setCentre] = useState<MapPoint>(point);
  const readout = formatCoordinates(centre.latitude, centre.longitude);
  return (
    <View style={{ gap: 14 }}>
      <Text style={styles.adminHeadLine}>{line ?? t('admin.editor.placingLine')}</Text>
      <View style={styles.adminPlacingMap}>
        <DiveMap
          scheme={scheme}
          region={opening}
          onRegionSettled={(region) => setCentre({ latitude: region.latitude, longitude: region.longitude })}
          marks={nearby}
          selected={null}
          onSelect={() => {}}
          showsUserLocation={false}
        />
        <View style={styles.placePositionPin} pointerEvents="none">
          <DroppedPinDrawing scheme={scheme} />
        </View>
        {readout !== null && (
          <View style={styles.adminReadout} pointerEvents="none">
            <Text style={styles.adminReadoutText}>{readout}</Text>
          </View>
        )}
      </View>
      <View style={styles.adminPlacingActions}>
        <Pressable
          style={pressedStyle(styles, 'pill', styles.action)}
          onPress={() => onUse({ latitude: round(centre.latitude), longitude: round(centre.longitude) })}
          accessibilityRole="button"
          accessibilityLabel={t('admin.editor.usePosition')}
        >
          <Text style={styles.actionLabel}>{t('admin.editor.usePosition')}</Text>
        </Pressable>
        <Pressable
          style={pressedStyle(styles, 'pill', styles.secondaryAction)}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel={t('admin.dialog.cancel')}
        >
          <Text style={styles.secondaryActionLabel}>{t('admin.dialog.cancel')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
