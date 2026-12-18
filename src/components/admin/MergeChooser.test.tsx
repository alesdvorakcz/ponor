import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';

import { AdminCallError, fetchPlace, mergePlace, searchPlaces } from '../../cloud/admin';
import { setActiveLanguage } from '../../i18n';
import { doubleTap } from '../../testing/doubleTap';
import { makeStyles } from '../../theme/styles';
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
      <MergeChooser kind="site" placeId={SITE_ID} nearby={NEARBY} name="Rt Example" placeStatus="pending" dives={1} mergedHere={0} onMerged={jest.fn()} onCancel={jest.fn()} {...props} />
      <AdminOverlayHost store={store} />
    </AdminOverlayContext.Provider>
  );
}

async function pickWall() {
  await fireEvent.press(screen.getByLabelText('Public Wall'));
  await fireEvent.press(screen.getByLabelText('Merge into Public Wall…'));
}

describe('MergeChooser', () => {
  it('keeps the place’s own header above, and selects a candidate without asking yet', async () => {
    await render(<Harness head={<Text>THE HEADER</Text>} />);
    expect(screen.getByText('THE HEADER')).toBeTruthy();
    const button = screen.getByLabelText('Merge into…');
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    // Nothing to merge into yet, so it looks it (#153): dimmed until a candidate is picked.
    const dims = (label: string) => [screen.getByLabelText(label).props.style].flat(5).includes(makeStyles('light').controlWaiting);
    expect(dims('Merge into…')).toBe(true);
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    expect(dims('Merge into Public Wall…')).toBe(false);
    expect(screen.getByLabelText('Public Wall').props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));
    expect(screen.queryByText(/^Merge Rt Example into/u)).toBeNull();
    expect(screen.getByLabelText('Merge into Public Wall…').props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
  });

  it('shows the ring beside its words while the search is on its way', async () => {
    let answer: (hits: unknown[]) => void = () => {};
    (searchPlaces as jest.Mock).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render(<Harness />);
    await fireEvent.changeText(screen.getByLabelText('Search every public place'), 'wall');
    await waitFor(() => expect(screen.getByTestId('busy-ring')).toBeTruthy());
    expect(screen.getByText('Searching…')).toBeTruthy();
    await act(async () => answer([]));
    expect(screen.queryByTestId('busy-ring')).toBeNull();
  });

  it('says a failed search is a failed search, with Try again, not that nothing matches', async () => {
    (searchPlaces as jest.Mock).mockRejectedValueOnce(new AdminCallError('admin_search_places', { message: 'Failed to fetch' }));
    await render(<Harness />);
    await fireEvent.changeText(screen.getByLabelText('Search every public place'), 'wall');
    await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
    expect(screen.queryByText('No public place matches.')).toBeNull();
    (searchPlaces as jest.Mock).mockResolvedValue([]);
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.getByText('No public place matches.')).toBeTruthy());
  });

  it('lists the public neighbours to pick and greys one in review with approve it first', async () => {
    await render(<Harness />);
    expect(screen.getByLabelText('Public Wall')).toBeTruthy();
    expect(screen.getByText('public · 380 m')).toBeTruthy();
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
    await pickWall();
    expect(screen.getByText('Merge Rt Example into Public Wall?')).toBeTruthy();
    expect(
      screen.getByText(
        'Rt Example disappears for everyone who has it, on their next sync. The 14 dives logged there point at Public Wall from now on, and keep the names they were logged with. 2 places merged into it before go with it. A merge cannot be undone.',
      ),
    ).toBeTruthy();
    // the dialog is modal, so the one Cancel reachable is its own: it closes it without a call
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(screen.queryByText('Merge Rt Example into Public Wall?')).toBeNull();
    expect(mergePlace).not.toHaveBeenCalled();
  });

  it('says one dive, and no earlier merges, in the singular and the plain', async () => {
    await render(<Harness dives={1} />);
    await pickWall();
    expect(
      screen.getByText(
        'Rt Example disappears for everyone who has it, on their next sync. The 1 dive logged there points at Public Wall from now on, and keeps the name it was logged with. A merge cannot be undone.',
      ),
    ).toBeTruthy();
  });

  it('says no dive when there is none', async () => {
    await render(<Harness dives={0} />);
    await pickWall();
    expect(screen.getByText(/No dive is logged there\./u)).toBeTruthy();
  });

  it('merges once on a double press and says how many earlier merges went along', async () => {
    let finish: (moved: number) => void = () => {};
    (mergePlace as jest.Mock).mockReturnValue(new Promise<number>((resolve) => (finish = resolve)));
    const onMerged = jest.fn();
    await render(<Harness onMerged={onMerged} />);
    await pickWall();
    await doubleTap(screen.getByLabelText('Merge'));
    expect(mergePlace).toHaveBeenCalledTimes(1);
    expect(mergePlace).toHaveBeenCalledWith({}, 'site', SITE_ID, PUBLIC_ID);
    await act(async () => finish(2));
    expect(onMerged).toHaveBeenCalledWith(2);
  });

  it('names the reason when the one picked is not public after all, and keeps the place', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace());
    const onGone = jest.fn();
    await render(<Harness onGone={onGone} />);
    await pickWall();
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(screen.getByText('Not merged: the place you picked is not public (any more), so nothing was done.')).toBeTruthy());
    expect(onGone).not.toHaveBeenCalled();
    expect(screen.queryByText('Merge Rt Example into Public Wall?')).toBeNull();
  });

  it('on a public place, a 55000 with the place still public is about the one picked, and the pane stays', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'active' }));
    const onGone = jest.fn();
    await render(<Harness placeStatus="active" onGone={onGone} />);
    await pickWall();
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(screen.getByText('Not merged: the place you picked is not public (any more), so nothing was done.')).toBeTruthy());
    expect(onGone).not.toHaveBeenCalled();
    // the pick is cleared
    expect(screen.getByLabelText('Merge into…').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
  });

  it('on a place in review, approved meanwhile is said and handed to the pane, so the list drops it', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'active' }));
    const onGone = jest.fn();
    await render(<Harness onGone={onGone} />);
    await pickWall();
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(onGone).toHaveBeenCalledTimes(1));
    expect(onGone).toHaveBeenCalledWith('Not merged: it is public already, so it has left the list.');
  });

  it('on a public place, one that became something else is a line, and the pane stays', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'pending' }));
    const onGone = jest.fn();
    await render(<Harness placeStatus="active" onGone={onGone} />);
    await pickWall();
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(screen.getByText('Not merged: it changed meanwhile. Look at it again, then decide.')).toBeTruthy());
    expect(onGone).not.toHaveBeenCalled();
  });

  it('says it was merged meanwhile, and hands the line to the pane', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockResolvedValue(aPlace({ status: 'merged' }));
    const onGone = jest.fn();
    await render(<Harness onGone={onGone} />);
    await pickWall();
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(onGone).toHaveBeenCalledTimes(1));
    expect(onGone).toHaveBeenCalledWith('Not merged: it was merged into another place meanwhile, so it has left the list.');
  });

  it('says its creator took it back when it refused 55000 and the place is then P0002 to the admin', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_place', { code: 'P0002' }));
    const onGone = jest.fn();
    await render(<Harness onGone={onGone} />);
    await pickWall();
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(onGone).toHaveBeenCalledTimes(1));
    expect(onGone).toHaveBeenCalledWith('Not merged: its creator took it back before you did, so it has left the list.');
  });

  it('says the refusal, not a guess, when the look at the place fails too', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: '55000' }));
    (fetchPlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_place', { message: 'Failed to fetch' }));
    await render(<Harness />);
    await pickWall();
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(screen.getByText('Couldn’t reach the server, so nothing changed.')).toBeTruthy());
    expect(screen.queryByText(/not public/u)).toBeNull();
  });

  it('says it is no longer there when the server says P0002 to the merge', async () => {
    (mergePlace as jest.Mock).mockRejectedValue(new AdminCallError('admin_merge_place', { code: 'P0002' }));
    const onGone = jest.fn();
    await render(<Harness onGone={onGone} />);
    await pickWall();
    await fireEvent.press(screen.getByLabelText('Merge'));
    await waitFor(() => expect(onGone).toHaveBeenCalledWith('It is no longer there.'));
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
    expect(screen.getByLabelText('Sloučit do…')).toBeTruthy();
    expect(screen.getByText(/v kontrole — nejdřív ho schvalte/u)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Public Wall'));
    await fireEvent.press(screen.getByLabelText('Sloučit do Public Wall…'));
    expect(screen.getByText('Sloučit Rt Example do Public Wall?')).toBeTruthy();
    expect(screen.getByText(/5 ponorů, které jsou u něj zapsané, bude odteď ukazovat na Public Wall/u)).toBeTruthy();
    expect(screen.getByText(/3 místa, která do něj byla dříve sloučena, půjdou s ním\./u)).toBeTruthy();
  });
});
