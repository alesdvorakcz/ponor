import { Text, View } from 'react-native';

import { type DepthBandCounts } from '../domain/logbookStats';
import { formatDepthBandRange, formatDepthBoundary, formatDiveCount } from '../format/display';
import { type UnitSystem } from '../format/units';
import { t } from '../i18n';
import { depthBandColor, depthBandRanges } from '../theme/depth';
import { BAND_BAR_STEPS, makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/**
 * How many of the track's cells a band's bar paints, given the busiest band's count.
 *
 * **Measured from zero**, as `RmvSparkline`'s bars are: a bar is its share of the busiest band,
 * so 34 dives beside 41 is visibly a little shorter and not a sliver beside a full bar. **At
 * least one cell for any band that was dived in** — a bar of no length would look like a band
 * with no dives, and those must not look alike — and none for a band with none, which is
 * exactly what the count beside it says.
 */
export function bandCells(count: number, max: number): number {
  if (!(count > 0) || !(max > 0)) return 0;
  return Math.min(BAND_BAR_STEPS, Math.max(1, Math.round((count / max) * BAND_BAR_STEPS)));
}

export interface DepthBandChartProps {
  /** Dives per band (`depthBandCounts`, domain/logbookStats.ts) — the dives with no depth are
   * not a band and are not here. */
  counts: DepthBandCounts['counts'];
  scheme: ColorScheme;
  /** The diver's units, for the range labels only: a bar is a ratio and redraws nothing when
   * the system changes. Passed in, as `DepthLegend` takes it. */
  system: UnitSystem;
}

/**
 * **A count of dives per depth band, each bar in its band's colour** — the one coloured thing
 * on the Stats tab. §0.1 spends colour on depth, and here a bar *is* a depth band, so unlike
 * an aggregate depth (which takes no band, §10) a bar has a band to be.
 *
 * Six rows in band order, shallow to deep: the range, a track of `BAND_BAR_STEPS` cells of
 * which `bandCells` are painted, and the count. The bar is a *count of stylesheet cells*, not a
 * width composed at render (see `BAND_BAR_STEPS`); the only inline style is the band's paint,
 * composed here for the reason `DepthLegend` gives. Each row is one accessibility element that
 * says the range (with its unit) and the dives, so the bar's length — the one thing a screen reader would
 * otherwise lose — is not needed to hear the figures.
 */
export function DepthBandChart({ counts, scheme, system }: DepthBandChartProps) {
  const styles = makeStyles(scheme);
  const max = Math.max(...depthBandRanges.map((range) => counts[range.band]));
  return (
    <View>
      {depthBandRanges.map((range) => {
        const count = counts[range.band];
        const painted = bandCells(count, max);
        const label = formatDepthBandRange(range.fromM, range.toM, system);
        // What is spoken: the visible range puts the unit on the deepest band only, so every
        // row says it here — "0 m–6 m", "40+ m" — and a screen reader never hears a bare "0–6".
        const spoken =
          range.toM === null
            ? label
            : `${formatDepthBoundary(range.fromM, system)}–${formatDepthBoundary(range.toM, system)}`;
        return (
          <View
            key={range.band}
            style={styles.statsBandRow}
            accessible
            accessibilityLabel={t('stats.bandRow', { range: spoken, dives: formatDiveCount(count) })}
          >
            <Text style={styles.statsBandLabel}>{label}</Text>
            <View style={styles.statsBandTrack}>
              {Array.from({ length: BAND_BAR_STEPS }, (_unused, cell) =>
                cell < painted ? (
                  <View
                    key={cell}
                    style={[
                      styles.statsBandCell,
                      cell === 0 && styles.statsBandCellFirst,
                      cell === painted - 1 && styles.statsBandCellLast,
                      { backgroundColor: depthBandColor(range.band, scheme) },
                    ]}
                  />
                ) : (
                  <View key={cell} style={styles.statsBandCell} />
                ),
              )}
            </View>
            <Text style={styles.statsBandCount} numberOfLines={1}>
              {count}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
