import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { distanceKm } from '../../domain/geo';
import { pointOf } from '../../domain/mapSites';
import { type OwnField, type OwnFieldState } from '../../domain/ownVersion';
import { formatCoordinates, formatDistance, NO_FIGURE } from '../../format/display';
import { type UnitSystem } from '../../format/units';
import { t } from '../../i18n';
import { pressedStyle } from '../../theme/pressed';
import { OWN_VERSION_HIT_SLOP, OWN_VERSION_HIT_SLOP_UNDER_CONTROL } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { useStyles } from '../../theme/useStyles';
import { RowMark } from '../RowMark';

/** The state alone — *yours*, *yours · waiting for approval*, the position in its own words. */
function stateWords(field: OwnField, state: OwnFieldState): string {
  if (field === 'position') return t(state === 'waiting' ? 'ownVersion.positionWaiting' : 'ownVersion.positionYours');
  return t(state === 'waiting' ? 'ownVersion.waiting' : 'ownVersion.yours');
}

/** *public {value}* — the public value as the page itself draws it, `—` when the public place has none. */
export function publicValueLine(value: string | null): string {
  return t('ownVersion.publicValue', { value: value ?? NO_FIGURE });
}

type Pin = { latitude: number | null; longitude: number | null };

/**
 * The position opened: the public pin, and how far it is from the diver's (`formatDistance`, as the
 * create page's near-matches word it) — `—` when the public place has no pin a map can show, and the
 * pin alone should the diver's have none.
 */
export function publicPositionLine(publicPin: Pin, mine: Pin, units: UnitSystem): string {
  const at = pointOf(publicPin);
  const position = formatCoordinates(publicPin.latitude, publicPin.longitude);
  if (at === null || position === null) return publicValueLine(null);
  const here = pointOf(mine);
  if (here === null) return publicValueLine(position);
  return t('ownVersion.publicPosition', { position, distance: formatDistance(distanceKm(at, here), units) });
}

/**
 * **The line under a field that is the diver's own** (#55, strip 3's pick A) — on the place's page,
 * where the field is drawn: its state in muted mono, *yours* or *yours · waiting for approval* (named,
 * `Entry · yours`, where it stands apart from its field), and at its end ***Public version*** with
 * §0.6's chevron, which spends that mark on exactly this, disclosure in place. Opened, it shows the
 * public value as the page draws it, set in from a rule, and — only for a field that is the diver's and
 * not waiting — ***Use the public version***, which drops their value at once, with no question: they
 * can always set it again. A waiting field offers *Public version* only (#55's non-goal: no
 * withdrawing a suggestion from the phone).
 *
 * **A 22 pt row made a 48 pt target by slop**, as the region line is (#93), so the line sits close
 * under its field — all of the slop below it when the line stands straight under a control
 * (`underControl`), so it never takes the lower part of that control's target. A screen reader hears
 * the state with the field's name, and the row as an expanding button. Open or shut is this line's
 * own, remembered nowhere: the page is opened per place.
 */
export function OwnVersionLine({
  field,
  name,
  named = false,
  underControl = false,
  state,
  publicText,
  onUsePublic,
  scheme,
}: {
  /** The field by its wire name, or `'position'` for the pair. */
  field: OwnField;
  /** The field's name as the page labels it — said by a named line, and heard with the state. */
  name: string;
  /** Whether the line names its field: under the tiles (a tile field the diver emptied included), the
   * country under the region line, and a site's *Wreck* row's two fields. */
  named?: boolean;
  /** Whether the line stands straight under a control (the region line, *Show on map*, a link row):
   * its slop then goes below it only (`OWN_VERSION_HIT_SLOP_UNDER_CONTROL`). */
  underControl?: boolean;
  state: OwnFieldState;
  /** What *Public version* opens, worded (`publicValueLine`, `publicPositionLine`). */
  publicText: string;
  onUsePublic: () => void;
  scheme: ColorScheme;
}) {
  const styles = useStyles(scheme);
  const [open, setOpen] = useState(false);
  const words =
    named && field !== 'position'
      ? t(state === 'waiting' ? 'ownVersion.fieldWaiting' : 'ownVersion.field', { field: name })
      : stateWords(field, state);
  const heard = `${t('field.labelValue', { label: name, value: stateWords(field, state) })}, ${t('ownVersion.public')}`;
  return (
    <View style={styles.ownVersionLine}>
      <Pressable
        style={pressedStyle(styles, 'row', styles.ownVersionRow)}
        hitSlop={underControl ? OWN_VERSION_HIT_SLOP_UNDER_CONTROL : OWN_VERSION_HIT_SLOP}
        onPress={() => setOpen((shown) => !shown)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={heard}
      >
        <Text style={styles.ownVersionState}>{words}</Text>
        <View style={styles.ownVersionControl}>
          <Text style={styles.ownVersionControlLabel}>{t('ownVersion.public')}</Text>
          <RowMark kind="fold" open={open} scheme={scheme} />
        </View>
      </Pressable>
      {open && <Text style={styles.ownVersionPublic}>{publicText}</Text>}
      {open && state === 'yours' && (
        <Pressable
          style={pressedStyle(styles, 'pill', styles.ownVersionUse)}
          onPress={onUsePublic}
          accessibilityRole="button"
          accessibilityLabel={t('ownVersion.usePublic')}
        >
          <Text style={styles.ownVersionUseLabel}>{t('ownVersion.usePublic')}</Text>
        </Pressable>
      )}
    </View>
  );
}
