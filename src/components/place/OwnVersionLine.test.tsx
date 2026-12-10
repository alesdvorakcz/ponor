import { fireEvent, render, screen, type RenderResult } from '@testing-library/react-native';

import { setActiveLanguage } from '../../i18n';
import { unexpectedGraphics } from '../../testing/unexpectedGraphics';
import { makeStyles, OWN_VERSION_HIT_SLOP, OWN_VERSION_HIT_SLOP_UNDER_CONTROL } from '../../theme/styles';
import { OwnVersionLine, publicPositionLine, publicValueLine } from './OwnVersionLine';

const styles = makeStyles('light');

function nodesIn(t: RenderResult, style: keyof typeof styles) {
  const all = t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
  return all.filter((n) => [n.props?.style].flat(5).includes(styles[style]));
}

const line = (over: Partial<Parameters<typeof OwnVersionLine>[0]> = {}) =>
  render(
    <OwnVersionLine
      field="max_depth_m"
      name="Site depth"
      state="yours"
      publicText="public 5–30 m"
      onUsePublic={jest.fn()}
      scheme="light"
      {...over}
    />,
  );

afterEach(() => setActiveLanguage('en'));

describe('what the line says', () => {
  it('says yours, or yours · waiting for approval, under the field it stands with', async () => {
    await line();
    expect(screen.getByText('yours')).toBeTruthy();
    await line({ state: 'waiting' });
    expect(screen.getByText('yours · waiting for approval')).toBeTruthy();
  });

  it('names its field where it stands apart from it — under the tiles, the country, a field emptied', async () => {
    await line({ field: 'entry', name: 'Entry', named: true });
    expect(screen.getByText('Entry · yours')).toBeTruthy();
    await line({ field: 'entry', name: 'Entry', named: true, state: 'waiting' });
    expect(screen.getByText('Entry · yours · waiting for approval')).toBeTruthy();
  });

  it('says the position in its own words', async () => {
    await line({ field: 'position', name: 'Position' });
    expect(screen.getByText('your position')).toBeTruthy();
    await line({ field: 'position', name: 'Position', state: 'waiting' });
    expect(screen.getByText('your position · waiting for approval')).toBeTruthy();
  });

  it('ends in Public version, its words muted and the control in ink, with §0.6’s drawn chevron', async () => {
    const t = await line();
    expect(nodesIn(t, 'ownVersionState').map((n) => n.children.join(''))).toEqual(['yours']);
    expect(nodesIn(t, 'ownVersionControlLabel').map((n) => n.children.join(''))).toEqual(['Public version']);
    expect(nodesIn(t, 'disclosureChevron')).toHaveLength(1);
    expect(styles.ownVersionState.color).toBe(styles.siteRegion.color);
    expect(styles.ownVersionControlLabel.color).toBe(styles.siteFactValue.color);
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    await line({ field: 'entry', name: 'Vstup', named: true, state: 'waiting' });
    expect(screen.getByText('Vstup · vaše verze · čeká na schválení')).toBeTruthy();
    expect(screen.getByText('Veřejná verze')).toBeTruthy();
  });
});

describe('Public version', () => {
  it('opens the public value in place, set in from a rule, and turns the chevron', async () => {
    const t = await line();
    expect(screen.queryByText('public 5–30 m')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { expanded: false }));
    expect(nodesIn(t, 'ownVersionPublic').map((n) => n.children.join(''))).toEqual(['public 5–30 m']);
    expect(styles.ownVersionPublic.borderLeftWidth).toBe(1.5);
    expect(styles.ownVersionPublic.paddingLeft).toBe(12);
    expect(nodesIn(t, 'disclosureChevronExpanded')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { expanded: true }));
    expect(screen.queryByText('public 5–30 m')).toBeNull();
  });

  it('is heard as the state with the field, and an expanding button', async () => {
    await line({ state: 'waiting' });
    const control = screen.getByRole('button', { name: 'Site depth: yours · waiting for approval, Public version' });
    expect(control.props.accessibilityState).toEqual({ expanded: false });
  });

  it('is a 22 pt row made a 48 pt target by slop', async () => {
    const t = await line();
    const row = nodesIn(t, 'ownVersionRow')[0]!;
    expect(row.props.hitSlop).toEqual(OWN_VERSION_HIT_SLOP);
    expect(styles.ownVersionRow.minHeight).toBe(22);
    expect((styles.ownVersionRow.minHeight as number) + OWN_VERSION_HIT_SLOP.top + OWN_VERSION_HIT_SLOP.bottom).toBe(48);
  });

  it('puts all its slop below it when it stands straight under a control, still a 48 pt target', async () => {
    const t = await line({ underControl: true });
    const row = nodesIn(t, 'ownVersionRow')[0]!;
    expect(row.props.hitSlop).toEqual(OWN_VERSION_HIT_SLOP_UNDER_CONTROL);
    expect(OWN_VERSION_HIT_SLOP_UNDER_CONTROL.top).toBe(0);
    expect(
      (styles.ownVersionRow.minHeight as number) + OWN_VERSION_HIT_SLOP_UNDER_CONTROL.top + OWN_VERSION_HIT_SLOP_UNDER_CONTROL.bottom,
    ).toBe(48);
  });
});

describe('Use the public version', () => {
  it('is offered, opened, for a field that is yours, and drops it at once with no question', async () => {
    const onUsePublic = jest.fn();
    const t = await line({ onUsePublic });
    expect(screen.queryByText('Use the public version')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /Public version/ }));
    expect(nodesIn(t, 'ownVersionUse')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Use the public version' }));
    expect(onUsePublic).toHaveBeenCalledTimes(1);
  });

  it('is never offered for a field waiting for approval: opened, it shows only the public value', async () => {
    await line({ state: 'waiting' });
    await fireEvent.press(screen.getByRole('button', { name: /Public version/ }));
    expect(screen.getByText('public 5–30 m')).toBeTruthy();
    expect(screen.queryByText('Use the public version')).toBeNull();
  });

  it('is the outlined button, the column’s width', async () => {
    expect(styles.ownVersionUse).toMatchObject({ minHeight: 48, borderWidth: 1, borderRadius: 12 });
    expect(styles.ownVersionUse.alignSelf).toBeUndefined();
    expect(styles.ownVersionUseLabel).toEqual(styles.placeStateCardButtonLabel);
  });
});

it('paints nothing of its own, opened', async () => {
  const t = await line();
  await fireEvent.press(screen.getByRole('button', { name: /Public version/ }));
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

describe('the opened words', () => {
  it('says the public value as the page draws it, — when the public place has none', () => {
    expect(publicValueLine('5–30 m')).toBe('public 5–30 m');
    expect(publicValueLine(null)).toBe('public —');
    setActiveLanguage('cs');
    expect(publicValueLine('5–30 m')).toBe('veřejně 5–30 m');
  });

  it('adds how far the public pin is from the diver’s', () => {
    const at = { latitude: 43.0512, longitude: 16.2048 };
    const mine = { latitude: 43.05214, longitude: 16.20512 };
    expect(publicPositionLine(at, mine, 'metric')).toBe('public 43.05120, 16.20480 · 110 m away');
    setActiveLanguage('cs');
    expect(publicPositionLine(at, mine, 'metric')).toBe('veřejně 43.05120, 16.20480 · 110 m odtud');
  });

  it('is — for a public place with no pin, and drops the distance without the diver’s', () => {
    const none = { latitude: null, longitude: null };
    expect(publicPositionLine(none, { latitude: 43.05214, longitude: 16.20512 }, 'metric')).toBe('public —');
    expect(publicPositionLine({ latitude: 43.0512, longitude: 16.2048 }, none, 'metric')).toBe('public 43.05120, 16.20480');
  });
});

describe('the fold mark', () => {
  it('draws its chevron through RowMark and turns it when open', async () => {
    await line();
    const fold = () => screen.getByTestId('row-mark-fold', { includeHiddenElements: true });
    expect([fold().props.style].flat(5)).not.toContain(makeStyles('light').disclosureChevronExpanded);
    await fireEvent.press(screen.getByRole('button'));
    expect([fold().props.style].flat(5)).toContain(makeStyles('light').disclosureChevronExpanded);
  });
});
