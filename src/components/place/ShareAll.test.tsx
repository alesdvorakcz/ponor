import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';

import { sharePlaces } from '../../db/catalogue';
import { useSuspended } from '../../db/useSuspended';
import { useTrusted } from '../../db/useTrusted';
import { type AddedPlace } from '../../domain/addedPlaces';
import { setActiveLanguage } from '../../i18n';
import { ConfirmSheet } from '../ConfirmSheet';
import { ShareAll } from './ShareAll';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
// The real sheet, watched: what it is handed while it fades is not in the tree Jest renders.
jest.mock('../ConfirmSheet', () => ({ ConfirmSheet: jest.fn(jest.requireActual('../ConfirmSheet').ConfirmSheet) }));
jest.mock('../../db/client', () => ({ db: 'the db' }));
jest.mock('../../db/catalogue', () => ({ sharePlaces: jest.fn() }));
jest.mock('../../db/useTrusted', () => ({ useTrusted: jest.fn() }));
jest.mock('../../db/useSuspended', () => ({ useSuspended: jest.fn() }));

const share = sharePlaces as jest.Mock;
const one = (id: string, hasPosition = true, kind: 'site' | 'center' = 'site') => ({ kind, place: { id }, state: 'onlyYours', hasPosition }) as AddedPlace;
const KEPT = [one('a'), one('b', true, 'center'), one('c', false)];

beforeEach(() => {
  jest.clearAllMocks();
  share.mockResolvedValue(undefined);
  (useTrusted as jest.Mock).mockReturnValue(false);
  (useSuspended as jest.Mock).mockReturnValue(false);
});

const head = (places: readonly AddedPlace[], signedIn = true) => <ShareAll scheme="dark" title="Only yours · 3" places={places} signedIn={signedIn} />;
const nodes = (t: RenderResult) => (t.root ? [t.root, ...t.root.queryAll(() => true)] : []);
const said = (t: RenderResult) => nodes(t).filter((n) => n.type === 'Text').map((n) => n.children.filter((c) => typeof c === 'string').join('')).filter((s) => s !== '');
const button = (t: RenderResult, label: string) => {
  const node = nodes(t).find((n) => n.props?.accessibilityLabel === label && n.props?.accessibilityRole === 'button');
  if (node === undefined) throw new Error(`no button ${label}`);
  return node;
};
const press = async (t: RenderResult, label: string) => fireEvent.press(button(t, label));

describe('the button', () => {
  it('stands beside the heading, and asks before anything is shared', async () => {
    const t = await render(head(KEPT));
    expect(said(t)).toEqual(['Only yours · 3', 'Share all']);
    await press(t, 'Share all');
    expect(said(t)).toEqual([
      'Only yours · 3',
      'Share all',
      'Others see them once they’re checked. Until then only you do, and you can change anything. 1 place without a position stays only yours.',
      'Share 2 places',
      'Cancel',
    ]);
    expect(share).not.toHaveBeenCalled();
  });

  it.each([
    ['none, where the group is not about sharing', []],
    ['one, which has a button on its own page', [one('a')]],
  ])('is not there for %s', async (_, places) => {
    expect(said(await render(head(places)))).toEqual(['Only yours · 3']);
  });

  it('is quiet when none of the places has a position, and says what they need', async () => {
    const t = await render(head([one('a', false), one('b', false)]));
    expect(said(t)).toEqual(['Only yours · 3', 'Share all', 'Others need to know where they are. Add a position to a place, and you can share it.']);
    expect(button(t, 'Share all').props.accessibilityState).toMatchObject({ disabled: true });
    await press(t, 'Share all');
    expect(said(t)).not.toContain('Cancel');
  });

  it('is quiet while sharing is off for the account, which outranks a missing position', async () => {
    (useSuspended as jest.Mock).mockReturnValue(true);
    for (const places of [KEPT, [one('a', false), one('b', false)]]) {
      const t = await render(head(places));
      expect(said(t).slice(0, 2)).toEqual(['Only yours · 3', 'Share all']);
      expect(said(t)[2]).toMatch(/^Sharing is off for your account/);
      expect(said(t)).toHaveLength(3);
      expect(button(t, 'Share all').props.accessibilityState).toMatchObject({ disabled: true });
      await cleanup();
    }
  });
});

describe('the confirmation', () => {
  it('shares the ones with a position, sites and centres, and closes', async () => {
    const t = await render(head(KEPT));
    await press(t, 'Share all');
    await press(t, 'Share 2 places');
    expect(share.mock.calls).toEqual([['the db', [{ kind: 'site', id: 'a' }, { kind: 'center', id: 'b' }]]]);
    expect(said(t)).toEqual(['Only yours · 3', 'Share all']);
  });

  it('shares nothing when it is cancelled', async () => {
    const t = await render(head(KEPT));
    await press(t, 'Share all');
    await press(t, 'Cancel');
    expect(share).not.toHaveBeenCalled();
    expect(said(t)).toEqual(['Only yours · 3', 'Share all']);
  });

  it('tells a trusted diver that the places are public with the next sync, and says nothing of staying when none does', async () => {
    (useTrusted as jest.Mock).mockReturnValue(true);
    const t = await render(head([one('a'), one('b')]));
    await press(t, 'Share all');
    expect(said(t)[2]).toBe('Others see them as soon as they sync.');
  });

  it('asks a guest to sign in, and shares nothing', async () => {
    const t = await render(head(KEPT, false));
    await press(t, 'Share all');
    expect(said(t).slice(2)).toEqual(['Places are shared by signed-in divers.', 'Sign in or create an account', 'Cancel']);
    await press(t, 'Sign in or create an account');
    expect(router.push).toHaveBeenCalledWith('/account');
    expect(share).not.toHaveBeenCalled();
  });

  it('survives a write that fails: the places are still there to share', async () => {
    share.mockRejectedValue(new Error('disk'));
    const t = await render(head(KEPT));
    await press(t, 'Share all');
    await press(t, 'Share 2 places');
    expect(said(t)).toEqual(['Only yours · 3', 'Share all']);
  });

  const sheet = () => {
    const [props] = (ConfirmSheet as jest.Mock).mock.lastCall as [{ visible: boolean; line: string; actions: { label: string }[] }];
    return [props.visible, props.actions[0]?.label, props.line.replace(/^.*anything\. /, '')];
  };

  // Found by the independent review: the write empties the list while the sheet is still fading out.
  it('counts live while it is open, and keeps the words it was answered with while it closes', async () => {
    const [a, b] = [one('c', false), one('d', false)];
    const t = await render(head([...KEPT, b]));
    await press(t, 'Share all');
    expect(sheet()).toEqual([true, 'Share 2 places', '2 places without a position stay only yours.']);
    await t.rerender(head([one('a'), a, b]));
    expect(sheet()).toEqual([true, 'Share 1 place', '2 places without a position stay only yours.']);
    await press(t, 'Share 1 place');
    await t.rerender(head([a, b]));
    expect(sheet()).toEqual([false, 'Share 1 place', '2 places without a position stay only yours.']);
  });

  // A sync can settle the places while the question is open.
  it.each([
    ['nothing is left to share', [one('c', false), one('d', false)]],
    ['one is left', [one('a')]],
  ])('goes when %s, and does not come back by itself', async (_, left) => {
    const t = await render(head(KEPT));
    await press(t, 'Share all');
    await t.rerender(head(left));
    expect(said(t)).not.toContain('Cancel');
    await t.rerender(head(KEPT));
    expect(said(t)).toEqual(['Only yours · 3', 'Share all']);
  });

  it('counts in Czech', async () => {
    setActiveLanguage('cs');
    try {
      for (const [go, stay, act, rest] of [
        [1, 1, 'Sdílet 1 místo', '1 místo bez polohy zůstane jen vaše.'],
        [3, 2, 'Sdílet 3 místa', '2 místa bez polohy zůstanou jen vaše.'],
        [5, 7, 'Sdílet 5 míst', '7 míst bez polohy zůstane jen vaše.'],
      ] as const) {
        const places = [...Array.from({ length: go }, (_, i) => one(`go${i}`)), ...Array.from({ length: stay }, (_, i) => one(`stay${i}`, false))];
        const t = await render(head(places));
        await press(t, 'Sdílet vše');
        expect(said(t)).toContain(act);
        expect(said(t)[2]).toBe(`Ostatní je uvidí po kontrole. Do té doby je vidíte jen vy a můžete na nich cokoli změnit. ${rest}`);
        await cleanup();
      }
    } finally {
      setActiveLanguage('en');
    }
  });
});
