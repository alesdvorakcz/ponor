import { useState } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { router } from 'expo-router';

import { GearGlyph } from '../components/ConditionIcon';
import { OutlinePill, PillRow } from '../components/OutlinePill';
import { RowMark } from '../components/RowMark';
import { SettingsPage } from '../components/SettingsPage';
import { useGearItems, useGearUse } from '../db/useGearItems';
import { gearLabel, gearTypeOf, offeredGear, type GearUse } from '../domain/gear';
import { type GearItem } from '../domain/types';
import { t, useT } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { type Styles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';

/**
 * One item of the diver's gear (#58): its type's drawing, its name, and its type with how many logged
 * dives it has been on. `CertificationsScreen`'s grammar for a card — the whole row opens the page, which holds
 * every action — with the drawing leading.
 *
 * **`use` is null when the dives could not be counted**, and the second line is then the
 * type alone: a zero would claim the item has never been used, which nobody has checked.
 *
 * **A retired item's name is in muted ink** (the spec's *Retired · n* fold: "it lists the retired
 * items in muted ink"), the ink its drawing wears with it (a live item's drawing is in the
 * name's full ink), so the row reads as one quiet line under the live ones. Ink is the only lever §0.6 leaves: no hue (§0.1), no new mark.
 */
function GearRow({
  item,
  use,
  scheme,
  styles,
}: {
  item: GearItem;
  use: GearUse | null;
  scheme: ColorScheme;
  styles: Styles;
}) {
  const type = t(`vocabulary.gearType.${gearTypeOf(item)}`);
  const meta = use === null ? type : t('settings.gearDives', { type, count: use.dives });
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.settingsGearRow)}
      onPress={() => router.push(`/gear/${item.id}`)}
      accessibilityRole="button"
      accessibilityLabel={t('settings.editGear', { name: gearLabel(item) })}
    >
      <GearGlyph type={item.type} scheme={scheme} retired={item.retiredAt !== null} />
      <View style={styles.settingsGearText}>
        <Text style={item.retiredAt === null ? styles.settingsGearName : styles.settingsGearNameRetired}>
          {gearLabel(item)}
        </Text>
        <Text style={styles.settingsGearMeta}>{meta}</Text>
      </View>
      {/* 10 after the words, not 22: the row's own gap taken back (#5). */}
      <View style={styles.rowMarkAfterGap}>
        <RowMark kind="page" scheme={scheme} />
      </View>
    </Pressable>
  );
}

/**
 * My gear (#163): the page Settings' *My gear* section (#58) became. The rows, *+ Add an item*, the
 * *Retired · N* fold and the one sentence for a read that failed all moved here with their
 * rationale; Settings keeps a row that says how many items are in use. The page's title already
 * says *My gear*, so no heading of the same words is drawn above the rows.
 *
 * The wallet's two-hook shape for its reason: a failed read of the list, or of the dives counted
 * against it, blanks nothing else here. The gear is in `compareGear`'s order from the hook.
 * **Retired items are behind *Retired · N*, shown only when there are some**: they are not offered
 * on the dive form, so they are not the list a diver is looking for here. A count that could not
 * be read leaves the type alone on the second line (`GearRow`).
 */
export default function GearScreen() {
  // Re-renders the page when the language changes; the words themselves come from `t`.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = useStyles(scheme);
  const { items: gearItems, error: gearError, resolved: gearResolved } = useGearItems();
  const { use: gearUse, resolved: gearUseResolved, error: gearUseError } = useGearUse();
  const gearCounted = gearUseResolved && gearUseError === undefined;
  /** An item's figures for its row, or null when the dives could not be counted (`GearRow`). */
  const gearUseOf = (item: GearItem): GearUse | null =>
    gearCounted ? (gearUse.get(item.id) ?? { dives: 0 }) : null;
  const [retiredGearShown, setRetiredGearShown] = useState(false);
  const liveGear = offeredGear(gearItems);
  const retiredGear = gearItems.filter((item) => item.retiredAt !== null);

  return (
    <SettingsPage title={t('settings.gearSection')} scheme={scheme}>
      <View>
        {liveGear.map((item) => (
          <GearRow key={item.id} item={item} use={gearUseOf(item)} scheme={scheme} styles={styles} />
        ))}
        {/* No *Add an item* while the list could not be read: an invite to add gear the diver may already
            own would make a second copy (`DiveFormGear` hides its add tile in the same state). */}
        {!(gearResolved && gearError !== undefined) && (
          <PillRow scheme={scheme}>
            <OutlinePill
              label={t('settings.addGear')}
              announce={t('settings.addGearSpoken')}
              onPress={() => router.push('/gear/new')}
              scheme={scheme}
            />
          </PillRow>
        )}
        {/* The fold discloses rows in place, so it carries §0.6's drawn chevron — `FormGroup`'s mark,
            down while closed and turned up while open — and its label is in muted ink, where *Add an
            item* above it is a full-ink action. */}
        {retiredGear.length > 0 && (
          <Pressable
            style={pressedStyle(styles, 'row', styles.formField)}
            onPress={() => setRetiredGearShown((shown) => !shown)}
            accessibilityRole="button"
            accessibilityState={{ expanded: retiredGearShown }}
            accessibilityLabel={t('settings.gearRetired', { count: retiredGear.length })}
          >
            <View style={styles.formFieldLine}>
              <Text style={styles.settingsGearRetiredLabel}>
                {t('settings.gearRetired', { count: retiredGear.length })}
              </Text>
              <RowMark kind="fold" open={retiredGearShown} scheme={scheme} />
            </View>
          </Pressable>
        )}
        {retiredGearShown &&
          retiredGear.map((item) => (
            <GearRow key={item.id} item={item} use={gearUseOf(item)} scheme={scheme} styles={styles} />
          ))}
        {gearResolved && gearError !== undefined && (
          <View style={styles.settingsCertificationEmpty}>
            <Text style={styles.settingsCaptionText}>{t('unreadable.gear')}</Text>
          </View>
        )}
      </View>
    </SettingsPage>
  );
}
