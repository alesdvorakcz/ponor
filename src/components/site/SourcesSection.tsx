import { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { type SiteSource } from '../../domain/siteDetails';
import { type CreditLine } from '../../domain/sitePage';
import { formatSourceMeta, formatSourceTitle } from '../../format/display';
import { t } from '../../i18n';
import { isOpenableWebsite, openWebsite } from '../../platform/openWebsite';
import { outsideLink } from '../../platform/outsideLink';
import { pressedStyle } from '../../theme/pressed';
import { type Styles } from '../../theme/styles';
import { type ColorScheme } from '../../theme/tokens';
import { RowMark } from '../RowMark';
import { CreditLines } from './CreditLines';

/**
 * One numbered source: its number, what it is called and its meta line (`formatSourceTitle`,
 * `formatSourceMeta`), and — when it has an address the app may open (`isOpenableWebsite`) — the
 * ↗, and the row opens it (`openWebsite`). A source with none (a diver's accepted correction, #54)
 * is a row to read, not a control that does nothing.
 */
function SourceRow({ source, styles, scheme }: { source: SiteSource; styles: Styles; scheme: ColorScheme }) {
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
      {opens && (
        <View style={styles.rowMarkAfterGap}>
          <RowMark kind="out" scheme={scheme} />
        </View>
      )}
    </>
  );
  if (!opens) return <View style={styles.sourceRow}>{body}</View>;
  return (
    <Pressable {...outsideLink(source.url, openWebsite)} style={pressedStyle(styles, 'row', styles.sourceRow)}>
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
  scheme,
}: {
  sources: readonly SiteSource[];
  credit: readonly CreditLine[];
  styles: Styles;
  scheme: ColorScheme;
}) {
  if (sources.length === 0 && credit.length === 0) return null;
  const numbered = [...sources].sort((a, b) => a.n - b.n);
  return (
    <View>
      {numbered.length > 0 && <Text style={styles.siteSectionTitle}>{t('site.sources')}</Text>}
      {numbered.map((source, index) => (
        <SourceRow key={`${source.n}-${index}`} source={source} styles={styles} scheme={scheme} />
      ))}
      <CreditLines lines={credit} styles={styles} />
    </View>
  );
}
