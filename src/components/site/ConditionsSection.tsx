import { type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { formatSiteCurrent, formatSiteRange, formatVariants } from '../../format/display';
import { type UnitSystem } from '../../format/units';
import { type SiteFigures } from '../../cloud/reviews';
import { type SiteDetails } from '../../domain/siteDetails';
import { diversCurrent, diversVisibility, diversWater, type DiversLine } from '../../format/diversFigures';
import { sectionSources, variantsFor, type SiteRow, type VariantRow } from '../../domain/sitePage';
import { t } from '../../i18n';
import { type Styles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { FigureGlyph } from '../ConditionIcon';
import { FactRow } from './FactRow';
import { MonthStrip } from './MonthStrip';
import { SectionSources } from './SectionSources';
import { WaterMonths } from './WaterMonths';

const NO_CONDITIONS: SiteDetails['conditions'] = {
  visibilityMinM: null,
  visibilityMaxM: null,
  current: null,
  waterTempMinC: null,
  waterTempMaxC: null,
  bestMonths: [],
};

/**
 * **Conditions** (#93, item 9): what research found about the water — *Visibility* and *Water* as
 * ranges in the diver's units, *Current* as its word (an unknown word as itself), *Best months* as
 * the strip — each only when research gives it, each led by its glyph (`FigureGlyph`, strip 11), a disputed one with its
 * variants line, and one *Sources* line closing the section. Absent, heading and all, with no row.
 *
 * **Since #43 the divers' own figures stand in the same rows** (strip 7 of board b43, his pick 4): under what the
 * sources say, *divers: 12–28 m · 18 dives*, and where no source says anything they are the row, from how many
 * dives under them. *Water by month* is theirs alone. They are counted from the dives divers share, from three up,
 * and there is none for depth: how deep divers went says more about them than about the site.
 */
export function ConditionsSection({
  details,
  divers,
  listed,
  units,
  styles,
  scheme,
}: {
  /** Null while there is none, or at a site research has not reached. */
  details: SiteDetails | null;
  /** What the divers' dives come to; null while it is not known. */
  divers: SiteFigures | null;
  /** The source numbers the page's list holds: the only ones a line may name. */
  listed: ReadonlySet<number>;
  units: UnitSystem;
  styles: Styles;
  scheme: ColorScheme;
}) {
  const conditions = details?.conditions ?? NO_CONDITIONS;
  const shown: SiteRow[] = [];
  const rows: ReactNode[] = [];
  const variantLine = (row: VariantRow, span: { min: number | null; max: number | null } | null) => {
    const figures = details === null ? null : variantsFor(row, details, span);
    return figures === null ? null : formatVariants(figures, row, units);
  };
  // What stands under a row: the sources' disagreement, then the divers' figure, each on its own line.
  const under = (row: VariantRow, span: { min: number | null; max: number | null } | null, theirs: DiversLine | null) => {
    const lines = [variantLine(row, span), theirs?.beside ?? null].filter((line) => line !== null);
    return lines.length === 0 ? null : lines.join('\n');
  };

  const seen = divers === null ? null : diversVisibility(divers, units);
  const visibility = formatSiteRange(conditions.visibilityMinM, conditions.visibilityMaxM, 'visibility', units);
  if (visibility !== null || seen !== null) {
    if (visibility !== null) shown.push('visibility');
    const span = { min: conditions.visibilityMinM, max: conditions.visibilityMaxM };
    rows.push(
      <FactRow
        key="visibility"
        label={t('field.visibility')}
        value={visibility ?? seen?.alone ?? ''}
        glyph={<FigureGlyph figure="visibility" scheme={scheme} />}
        under={visibility === null ? (seen?.from ?? null) : under('visibility', span, seen)}
        styles={styles}
      />,
    );
  }

  const moved = divers === null ? null : diversCurrent(divers);
  if (conditions.current !== null || moved !== null) {
    if (conditions.current !== null) shown.push('current');
    const still = conditions.current === null ? divers?.current?.value === 0 : conditions.current === 'none';
    rows.push(
      <FactRow
        key="current"
        label={t('field.current')}
        value={conditions.current === null ? (moved?.alone ?? '') : formatSiteCurrent(conditions.current)}
        glyph={<FigureGlyph figure={still ? 'current.none' : 'current'} scheme={scheme} />}
        under={conditions.current === null ? (moved?.from ?? null) : under('current', null, moved)}
        styles={styles}
      />,
    );
  }

  const water = formatSiteRange(conditions.waterTempMinC, conditions.waterTempMaxC, 'temperature', units);
  const warm = divers === null ? null : diversWater(divers, units);
  if (water !== null || warm !== null) {
    if (water !== null) shown.push('water');
    const span = { min: conditions.waterTempMinC, max: conditions.waterTempMaxC };
    rows.push(
      <FactRow
        key="water"
        label={t('site.water')}
        value={water ?? warm?.alone ?? ''}
        glyph={<FigureGlyph figure="waterTemp" scheme={scheme} />}
        under={water === null ? (warm?.from ?? null) : under('water', span, warm)}
        styles={styles}
      />,
    );
  }

  const months = divers?.waterByMonth ?? null;
  if (months !== null) rows.push(<WaterMonths key="waterMonths" months={months} units={units} styles={styles} />);

  if (conditions.bestMonths.length > 0) {
    shown.push('bestMonths');
    rows.push(<MonthStrip key="months" months={conditions.bestMonths} styles={styles} scheme={scheme} />);
  }

  if (rows.length === 0) return null;
  return (
    <View>
      <Text style={styles.siteSectionTitle}>{t('site.conditions')}</Text>
      {rows}
      <SectionSources numbers={sectionSources(details?.fieldSources, shown, listed)} styles={styles} />
    </View>
  );
}
