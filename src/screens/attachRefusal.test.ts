import { router } from 'expo-router';

import { dive } from '../domain/diveFixture';
import { setActiveLanguage } from '../i18n';
import { notify } from '../platform/notify';
import { attachHolderIn, notifyAttachRefusal, notifyAttachRefusalIn } from './attachRefusal';

jest.mock('../platform/notify', () => ({ notify: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const mockNotify = notify as jest.Mock;
const mockPush = router.push as jest.Mock;

afterEach(() => {
  mockNotify.mockReset();
  mockPush.mockReset();
  setActiveLanguage('en');
});

/** What the one `notify` call was handed. */
function notice(): { title: string; body: string; okLabel: string; action?: { label: string; onPress: () => void } } {
  expect(mockNotify).toHaveBeenCalledTimes(1);
  return mockNotify.mock.calls[0][0];
}

const HOLDER = { number: 47, date: '29 Nov 2026', site: 'Vrak Teti — jižní ostroh' };

describe('a file already on another live dive', () => {
  it('names the dive by its number, date and site, and says what to do', () => {
    notifyAttachRefusal({ kind: 'heldBy', diveId: 'd47' }, HOLDER, jest.fn());
    const { title, body, okLabel } = notice();
    expect(title).toBe('This profile is already on dive #47');
    expect(body).toBe('29 Nov 2026 · Vrak Teti — jižní ostroh. If that dive is a duplicate, delete it and try again.');
    expect(okLabel).toBe('OK');
  });

  it('offers Show dive #47, which opens the dive holding the file', () => {
    const onShowDive = jest.fn();
    notifyAttachRefusal({ kind: 'heldBy', diveId: 'd47' }, HOLDER, onShowDive);
    const { action } = notice();
    expect(action?.label).toBe('Show dive #47');
    expect(onShowDive).not.toHaveBeenCalled();
    action?.onPress();
    expect(onShowDive).toHaveBeenCalledWith('d47');
  });

  it('calls a dive with no site what the logbook calls it', () => {
    notifyAttachRefusal({ kind: 'heldBy', diveId: 'd47' }, { ...HOLDER, site: null }, jest.fn());
    expect(notice().body).toBe('29 Nov 2026 · Unnamed site. If that dive is a duplicate, delete it and try again.');
  });

  // The holder is read from the logbook the page holds; a read that has not caught up yet still
  // refuses, and still opens the dive — it only cannot say which one it is.
  it('still refuses and opens the dive when the holder is not known, with a dash for the number', () => {
    const onShowDive = jest.fn();
    notifyAttachRefusal({ kind: 'heldBy', diveId: 'd47' }, null, onShowDive);
    const { title, body, action } = notice();
    expect(title).toBe('This profile is already on dive #—');
    expect(body).toBe('If that dive is a duplicate, delete it and try again.');
    expect(action?.label).toBe('Show dive #—');
    action?.onPress();
    expect(onShowDive).toHaveBeenCalledWith('d47');
  });

  it('says it in Czech', () => {
    setActiveLanguage('cs');
    notifyAttachRefusal({ kind: 'heldBy', diveId: 'd47' }, { ...HOLDER, date: '29 lis 2026' }, jest.fn());
    const { title, body, action } = notice();
    expect(title).toBe('Tento profil už má ponor #47');
    expect(body).toBe('29 lis 2026 · Vrak Teti — jižní ostroh. Pokud je ten ponor duplikát, smažte ho a zkuste to znovu.');
    expect(action?.label).toBe('Zobrazit ponor #47');
  });
});

it('refuses a file other than the one a dive was imported from, with no action', () => {
  notifyAttachRefusal({ kind: 'otherFile' }, null, jest.fn());
  const { title, body, action } = notice();
  expect(title).toBe('This dive came from another file');
  expect(body).toBe('Only the file this dive was imported from can add its profile.');
  expect(action).toBeUndefined();
});

it('says a dive deleted meanwhile was not written to', () => {
  notifyAttachRefusal({ kind: 'gone' }, null, jest.fn());
  const { title, body, action } = notice();
  expect(title).toBe('This dive was deleted');
  expect(body).toBe('Nothing was saved.');
  expect(action).toBeUndefined();
});

// The dive page and the *Add profile* page both hold the logbook; the holder is read from it here,
// once, so neither screen words the date or the site, or opens the dive, its own way (#25 review).
describe('a refusal raised from the logbook a screen holds', () => {
  const LOGBOOK = {
    dives: [
      dive({ id: 'd47', date: '2026-11-28', siteName: 'Vrak Teti — jižní ostroh' }),
      dive({ id: 'd48', date: '2026-11-29', centerName: 'Ponorka' }),
    ],
    numbers: new Map([
      ['d47', 47],
      ['d48', 48],
    ]),
  };

  it('names the holder by its number, its date as the logbook writes it, and its site', () => {
    expect(attachHolderIn(LOGBOOK, 'd47')).toEqual({ number: 47, date: '28 Nov 2026', site: 'Vrak Teti — jižní ostroh' });
    // A dive with no site goes by what the logbook calls it — its centre here.
    expect(attachHolderIn(LOGBOOK, 'd48')?.site).toBe('Ponorka');
  });

  it('answers null for a dive the read has not caught up with, and no number for one it has not numbered', () => {
    expect(attachHolderIn(LOGBOOK, 'd99')).toBeNull();
    expect(attachHolderIn({ ...LOGBOOK, numbers: new Map() }, 'd47')?.number).toBeNull();
  });

  it('raises the held-by alert with that holder, and Show dive opens the dive holding the file', () => {
    notifyAttachRefusalIn({ kind: 'heldBy', diveId: 'd47' }, LOGBOOK);
    const { title, body, action } = notice();
    expect(title).toBe('This profile is already on dive #47');
    expect(body).toBe('28 Nov 2026 · Vrak Teti — jižní ostroh. If that dive is a duplicate, delete it and try again.');
    action?.onPress();
    expect(mockPush).toHaveBeenCalledWith('/dive/d47');
  });

  it('raises the other refusals as they are', () => {
    notifyAttachRefusalIn({ kind: 'gone' }, LOGBOOK);
    expect(notice()).toMatchObject({ title: 'This dive was deleted', body: 'Nothing was saved.' });
  });
});
