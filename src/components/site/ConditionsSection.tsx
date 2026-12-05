import { type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { formatSiteCurrent, formatSiteRange, formatVariants } from '../../format/display';
import { type UnitSystem } from '../../format/units';
import { type SiteDetails } from '../../domain/siteDetails';
import { sectionSources, variantsFor, type SiteRow, type VariantRow } from '../../domain/sitePage';
import { t } from '../../i18n';
import { type Styles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { FigureGlyph } from '../ConditionIcon';
import { FactRow } from './FactRow';
import { MonthStrip } from './MonthStrip';
import { SectionSources } from './SectionSources';

/**
 * **Conditions** (#93, item 9): what research found about the water — *Visibility* and *Water* as
 * ranges in the diver's units, *Current* as its word (an unknown word as itself), *Best months* as
 * the strip — each only when research gives it, each led by its glyph (`FigureGlyph`, strip 11), a disputed one with its
 * variants line, and one *Sources* line closing the section. Absent, heading and all, with no row.
 */
export function ConditionsSection({
  details,
  listed,
  units,
  styles,
  scheme,
}: {
  details: SiteDetails;
  /** The source numbers the page's list holds: the only ones a line may name. */
  listed: ReadonlySet<number>;
  units: UnitSystem;
  styles: Styles;
  scheme: ColorScheme;
}) {
  const { conditions } = details;
  const shown: SiteRow[] = [];
  const rows: ReactNode[] = [];
  const variantLine = (row: VariantRow, figures: ReturnType<typeof variantsFor>) =>
    figures === null ? null : formatVariants(figures, row, units);

  const visibility = formatSiteRange(conditions.visibilityMinM, conditions.visibilityMaxM, 'visibility', units);
  if (visibility !== null) {
    shown.push('visibility');
    const span = { min: conditions.visibilityMinM, max: conditions.visibilityMaxM };
    rows.push(
      <FactRow
        key="visibility"
        label={t('field.visibility')}
        value={visibility}
        glyph={<FigureGlyph figure="visibility" scheme={scheme} />}
        under={variantLine('visibility', variantsFor('visibility', details, span))}
        styles={styles}
      />,
    );
  }

  if (conditions.current !== null) {
    shown.push('current');
    rows.push(
      <FactRow
        key="current"
        label={t('field.current')}
        value={formatSiteCurrent(conditions.current)}
        glyph={<FigureGlyph figure={conditions.current === 'none' ? 'current.none' : 'current'} scheme={scheme} />}
        under={variantLine('current', variantsFor('current', details, null))}
        styles={styles}
      />,
    );
  }

  const water = formatSiteRange(conditions.waterTempMinC, conditions.waterTempMaxC, 'temperature', units);
  if (water !== null) {
    shown.push('water');
    const span = { min: conditions.waterTempMinC, max: conditions.waterTempMaxC };
    rows.push(
      <FactRow
        key="water"
        label={t('site.water')}
        value={water}
        glyph={<FigureGlyph figure="waterTemp" scheme={scheme} />}
        under={variantLine('water', variantsFor('water', details, span))}
        styles={styles}
      />,
    );
  }

  if (conditions.bestMonths.length > 0) {
    shown.push('bestMonths');
    rows.push(<MonthStrip key="months" months={conditions.bestMonths} styles={styles} scheme={scheme} />);
  }

  if (rows.length === 0) return null;
  return (
    <View>
      <Text style={styles.siteSectionTitle}>{t('site.conditions')}</Text>
      {rows}
      <SectionSources numbers={sectionSources(details.fieldSources, shown, listed)} styles={styles} />
    </View>
  );
}
