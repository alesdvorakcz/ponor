import { cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';

import { StyleSheet } from 'react-native';

import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { makeStyles } from '../theme/styles';
import { MapPickCard } from './MapPickCard';

function textIn(t: RenderResult): string[] {
  return (t.root?.queryAll((n) => n.type === 'Text') ?? [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

const base = { scheme: 'light' as const, name: 'Modrá stěna', meta: '3 dives · last 22 Nov 2026', action: 'Use this site', bottomInset: 34 };

it('names the place, its line and the action', async () => {
  const onAction = jest.fn();
  const t = await render(<MapPickCard {...base} onAction={onAction} onClose={() => {}} />);
  expect(textIn(t)).toEqual(expect.arrayContaining(['Modrá stěna', '3 dives · last 22 Nov 2026', 'Use this site', 'Close']));
  await fireEvent.press(t.getByRole('button', { name: 'Use this site' }));
  expect(onAction).toHaveBeenCalledTimes(1);
});

it('closes only when it can be closed', async () => {
  const onClose = jest.fn();
  const closable = await render(<MapPickCard {...base} onAction={() => {}} onClose={onClose} />);
  await fireEvent.press(closable.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  await cleanup();
  const fixed = await render(<MapPickCard {...base} onAction={() => {}} />);
  expect(textIn(fixed)).not.toContain('Close');
});

it('draws no line when there is none', async () => {
  const t = await render(<MapPickCard {...base} meta={null} onAction={() => {}} />);
  expect(textIn(t)).toEqual(['Modrá stěna', 'Use this site']);
});

it('ignores a press while disabled, and says it is disabled', async () => {
  const onAction = jest.fn();
  const t = await render(<MapPickCard {...base} disabled onAction={onAction} />);
  const button = t.getByRole('button', { name: 'Use this site' });
  // Not possible yet, so it looks it: dimmed, with no ring, since nothing is on its way (#153).
  expect(button.props.accessibilityState).toMatchObject({ disabled: true, busy: false });
  expect([button.props.style].flat(5)).toContainEqual(makeStyles('light').controlWaiting);
  await fireEvent.press(button);
  expect(onAction).not.toHaveBeenCalled();
});

// In a browser nothing lies over the card's foot, and the room kept for it was an empty strip.
it.each([
  [34, 48],
  [0, 16],
])('keeps clear of what the device has at its foot, and of nothing else (%i)', async (bottomInset, foot) => {
  const t = await render(<MapPickCard {...base} bottomInset={bottomInset} onAction={() => {}} />);
  expect(StyleSheet.flatten(t.root?.props.style).paddingBottom).toBe(foot);
});

it.each(['dark', 'light'] as const)('paints nothing the stylesheet does not own (%s)', async (scheme) => {
  const t = await render(<MapPickCard {...base} scheme={scheme} onAction={() => {}} onClose={() => {}} />);
  expect(unexpectedGraphics(t, scheme)).toEqual([]);
});

it('shows the description in at most four lines', async () => {
  const t = await render(<MapPickCard {...base} description="A wall dropping to 40 m." onAction={() => {}} />);
  const node = t.getByText('A wall dropping to 40 m.');
  expect(node.props.numberOfLines).toBe(4);
});

it.each([[undefined], [null]])('draws no description when there is none or it is null (%s)', async (description) => {
  const t = await render(<MapPickCard {...base} description={description} onAction={() => {}} />);
  expect(textIn(t)).toEqual(['Modrá stěna', '3 dives · last 22 Nov 2026', 'Use this site']);
});

it('See its page and Show on map each call their own handler', async () => {
  const onPage = jest.fn();
  const onMap = jest.fn();
  const t = await render(<MapPickCard {...base} onAction={() => {}} onPage={onPage} onMap={onMap} />);
  await fireEvent.press(t.getByText('See its page'));
  expect(onPage).toHaveBeenCalledTimes(1);
  expect(onMap).not.toHaveBeenCalled();
  await fireEvent.press(t.getByText('Show on map'));
  expect(onMap).toHaveBeenCalledTimes(1);
  expect(onPage).toHaveBeenCalledTimes(1);
});

it('draws neither link without its handler', async () => {
  const t = await render(<MapPickCard {...base} onAction={() => {}} />);
  expect(textIn(t)).not.toContain('See its page');
  expect(textIn(t)).not.toContain('Show on map');
});

it('carries no vertical padding on a Text that clamps its lines', async () => {
  // The web clamps at the padding box, so padding under a clamped Text shows a piece of the next line.
  const t = await render(<MapPickCard {...base} description="A long text." onPage={() => {}} onAction={() => {}} />);
  const clamped = t.root?.queryAll((n) => n.type === 'Text' && n.props.numberOfLines != null) ?? [];
  expect(clamped.length).toBeGreaterThan(0);
  for (const n of clamped) {
    const s = StyleSheet.flatten(n.props.style) ?? {};
    expect(s.paddingTop ?? 0).toBe(0);
    expect(s.paddingBottom ?? 0).toBe(0);
    expect(s.paddingVertical ?? 0).toBe(0);
  }
});
