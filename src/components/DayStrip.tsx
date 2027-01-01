import { Pressable, Text, View } from 'react-native';

import { formatDiveCount, formatDiveDate } from '../format/display';
import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';

interface DayStripProps {
  /** The one calendar date this strip is for — one `sameDateGroups` (domain/trips.ts)
   * entry, already proven `canReorder`. DivesScreen.tsx is the only caller, and only for
   * a date where that already holds; this component does not re-check it. */
  date: string;
  /** How many dives share `date` — always ≥ 2 in real use (`canReorder`'s own floor). */
  count: number;
  /** Whether `date` is the one day currently in hand-ordering mode. DivesScreen.tsx holds
   * this as a single `string | null` across the whole screen, so at most one strip is
   * ever `active` at a time. */
  active: boolean;
  scheme: ColorScheme;
  /** Toggles hand-ordering mode for `date` — DivesScreen.tsx flips its single active date
   * between `date` and `null`. Takes no argument: this component already knows which date
   * it is, and a caller juggling several strips only ever needs "the one I was pressed
   * on", which the closure it hands each strip already captures. */
  onToggle: () => void;
}

/**
 * States why one day's dives can be reordered by hand, and toggles that mode — DESIGN.md
 * §0.6: "Hand-ordering lives on a day strip, not a row." A trip can span several days
 * ("Blue Hole, 16–18 Aug" is three) but only one of them may qualify — every dive on it
 * carries no entry time, §2.5's own condition, owned by `canReorder` (domain/trips.ts) and
 * never restated here — so a control on the trip header would be ambiguous about which
 * day it meant. The day is the thing being reordered, so the affordance belongs to a day,
 * and DivesScreen.tsx renders one of these above each date group `canReorder` allows.
 *
 * The sentence — `18 Aug 2026 · 2 dives, no times` — is not decoration. Without it, a
 * diver who later fills in an entry time watches the control silently vanish (`canReorder`
 * turning false) with no way to know why; stating the rule up front is what makes that
 * later disappearance make sense instead of reading as a bug.
 *
 * Entering the mode must not change any row's height (this task's own main point — see
 * ReorderControls.tsx and DiveRow.tsx's `depthSlot`): this strip is a new row of its own,
 * sitting above the day's dives, rather than something that grows a row that already
 * exists.
 */
export function DayStrip({ date, count, active, scheme, onToggle }: DayStripProps) {
  const styles = useStyles(scheme);
  const formattedDate = formatDiveDate(date);

  return (
    <View style={[styles.dayStrip, active && styles.dayStripActive]}>
      {/* The count phrase comes from `formatDiveCount` (format/display.ts), not from an
          inline singular/plural choice here: the summaries say the same phrase, and
          Czech does not pluralise on `=== 1` — it has four forms, and `count.dives` in the
          resource files is where they live. The sentence around it is its own key, because a
          Czech translator has to be able to move the clause; interpolating a count phrase
          into it works here only because a phrase standing after a middot stays nominative
          (`cs.ts` has the general rule and where it fails). */}
      <Text style={styles.dayStripText}>
        {t('dives.dayStrip', { date: formattedDate, dives: formatDiveCount(count) })}
      </Text>
      <Pressable
        style={styles.dayStripAction}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={
          active
            ? t('dives.doneReordering', { date: formattedDate })
            : t('dives.reorderDay', { date: formattedDate })
        }
      >
        {/* §0.6: "a bordered pill in tracked uppercase... small, quiet, unmistakably
            pressable" — nested inside the Pressable above rather than replacing it, so the
            48 dp touch target (`dayStripAction`'s own minHeight/minWidth) stays exactly as
            it was; this pill is only the smaller visual mark centred inside it. */}
        {/* Held (#5), the bordered pill fills `surface` — or `border` on the active strip, which is
            `surface` already. */}
        {(state) => (
          <View style={pressedStyle(styles, active ? 'card' : 'pill', styles.dayStripActionPill)(state)}>
            <Text style={styles.dayStripActionLabel}>{active ? t('dives.done') : t('dives.reorder')}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}
