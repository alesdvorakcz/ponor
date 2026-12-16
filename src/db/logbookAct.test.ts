import { beginLogbookAct, forgetLogbookAct, logbookAct } from './logbookAct';

afterEach(() => {
  forgetLogbookAct();
});

// Review 2 of PR #201: one act on the logbook at a time, for the app rather than one page's mount.
describe('the act running on this phone’s logbook', () => {
  // Synchronous, so two presses in one frame — on one page or on two — cannot both start.
  it('refuses a second start at once, whatever it is', () => {
    const end = beginLogbookAct('import');
    expect(end).not.toBeNull();
    expect(beginLogbookAct('import')).toBeNull();
    expect(beginLogbookAct('exportCsv')).toBeNull();
    expect(logbookAct()).toBe('import');
    end!();
    expect(logbookAct()).toBeNull();
  });

  // Each act ends its own: one that ends late cannot end the one after it.
  it('is ended only by its own end', () => {
    const first = beginLogbookAct('startOver')!;
    first();
    const second = beginLogbookAct('signOut')!;
    first();
    expect(logbookAct()).toBe('signOut');
    second();
    expect(logbookAct()).toBeNull();
  });
});
