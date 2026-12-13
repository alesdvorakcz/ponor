import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';

import type { MapRegion } from '../../domain/mapSites';
import { setActiveLanguage } from '../../i18n';
import { DiveMap } from '../DiveMap';
import { PlacingPane } from './PlacingPane';

jest.mock('../DiveMap', () => ({ DiveMap: jest.fn(() => null) }));

const POINT = { latitude: 43.0571, longitude: 16.2318 };

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

function mapProps() {
  const call = (DiveMap as unknown as jest.Mock).mock.calls.at(-1);
  if (call === undefined) throw new Error('the map was not drawn');
  return call[0] as { region: MapRegion; onRegionSettled: (region: MapRegion) => void; marks: unknown[] };
}

async function settle(latitude: number, longitude: number) {
  await act(async () => mapProps().onRegionSettled({ latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 }));
}

describe('PlacingPane', () => {
  it('opens on the place and reads its position out', async () => {
    await render(<PlacingPane point={POINT} nearby={[]} onUse={jest.fn()} onCancel={jest.fn()} />);
    expect(mapProps().region).toMatchObject(POINT);
    expect(screen.getByText('43.05710, 16.23180')).toBeTruthy();
  });

  it('uses the centre the map settled on, not the point it opened on', async () => {
    const onUse = jest.fn();
    await render(<PlacingPane point={POINT} nearby={[]} onUse={onUse} onCancel={jest.fn()} />);
    await settle(43.0667, 16.191);
    expect(screen.getByText('43.06670, 16.19100')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Use this position' }));
    expect(onUse).toHaveBeenCalledTimes(1);
    expect(onUse).toHaveBeenCalledWith({ latitude: 43.0667, longitude: 16.191 });
  });

  it('hands the neighbours to the map as its marks, and leaves on Cancel', async () => {
    const onCancel = jest.fn();
    const mark = { key: 'n1', label: 'Hrid', name: 'Hrid', point: { latitude: 43.06, longitude: 16.2 }, kind: 'community' as const };
    await render(<PlacingPane point={POINT} nearby={[mark]} onUse={jest.fn()} onCancel={onCancel} />);
    expect(mapProps().marks).toEqual([mark]);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('says its hint in Czech too', async () => {
    setActiveLanguage('cs');
    await render(<PlacingPane point={POINT} nearby={[]} onUse={jest.fn()} onCancel={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Použít tuto polohu' })).toBeTruthy();
  });
});
