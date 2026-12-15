import { setActiveLanguage } from '../i18n';
import {
  dismissImportNotice,
  importNotice,
  importSaid,
  leaveImportNotice,
  logbookChanged,
  logbookChanges,
  type ImportReport,
} from './importNotice';

afterEach(() => {
  dismissImportNotice();
  setActiveLanguage('en');
});

const DONE: ImportReport = {
  kind: 'done',
  outcome: { imported: 3, alreadyThere: 1, failed: [{ name: 'junk.json', reason: 'unreadable' }] },
};

// #163, the owner's call of 15 Dec: an import that answers after *Account & data* was left says what it
// did on the Dives list.
describe('what an import said, when its page had gone', () => {
  it('is kept until it is put away', () => {
    leaveImportNotice(DONE);
    expect(importNotice()).toEqual(DONE);
    dismissImportNotice();
    expect(importNotice()).toBeNull();
  });

  it('is replaced by a later import’s', () => {
    leaveImportNotice(DONE);
    leaveImportNotice({ kind: 'unexpected' });
    expect(importNotice()).toEqual({ kind: 'unexpected' });
  });

  // The page's own sentences, in the page's own order: the counts, then each reason a file failed.
  it('says what the page says', () => {
    expect(importSaid(DONE)).toBe("3 imported, 1 already in your logbook. Couldn't read: junk.json.");
    expect(
      importSaid({
        kind: 'done',
        outcome: {
          imported: 0,
          alreadyThere: 0,
          failed: [
            { name: 'no-space.json', reason: 'unwritable' },
            { name: 'a.gpx', reason: 'unrecognised' },
            { name: 'b.gpx', reason: 'unrecognised' },
          ],
        },
      }),
    ).toBe(
      "0 imported, 0 already in your logbook. Couldn't recognise: a.gpx, b.gpx. Check you picked the right files. Couldn't save: no-space.json. Try again.",
    );
    expect(importSaid({ kind: 'unexpected' })).toBe('Couldn’t complete the import, so nothing was written. Try again.');
    expect(importSaid({ kind: 'unavailable' })).toBe('No file picker is available on this device.');
  });

  it('is said in the language of the moment, not of the import', () => {
    leaveImportNotice(DONE);
    setActiveLanguage('cs');
    expect(importSaid(importNotice()!)).toBe('Naimportováno 3, 1 už ve vašem deníku. Nepodařilo se přečíst: junk.json.');
  });
});

// Review of PR #201: an import started under one account, its page left, and the logbook it wrote into
// erased or handed to another account before it answered, must not greet whoever is there now.
describe('an import that answers after this phone’s logbook has changed', () => {
  it('leaves nothing', () => {
    const since = logbookChanges();
    logbookChanged();
    leaveImportNotice(DONE, since);
    expect(importNotice()).toBeNull();
  });

  it('leaves its notice when nothing changed while it ran', () => {
    leaveImportNotice(DONE, logbookChanges());
    expect(importNotice()).toEqual(DONE);
  });

  it('puts away a notice that was already standing', () => {
    leaveImportNotice(DONE);
    logbookChanged();
    expect(importNotice()).toBeNull();
  });
});
