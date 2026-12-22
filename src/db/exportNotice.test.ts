import { setActiveLanguage } from '../i18n';
import {
  dismissExportNotice,
  exportPageInFront,
  exportPageOpened,
  exportReport,
  exportSaid,
  exportsToThePage,
  logbookArrived,
  sayExport,
  type ExportReport,
} from './exportNotice';
import { logbookChanged } from './importNotice';

afterEach(() => {
  dismissExportNotice();
  setActiveLanguage('en');
});

const READY: ExportReport = { kind: 'ready', file: 'csv', part: false };
const PART: ExportReport = { kind: 'part', file: 'csv', dives: 128 };

// #216, the owner's picks on the board b216.
describe('where an export says what came of it', () => {
  it('is the Dives list when no page is there to say it, and it waits there until it is put away', () => {
    sayExport(READY);
    expect(exportReport()).toEqual({ report: READY, onList: true });
    dismissExportNotice();
    expect(exportReport()).toBeNull();
  });

  it('is the page while the page is in front, and what it said goes with it', () => {
    const close = exportPageOpened();
    const leave = exportPageInFront();
    sayExport({ kind: 'failed' });
    expect(exportReport()).toEqual({ report: { kind: 'failed' }, onList: false });
    leave();
    // Under another page it still stands, for the diver who comes back to it.
    expect(exportReport()).toEqual({ report: { kind: 'failed' }, onList: false });
    close();
    expect(exportReport()).toBeNull();
  });

  // In a wide window *New dive* stands beside the page and opens over it, so an open page is not one
  // the diver is looking at.
  it('is the list while another page covers it, and stays there once the page closes', () => {
    const close = exportPageOpened();
    const leave = exportPageInFront();
    leave();
    sayExport(READY);
    expect(exportReport()?.onList).toBe(true);
    close();
    expect(exportReport()).toEqual({ report: READY, onList: true });
  });

  // A mail's link can open the account screen, which draws the page too, over a page already open.
  it('is a page as long as one of two is in front, and stands until the last is closed', () => {
    const closeOne = exportPageOpened();
    const leaveOne = exportPageInFront();
    const closeTwo = exportPageOpened();
    const leaveTwo = exportPageInFront();
    leaveOne();
    expect(exportsToThePage()).toBe(true);
    sayExport({ kind: 'failed' });
    leaveTwo();
    expect(exportsToThePage()).toBe(false);
    closeTwo();
    expect(exportReport()).not.toBeNull();
    closeOne();
    expect(exportReport()).toBeNull();
  });

  it('takes the place of what the last export said', () => {
    sayExport(READY);
    sayExport({ kind: 'failed' });
    expect(exportReport()?.report).toEqual({ kind: 'failed' });
  });

  it('goes when this phone’s logbook is no longer the one it was about', () => {
    sayExport(READY);
    logbookChanged();
    expect(exportReport()).toBeNull();
  });
});

describe('what it says', () => {
  const said = (report: ExportReport, signedIn = true) => exportSaid(report, signedIn);

  it('names the file that is ready', () => {
    expect(said(READY)).toBe('Your CSV export is ready.');
    expect(said({ kind: 'ready', file: 'json', part: false })).toBe('Your JSON export is ready.');
  });

  it('says how much of the logbook is here, and where the rest is', () => {
    expect(said(PART)).toBe(
      'Only part of your logbook is on this phone: 128 dives. The rest couldn’t be downloaded from your account just now, so nothing was written. Try again.',
    );
    expect(said({ ...PART, dives: 1 }, false)).toBe(
      'Only part of your logbook is on this phone: 1 dive. The rest is in your account, so nothing was written. Sign in to download it.',
    );
  });

  it('keeps the two sentences an export already had', () => {
    expect(said({ kind: 'failed' })).toBe('Couldn’t prepare that export, so nothing was written. Try again.');
    expect(said({ kind: 'unavailable' })).toBe('This device can’t share a file, so there’s nowhere to send it.');
  });

  it.each([
    [1, '1 ponor'],
    [3, '3 ponory'],
    [128, '128 ponorů'],
  ])('counts %s in Czech', (dives, counted) => {
    setActiveLanguage('cs');
    expect(said({ ...PART, dives })).toBe(
      `V tomto telefonu je jen část deníku: ${counted}. Zbytek se teď nepodařilo stáhnout z vašeho účtu, takže se nic nezapsalo. Zkuste to znovu.`,
    );
    expect(said({ ...PART, dives }, false)).toBe(
      `V tomto telefonu je jen část deníku: ${counted}. Zbytek je ve vašem účtu, takže se nic nezapsalo. Stáhne se, když se přihlásíte.`,
    );
  });

  it('is said in the language of the moment, not of the export', () => {
    setActiveLanguage('cs');
    expect(said(READY)).toBe('Export do CSV je připravený.');
  });
});

// Review of PR #217: a retry of the engine's can bring the rest while the sentence still stands.
describe('once the whole logbook has come down', () => {
  it('no longer says that only part of it is here', () => {
    sayExport(PART);
    logbookArrived();
    expect(exportReport()).toBeNull();
  });

  it.each<ExportReport>([READY, { kind: 'failed' }, { kind: 'unavailable' }])('says the rest as before: %j', (report) => {
    sayExport(report);
    logbookArrived();
    expect(exportReport()?.report).toEqual(report);
  });
});
