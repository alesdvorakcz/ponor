import { Pressable, Text, View, type ColorValue } from 'react-native';
import { Controller } from 'react-hook-form';

import { ConditionIcon, gearIcon } from '../components/ConditionIcon';
import { TokenChips } from '../components/TokenChips';
import { gearLabel, offeredGear, resolveGear } from '../domain/gear';
import { type GearItem } from '../domain/types';
import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import type { FormControl } from './DiveFormScreen';

/*
 * **The dive form's *My gear* section** (#58, the board's option B): which of the diver's own items
 * went on this dive, as one grid of tiles in type order inside *Equipment*, between *Thickness* and
 * *Weights* — the type's drawing over each item's label, *Add item* last. The screen owns the two
 * rules that reach in from outside: which tiles wear the carried mark, and what adding an item does
 * to the form.
 */

export interface GearSectionProps {
  control: FormControl;
  scheme: ColorScheme;
  /**
   * `useGearItems()`'s list: every live item, retired ones included. Read by the screen, which
   * seeds carry-over from the same answer, and handed down — `useUnitSystem`'s rule that screens
   * read and components take the answer, so the form holds one read of the table, not two.
   */
  items: readonly GearItem[];
  /** Whether that read has answered. Until it has, the section says nothing about the diver's gear:
   * an empty list then is "not read yet", and the sentence for a diver with none would be a lie. */
  resolved: boolean;
  /**
   * Set while the read's last answer was a failure (`useGearItems`' `error`). A failure resolves with
   * no items, and "couldn't load your gear" is not "you have none yet": the section says the first
   * (`unreadable.gear`, Settings' line) and draws no tile, no sentence and nothing to add — an invite
   * to add gear the diver may own would make a second copy of it. The dive's list is left as stored.
   */
  error: Error | undefined;
  /** The carried ids still chosen and not yet pressed: each wears #63's return mark, and its press is
   * how it is cleared. */
  markedIds: ReadonlySet<string>;
  /** Told after every press, with the list before it and the list it left — the screen takes the
   * pressed tile's mark for good, and drops the carried path once no carried tile is still marked. */
  onGearTouched: (previous: readonly string[], next: readonly string[]) => void;
  /** *Add item* and *+ Add your gear*: the screen opens the item page and adds the new id. */
  onAddItem: () => void;
}

/**
 * The section itself: its label row (*My gear* · *what you dived with*), then the tiles — or, with
 * nothing to tick, the board's sentence and the *+ Add your gear* pill; or, when the list could not
 * be read, only the line saying so (`error`).
 *
 * **The options are the dive's retired items, then the offered ones.** A retired item the list holds
 * is drawn first, chosen, with its *retired* note; tapped off, it leaves the list and the grid, since
 * nothing offers it again. Every other tile is `offeredGear`'s: live, unretired, in `compareGear`'s
 * order — the same rule the seed carries by, so carry-over never chooses an item with no tile.
 *
 * **Readers skip, writers keep.** The value is the form's `gear` as stored, and `TokenGrid` toggles
 * one id at a time and keeps every member it does not offer (a number, a blank, an id this device has
 * never seen), so a press never rebuilds the list from the tiles. Two items with one name are two
 * tiles, told apart by id.
 */
export function GearSection({
  control,
  scheme,
  items,
  resolved,
  error,
  markedIds,
  onGearTouched,
  onAddItem,
}: GearSectionProps) {
  const styles = useStyles(scheme);
  const label = t('field.gear');
  if (resolved && error !== undefined) {
    return (
      <View style={styles.formField}>
        <View style={styles.formFieldRow}>
          <Text style={styles.formFieldLabel}>{label}</Text>
        </View>
        <Text style={styles.formGearUnreadable}>{t('unreadable.gear')}</Text>
      </View>
    );
  }
  return (
    <Controller
      control={control}
      name="gear"
      render={({ field }) => {
        const held = (Array.isArray(field.value) ? field.value : []) as string[];
        const retired = resolveGear(held, items).filter((item) => item.retiredAt !== null);
        const shown = [...retired, ...offeredGear(items)];
        if (shown.length === 0) {
          return (
            <View style={styles.formField}>
              <View style={styles.formFieldRow}>
                <Text style={styles.formFieldLabel}>{label}</Text>
              </View>
              {resolved && (
                <>
                  <Text style={styles.formGearEmpty}>{t('field.gearEmpty')}</Text>
                  <Pressable
                    style={styles.formGearAddFirst}
                    onPress={onAddItem}
                    accessibilityRole="button"
                    accessibilityLabel={t('field.gearAddFirst')}
                  >
                    {(state) => (
                      <View style={pressedStyle(styles, 'pill', styles.formGearAddFirstPill)(state)}>
                        <Text style={styles.formGearAddFirstLabel}>{t('field.gearAddFirst')}</Text>
                      </View>
                    )}
                  </Pressable>
                </>
              )}
            </View>
          );
        }
        const byId = new Map(shown.map((item) => [item.id, item]));
        const retiredIds = new Set(retired.map((item) => item.id));
        const labelOf = (id: string) => {
          const item = byId.get(id);
          return item === undefined ? t('gear.untitled') : gearLabel(item);
        };
        return (
          <TokenChips
            label={label}
            caption={t('field.gearNote')}
            values={held}
            options={shown.map((item) => item.id)}
            displayLabel={labelOf}
            onChange={(next) => {
              field.onChange(next);
              onGearTouched(held, next);
            }}
            scheme={scheme}
            layout="tiles"
            icon={(id: string, ink: ColorValue, ground: ColorValue) => (
              <ConditionIcon name={gearIcon(byId.get(id)?.type ?? null)} ink={ink} ground={ground} />
            )}
            marked={markedIds}
            noteFor={(id) => (retiredIds.has(id) ? t('field.gearRetired') : undefined)}
            extraTile={{
              label: t('field.gearAdd'),
              accessibilityLabel: t('field.labelValue', { label, value: t('field.gearAdd') }),
              onPress: onAddItem,
            }}
          />
        );
      }}
    />
  );
}
