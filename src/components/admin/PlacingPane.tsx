import { useState } from 'react';
import { Text, View, useColorScheme } from 'react-native';

import type { MapPoint, MapRegion } from '../../domain/mapSites';
import { formatCoordinates } from '../../format/display';
import { t, useT } from '../../i18n';
import { resolveScheme } from '../../theme/resolve';
import { makeStyles } from '../../theme/styles';
import { DiveMap } from '../DiveMap';
import { DroppedPinDrawing } from '../DroppedPin';
import type { MapMark } from '../mapMarks';
import { ActionButton } from '../ActionButton';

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
  busy = false,
  running = false,
}: {
  point: MapPoint;
  nearby: readonly MapMark[];
  onUse: (point: MapPoint) => void;
  onCancel: () => void;
  line?: string;
  /** An act of the pane is on its way (the pane that runs *Use this position*); `running` when it is this one. */
  busy?: boolean;
  running?: boolean;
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
        <ActionButton
          kind="primary"
          label={t('admin.editor.usePosition')}
          onPress={() => onUse({ latitude: round(centre.latitude), longitude: round(centre.longitude) })}
          busy={busy}
          running={running}
        />
        <ActionButton kind="secondary" label={t('admin.dialog.cancel')} onPress={onCancel} busy={busy} running={false} />
      </View>
    </View>
  );
}
