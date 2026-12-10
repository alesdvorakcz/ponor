import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';

import { AdminCallError, fetchPlace, mergePlace, searchPlaces } from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import { doubleTap } from '../../testing/doubleTap';
import { AdminOverlayContext, AdminOverlayHost, createOverlayStore } from './AdminOverlay';
import { aPlace, OTHER_ID, PUBLIC_ID, REVIEW_ID, SITE_ID } from './adminFixtures';
import { MergeChooser, type MergeChooserProps } from './MergeChooser';

jest.mock('../../cloud/supabase', () => ({ cloud: { configured: true, client: {} } }));
jest.mock('../../cloud/admin', () => ({
  ...jest.requireActual('../../cloud/admin'),
  fetchPlace: jest.fn(),
  mergePlace: jest.fn(),
  searchPlaces: jest.fn(),
}));

afterEach(async () => {
  await cleanup();
  setActiveLanguage('en');
  jest.clearAllMocks();
});

const NEARBY = aPlace().nearby;

/** The chooser with the area's overlay, so its dialog is drawn where the area draws it. */
function Harness(props: Partial<MergeChooserProps>) {
  const [store] = useState(createOverlayStore);
  return (
    <AdminOverlayContext.Provider value={store}>
      <MergeChooser kind="site" placeId={SITE_ID} nearby={NEARBY} name="Rt Example" dives={1} onMerged={jest.fn()} onCancel={jest.fn()} {...props} />
      <AdminOverlayHost store={store} />
    </AdminOverlayContext.Provider>
  );
}

describe('MergeChooser', () => {
  it('lists the public neighbours to pick and greys one in review with approve it first', async () => {
    await render(<Harness />);
    expect(screen.getByLabelText('Public Wall')).toBeTruthy();
    expect(screen.getByText('380 m')).toBeTruthy();
    const greyed = screen.getByLabelText('Other Cape · in review — approve it first to merge into it');
    expect(greyed.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    // a press on it opens nothing
    await fireEvent.press(greyed);
    expect(screen.queryByText(/^Merge Rt Example into/u)).toBeNull();
  });

  it('searches every public place after a pause, and leaves out this place and any not public', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([
      { kind: 'site', id: OTHER_ID, name: 'Found Wall', status: 'active', country: 'HR', position: null, dives: 3, creatorEmail: null, mergedIntoName: null },
      { kind: 'site', id: SITE_ID, name: 'Itself', status: 'active', country: 'HR', position: null, dives: 0, creatorEmail: null, mergedIntoName: null },
      { kind: 'site', id: REVIEW_ID, name: 'Not public', status: 'pending', country: null, position: null, dives: 0, creatorEmail: null, mergedIntoName: null },
    ]);
    await render(<Harness />);
    await fireEvent.changeText(screen.getByLabelText('Search every public place'), 'wall');
    await waitFor(() => expect(screen.getByLabelText('Found Wall')).toBeTruthy());
    expect(searchPlaces).toHaveBeenCalledWith({}, { query: 'wall', kind: 'site', statuses: ['active'], limit: 20 });
    expect(screen.queryByText('Itself')).toBeNull();
    expect(screen.queryByText('Not public')).toBeNull();
  });

  it('says nothing matches', async () => {
    (searchPlaces as jest.Mock).mockResolvedValue([]);
    await render(<Harness />);
    await fireEvent.changeText(screen.getByLabelText('Search every public place'), 'zzz');
    await waitFor(() => expect(screen.getByText('No public place matches.')).toBeTruthy());
  });

  it('asks before it merges, naming the dives and the earlier merges that go along', async () => {
    await render(<Harness dives={14} mergedHere={2} />);
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    expect(screen.getByText('Merge Rt Example into Public Wall?')).toBeTruthy();
    expect(
      screen.getByText(
        'Rt Example leaves every phone that holds it. The 14 dives logged there point at Public Wall from now on, and keep the names they were logged with. 2 places merged into it before go with it. A merge cannot be undone.',
      ),
    ).toBeTruthy();
    // the dialog is modal, so the one Cancel reachable is its own: it closes it without a call
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(screen.queryByText('Merge Rt Example into Public Wall?')).toBeNull();
    expect(mergePlace).not.toHaveBeenCalled();
  });

  it('says one dive, and no earlier merges, in the singular and the plain', async () => {
    await render(<Harness dives={1} />);
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    expect(
      screen.getByText(
        'Rt Example leaves every phone that holds it. The 1 dive logged there points at Public Wall from now on, and keeps the name it was logged with. A merge cannot be undone.',
      ),
    ).toBeTruthy();
  });

  it('says no dive when there is none', async () => {
    await render(<Harness dives={0} />);
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    expect(screen.getByText(/No dive is logged there\./u)).toBeTruthy();
  });

  it('merges once on a double press and says how many earlier merges went along', async () => {
    let finish: (moved: number) => void = () => {};
    (mergePlace as jest.Mock).mockReturnValue(new Promise<number>((resolve) => (finish = resolve)));
    const onMerged = jest.fn();
    await render(<Harness onMerged={onMerged} />);
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    await doubleTap(screen.getByLabelText('Merge'));
    expect(mergePlace).toHaveBeenCalledTimes(1);
    expect(mergePlace).toHaveBeenCalledWith({}, 'site', SITE_ID, PUBLIC_ID);
    await act(async () => finish(2));
    expect(onMerged).toHaveBeenCalledWith(2);
  });

  it('names the reason when the one picked is not public after all', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace());
    const onGone = jest.fn();
    await render(<Harness onGone={onGone} />);
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(screen.getByText('Not merged: the place you picked is not public (any more), so nothing was done.')).toBeTruthy());
    expect(onGone).not.toHaveBeenCalled();
    expect(screen.queryByText('Merge Rt Example into Public Wall?')).toBeNull();
  });

  it('says it was merged meanwhile, and lets the list drop it', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'merged' }));
    const onGone = jest.fn();
    await render(<Harness onGone={onGone} />);
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() =>
      expect(screen.getByText('Not merged: it was merged into another place meanwhile, so it has left the list.')).toBeTruthy(),
    );
    expect(onGone).toHaveBeenCalled();
  });

  it('says it is gone when the server says so', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: 'P0002' }));
    const onGone = jest.fn();
    await render(<Harness onGone={onGone} />);
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(screen.getByText('It is no longer there.')).toBeTruthy());
    expect(onGone).toHaveBeenCalled();
  });

  it('cancels', async () => {
    const onCancel = jest.fn();
    await render(<Harness onCancel={onCancel} />);
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(onCancel).toHaveBeenCalled();
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    await render(<Harness dives={5} mergedHere={3} />);
    expect(screen.getByText('Sloučit do')).toBeTruthy();
    expect(screen.getByText(/v kontrole — nejdřív ho schvalte/u)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    expect(screen.getByText('Sloučit Rt Example do Public Wall?')).toBeTruthy();
    expect(screen.getByText(/5 ponorů, které jsou u něj zapsané, bude odteď ukazovat na Public Wall/u)).toBeTruthy();
    expect(screen.getByText(/3 místa, která do něj byla dříve sloučena, půjdou s ním\./u)).toBeTruthy();
  });
});
