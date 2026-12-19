import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';

import type { MapRegion } from '../../domain/mapSites';
import { setActiveLanguage } from '../../i18n';
import { makeStyles } from '../../theme/styles';
import { DiveMap } from '../DiveMap';
import { PlaceEditor } from './PlaceEditor';

jest.mock('../DiveMap', () => ({ DiveMap: jest.fn(() => null) }));

const SITE = {
  name: 'Rt Example',
  country: 'HR',
  water_body: 'ocean',
  entry: ['boat'],
  site_types: ['wall', 'reef'],
  max_depth_m: 32,
  altitude_m: null,
  alt_names: ['Cape Example'],
  latitude: 43.0571,
  longitude: 16.2318,
  description: 'A wall on the south-west point.',
};

const CENTRE = {
  name: 'Example Diving',
  country: 'HR',
  website: 'https://example.com',
  phone: '+385 1 555 0100',
  services: ['air'],
  latitude: 43.5,
  longitude: 16.4,
};

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

async function render_(over: Partial<React.ComponentProps<typeof PlaceEditor>> = {}) {
  const onSave = jest.fn();
  const onCancel = jest.fn();
  await render(<PlaceEditor kind="site" values={SITE} onSave={onSave} onCancel={onCancel} saveLabel="Save" busy={false} {...over} />);
  return { onSave, onCancel };
}

const save = async () => await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

describe('PlaceEditor', () => {
  it('sends only the description when only the description was edited', async () => {
    const { onSave } = await render_();
    await fireEvent.changeText(screen.getByLabelText('Description'), 'The wall below the lighthouse.');
    await save();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({ description: 'The wall below the lighthouse.' });
  });

  it('sends a cleared field as null', async () => {
    const { onSave } = await render_();
    await fireEvent.changeText(screen.getByLabelText('Description'), '');
    await save();
    expect(onSave).toHaveBeenCalledWith({ description: null });
  });

  it('keeps Save shut while nothing differs, and while it is busy', async () => {
    const { onSave } = await render_();
    // Nothing changed yet, so it looks it (#153): dimmed until something differs.
    const dims = () => [screen.getByRole('button', { name: 'Save' }).props.style].flat(5).includes(makeStyles('light').controlWaiting);
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(dims()).toBe(true);
    await save();
    expect(onSave).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Description'), 'x');
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState).toMatchObject({ disabled: false });
    expect(dims()).toBe(false);
  });

  it('shuts Save while busy', async () => {
    const { onSave } = await render_({ busy: true });
    await fireEvent.changeText(screen.getByLabelText('Description'), 'x');
    await save();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('treats text set back to what it was as no change', async () => {
    const { onSave } = await render_();
    await fireEvent.changeText(screen.getByLabelText('Description'), 'other');
    await fireEvent.changeText(screen.getByLabelText('Description'), 'A wall on the south-west point.  ');
    await save();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('sends the moved pin as a pair and never the country', async () => {
    const { onSave } = await render_();
    await fireEvent.press(screen.getByRole('button', { name: 'Move the pin' }));
    const props = (DiveMap as unknown as jest.Mock).mock.calls.at(-1)?.[0] as { onRegionSettled: (r: MapRegion) => void };
    await act(async () => props.onRegionSettled({ latitude: 43.0667, longitude: 16.191, latitudeDelta: 0.01, longitudeDelta: 0.01 }));
    await fireEvent.press(screen.getByRole('button', { name: 'Use this position' }));
    expect(screen.getByText('43.06670, 16.19100')).toBeTruthy();
    await save();
    expect(onSave).toHaveBeenCalledWith({ latitude: 43.0667, longitude: 16.191 });
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('country');
  });

  it('leaves the editor unchanged when placing is cancelled', async () => {
    const { onSave } = await render_();
    await fireEvent.press(screen.getByRole('button', { name: 'Move the pin' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Description')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the country as a code with its name beside it, and sends it only when edited', async () => {
    const { onSave } = await render_();
    expect(screen.getByLabelText('Country').props.value).toBe('HR');
    expect(screen.getByText('Croatia')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Country'), 'SI');
    expect(screen.getByText('Slovenia')).toBeTruthy();
    await save();
    expect(onSave).toHaveBeenCalledWith({ country: 'SI' });
  });

  it('shows a field the app has no control for as raw text and never sends it', async () => {
    const { onSave } = await render_({ values: { ...SITE, region_id: 'r-17', mystery: { a: 1 } } });
    expect(screen.getByText('region_id')).toBeTruthy();
    expect(screen.getByText('r-17')).toBeTruthy();
    expect(screen.getByText('{"a":1}')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Description'), 'x');
    await save();
    expect(onSave).toHaveBeenCalledWith({ description: 'x' });
  });

  it('reads the depth in metres and sends a number, or null once cleared', async () => {
    const { onSave } = await render_();
    await fireEvent.changeText(screen.getByLabelText('Site depth'), '36,5');
    await save();
    expect(onSave).toHaveBeenLastCalledWith({ max_depth_m: 36.5 });
    await fireEvent.changeText(screen.getByLabelText('Site depth'), '');
    await save();
    expect(onSave).toHaveBeenLastCalledWith({ max_depth_m: null });
  });

  it('toggles a set and picks a water body, sending the whole new value', async () => {
    const { onSave } = await render_();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Entry: Shore' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Water body: Lake' }));
    await save();
    expect(onSave).toHaveBeenCalledWith({ entry: ['shore', 'boat'], water_body: 'lake' });
  });

  it('does not take a name cleared away', async () => {
    const { onSave } = await render_();
    await fireEvent.changeText(screen.getByLabelText('Name'), '   ');
    await save();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('draws a centre with its own fields and no site ones', async () => {
    const { onSave } = await render_({ kind: 'center', values: CENTRE });
    expect(screen.queryByLabelText('Site depth')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Phone'), '');
    await save();
    expect(onSave).toHaveBeenCalledWith({ phone: null });
  });

  it('draws a place with no position, odd values and a line without throwing', async () => {
    const { onCancel } = await render_({
      values: { name: null, entry: 'boat', site_types: [3, null, 'wall'], alt_names: 'x', description: 7 },
      line: 'Everyone gets it on their next sync.',
    });
    expect(screen.getByText('Everyone gets it on their next sync.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move the pin' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
