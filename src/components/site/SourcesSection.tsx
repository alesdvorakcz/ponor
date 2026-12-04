import { type ReactNode } from 'react';
import { Pressable, Text, View, type ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { type SiteSource } from '../../domain/siteDetails';
import { type CreditLine } from '../../domain/sitePage';
import { formatSourceMeta, formatSourceTitle } from '../../format/display';
import { t } from '../../i18n';
import { isOpenableWebsite, openWebsite } from '../../platform/openWebsite';
import { type Styles } from '../../theme/styles';
import { CreditLines } from './CreditLines';

/** The board's ↗ (`ext_glyph`): a corner and its diagonal on a 14 grid, stroked 1.4. */
const OUTSIDE_PATH = 'M5 2.5 H11.5 V9 M11.5 2.5 L3 11';
const OUTSIDE_STROKE = 1.4;

/** The ↗ that says a source opens outside the app — drawn, never typed (§0.6: a glyph's size
 * varies by typeface), in `sourceRowLink`'s muted ink. Decorative: the row is a link. */
function OutsideGlyph({ styles }: { styles: Styles }) {
  const ink = styles.sourceRowLink.color as ColorValue;
  return (
    <Svg
      width={styles.sourceRowLink.width}
      height={styles.sourceRowLink.height}
      viewBox="0 0 14 14"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path
        d={OUTSIDE_PATH}
        fill="none"
        stroke={ink}
        strokeWidth={OUTSIDE_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * One numbered source: its number, what it is called and its meta line (`formatSourceTitle`,
 * `formatSourceMeta`), and — when it has an address the app may open (`isOpenableWebsite`) — the
 * ↗, and the row opens it (`openWebsite`). A source with none (a diver's accepted correction, #54)
 * is a row to read, not a control that does nothing.
 */
function SourceRow({ source, styles }: { source: SiteSource; styles: Styles }) {
  const title = formatSourceTitle(source);
  const meta = formatSourceMeta(source);
  const opens = isOpenableWebsite(source.url);
  const body: ReactNode = (
    <>
      <Text style={styles.sourceRowNumber}>{String(source.n)}</Text>
      <View style={styles.sourceRowWords}>
        {title !== null && <Text style={styles.sourceRowTitle}>{title}</Text>}
        {meta !== null && <Text style={styles.sourceRowMeta}>{meta}</Text>}
      </View>
      {opens && <OutsideGlyph styles={styles} />}
    </>
  );
  if (!opens) return <View style={styles.sourceRow}>{body}</View>;
  return (
    <Pressable style={styles.sourceRow} onPress={() => void openWebsite(source.url)} accessibilityRole="link">
      {body}
    </Pressable>
  );
}

/**
 * **Sources** (#93, item 15): the numbered list every raised number and *Sources* line points at,
 * then the credit (`CreditLines`). The list's heading stands only over a list; the credit stands
 * alone on a page research has not reached — a thin OpenStreetMap place is its credit (strip 6).
 */
export function SourcesSection({
  sources,
  credit,
  styles,
}: {
  sources: readonly SiteSource[];
  credit: readonly CreditLine[];
  styles: Styles;
}) {
  if (sources.length === 0 && credit.length === 0) return null;
  const numbered = [...sources].sort((a, b) => a.n - b.n);
  return (
    <View>
      {numbered.length > 0 && <Text style={styles.siteSectionTitle}>{t('site.sources')}</Text>}
      {numbered.map((source, index) => (
        <SourceRow key={`${source.n}-${index}`} source={source} styles={styles} />
      ))}
      <CreditLines lines={credit} styles={styles} />
    </View>
  );
}
