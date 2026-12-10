import { render, type RenderResult } from '@testing-library/react-native';

import { formatDepthBandRange, formatDepthBoundary, formatDiveCount } from '../format/display';
import { t } from '../i18n';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { depthBandColor, depthBandRanges } from '../theme/depth';
import { BAND_BAR_STEPS, makeStyles } from '../theme/styles';
import { bandCells, DepthBandChart } from './DepthBandChart';

// The same RTL adaptation `RmvSparkline.test.tsx` notes: `queryAll` never returns the instance
// it is called on, so the subject's own root is included explicitly.
function nodesIn(r: RenderResult) {
  return r.root ? [r.root, ...r.root.queryAll(() => true)] : [];
}

function hasStyle(node: { props?: { style?: unknown } }, style: unknown): boolean {
  return [node.props?.style].flat(5).includes(style);
}

function fillOf(node: { props?: { style?: unknown } }): unknown {
  return ([node.props?.style].flat(5).filter(Boolean) as Record<string, unknown>[]).reduce<unknown>(
    (acc, s) => (s.backgroundColor !== undefined ? s.backgroundColor : acc),
    undefined,
  );
}

/** Each band row's painted cells' fills, in band order — read off the sheet's own keys. */
function paintedIn(r: RenderResult, scheme: 'dark' | 'light'): unknown[][] {
  const styles = makeStyles(scheme);
  return nodesIn(r)
    .filter((n) => n.type === 'View' && hasStyle(n, styles.statsBandTrack))
    .map((track) =>
      track
        .queryAll((n) => n.type === 'View' && hasStyle(n, styles.statsBandCell))
        .map(fillOf)
        .filter((fill) => fill !== undefined),
    );
}

function rowsIn(r: RenderResult, scheme: 'dark' | 'light') {
  const styles = makeStyles(scheme);
  return nodesIn(r).filter((n) => n.type === 'View' && hasStyle(n, styles.statsBandRow));
}

function textIn(r: RenderResult): string[] {
  return nodesIn(r)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

const COUNTS = { 1: 9, 2: 21, 3: 34, 4: 41, 5: 18, 6: 5 } as const;

describe('bandCells', () => {
  it('is none for no dives or no maximum', () => {
    expect(bandCells(0, 41)).toBe(0);
    expect(bandCells(5, 0)).toBe(0);
  });

  it('keeps one cell for any band that was dived in', () => {
    expect(bandCells(1, 100)).toBe(1);
  });

  it('fills the track for the busiest band and scales the rest from zero', () => {
    expect(bandCells(41, 41)).toBe(BAND_BAR_STEPS);
    expect(bandCells(34, 41)).toBe(20);
  });
});

describe('DepthBandChart', () => {
  it('paints each band in its own colour, the busiest across the whole track', async () => {
    const r = await render(<DepthBandChart counts={COUNTS} scheme="dark" system="metric" />);
    const painted = paintedIn(r, 'dark');
    expect(painted).toHaveLength(6);
    depthBandRanges.forEach((range, index) => {
      const fills = painted[index] ?? [];
      expect(fills.length).toBe(bandCells(COUNTS[range.band], 41));
      expect(fills.every((fill) => fill === depthBandColor(range.band, 'dark'))).toBe(true);
    });
    expect(painted[3]).toHaveLength(24);
  });

  it('paints nothing for a band with no dives and still says 0', async () => {
    const r = await render(
      <DepthBandChart counts={{ 1: 0, 2: 3, 3: 0, 4: 6, 5: 0, 6: 0 }} scheme="dark" system="metric" />,
    );
    const painted = paintedIn(r, 'dark');
    expect(painted[0]).toEqual([]);
    expect(painted[1]?.length).toBeGreaterThan(0);
    expect(textIn(r).filter((text) => text === '0')).toHaveLength(4);
  });

  it('writes the ranges in the diver’s units', async () => {
    const r = await render(<DepthBandChart counts={COUNTS} scheme="light" system="imperial" />);
    const words = textIn(r);
    const labels = depthBandRanges.map((range) => formatDepthBandRange(range.fromM, range.toM, 'imperial'));
    expect(labels[0]).toBe('0–20');
    expect(labels[5]).toBe('131+ ft');
    labels.forEach((label) => expect(words).toContain(label));
  });

  it('makes each row one element that says its range and its dives', async () => {
    const r = await render(<DepthBandChart counts={COUNTS} scheme="dark" system="metric" />);
    const rows = rowsIn(r, 'dark');
    expect(rows).toHaveLength(6);
    rows.forEach((row, index) => {
      const range = depthBandRanges[index];
      if (!range) throw new Error('six bands');
      expect(row.props.accessible).toBe(true);
      expect(row.props.accessibilityLabel).toBe(
        t('stats.bandRow', {
          range:
            range.toM === null
              ? formatDepthBandRange(range.fromM, range.toM, 'metric')
              : `${formatDepthBoundary(range.fromM, 'metric')}–${formatDepthBoundary(range.toM, 'metric')}`,
          dives: formatDiveCount(COUNTS[range.band]),
        }),
      );
    });
  });

  it('says the unit on every row’s spoken range, not only the deepest', async () => {
    const r = await render(<DepthBandChart counts={COUNTS} scheme="dark" system="imperial" />);
    const labels = rowsIn(r, 'dark').map((row) => row.props.accessibilityLabel as string);
    expect(labels[0]).toMatch(/^0 ft–20 ft: /u);
    labels.forEach((label) => expect(label).toContain('ft'));
  });

  it('lets the range and the count grow rather than breaking them by character', async () => {
    const styles = makeStyles('dark');
    expect(styles.statsBandLabel.minWidth).toBe(58);
    expect(Object.keys(styles.statsBandLabel)).not.toContain('width');
    expect(styles.statsBandCount.minWidth).toBe(26);
    expect(Object.keys(styles.statsBandCount)).not.toContain('width');
    const r = await render(<DepthBandChart counts={COUNTS} scheme="dark" system="metric" />);
    const counts = nodesIn(r).filter((n) => n.type === 'Text' && hasStyle(n, styles.statsBandCount));
    expect(counts).toHaveLength(6);
    counts.forEach((n) => expect(n.props.numberOfLines).toBe(1));
  });

  it('draws nothing the graphics guard refuses', async () => {
    const r = await render(<DepthBandChart counts={COUNTS} scheme="dark" system="metric" />);
    expect(unexpectedGraphics(r, 'dark')).toEqual([]);
  });
});
