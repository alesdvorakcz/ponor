// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason SettingsScreen.test.tsx records: this page asks the device for its
// insets, and has no SafeAreaProvider when rendered bare here.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';

import { useCertifications } from '../db/useCertifications';
import { todayCalendarDate } from '../domain/datetime';
import { type Certification } from '../domain/types';
import { setActiveLanguage } from '../i18n';
import { makeStyles } from '../theme/styles';
import CertificationsScreen from './CertificationsScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// A database read, and this page must render against any wallet and against a read that failed.
jest.mock('../db/useCertifications', () => ({ useCertifications: jest.fn() }));
// **What day it is, faked so a wallet row can be judged against a known one** (M3b). §4.1 gives
// that question to `domain/datetime.ts`, and this page asks it once per render and hands the
// answer down — so faking the OWNER is what proves the page asks it, where a fixed date in a
// fixture would only prove `formatCertificationSummary` can be handed one. `requireActual`
// keeps every other date rule real.
jest.mock('../domain/datetime', () => ({
  ...jest.requireActual('../domain/datetime'),
  todayCalendarDate: jest.fn(() => '2026-09-04'),
}));
// A certification row pushes `/certification/<id>`; nothing else here navigates.
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
}));

const mockUseCertifications = useCertifications as jest.Mock;
const mockPush = router.push as jest.Mock;

afterEach(() => {
  cleanup();
  mockUseCertifications.mockReset();
  mockPush.mockReset();
});

let cardSeq = 0;
/** A `Certification` with only the fields a case cares about — ids come
 * from a counter for the reason `diveFixture`'s own do: two cards built with identical arguments must still be
 * distinct, since this list keys its rows by id and the editor is opened by one. */
const certification = (over: Partial<Certification> = {}): Certification => ({
  id: `cert-${String(cardSeq++).padStart(4, '0')}`,
  agency: 'PADI',
  course: 'Rescue Diver',
  cardNumber: null,
  issuedOn: null,
  expiresOn: null,
  neverExpires: false,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  // Never written by the repository, so never flagged (§7.1) — `diveFixture`'s reasoning.
  dirty: false,
  deletedAt: null,
  ...over,
});

/** The certifications stub spreads into a fresh array per call for the reason `stubDives`
 * (DiveFormScreen.test.tsx) records at length: the real hook builds its list with
 * `rows.map(...).sort(...)`, so a stub handing back one referentially-stable array forever
 * would model a contract it does not have. */
function stubCertifications({
  certifications = [],
  error,
  resolved = true,
}: { certifications?: Certification[]; error?: Error; resolved?: boolean } = {}) {
  mockUseCertifications.mockImplementation(() => ({ certifications: [...certifications], error, resolved }));
}

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function buttonLabels(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).map((n) =>
    String(n.props?.accessibilityLabel ?? ''),
  );
}

function findCertificationRow(t: RenderResult, name: string) {
  const [node] = t.root
    ? t.root.queryAll((n) => n.props?.accessibilityLabel === `Edit certification ${name}`)
    : [];
  if (!node) throw new Error(`CertificationsScreen rendered no row for the certification "${name}"`);
  return node;
}

function findAddCertificationRow(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Add a certification')
    : [];
  if (!node) throw new Error('CertificationsScreen did not render the add-a-certification row');
  return node;
}

type Queryable = { queryAll: (p: (n: any) => boolean) => any[] };
const marksIn = (node: Queryable, testID: string) => node.queryAll((n) => n.props?.testID === testID);
function flat(style: unknown): Record<string, any> {
  return Object.assign({}, ...[style].flat(5).filter(Boolean));
}

/** Every certification row's name, in the order the page drew them — read off the announced
 * labels, which is also what proves each row says what pressing it DOES rather than merely
 * repeating the name it shows. Whole-label matching, never a substring:
 * a loose match is what once let a save control hide behind another control. */
function certificationRowNames(t: RenderResult): string[] {
  return buttonLabels(t)
    .filter((label) => label.startsWith('Edit certification '))
    .map((label) => label.slice('Edit certification '.length));
}

// §3's certification wallet (M3b), on a page of its own since #163.
describe('Certifications', () => {
  // The page's title already says it; the section heading Settings used to draw above the rows
  // would repeat the word.
  it('is titled Certifications and draws no heading of the same word', async () => {
    stubCertifications({ certifications: [certification()] });
    const t = await render(<CertificationsScreen />);
    expect(textIn(t).filter((line) => line === 'Certifications')).toHaveLength(1);
  });

  // The order is the hook's (`compareCertifications`, domain/certifications.ts), never this
  // page's — the same rule every list here keeps. A page that sorted would be a second
  // comparator, free to disagree with the one the editor and the repository both read through.
  it('lists every card in the order the hook hands them, never its own', async () => {
    stubCertifications({
      certifications: [
        certification({ agency: 'SSI', course: 'Rescue Diver' }),
        certification({ agency: 'PADI', course: 'Open Water' }),
        certification({ agency: 'CMAS', course: 'Two Star' }),
      ],
    });
    const t = await render(<CertificationsScreen />);

    expect(certificationRowNames(t)).toEqual(['SSI Rescue Diver', 'PADI Open Water', 'CMAS Two Star']);
  });

  // The row's name is `certificationLabel`'s (format/display.ts, §4.1), so a card holding only
  // half of it still has a heading and a card holding neither is not a blank line.
  it('names a card by whichever of its agency and course it has', async () => {
    stubCertifications({
      certifications: [
        certification({ agency: 'SSI', course: null }),
        certification({ agency: null, course: 'Open Water' }),
        certification({ agency: null, course: null }),
      ],
    });
    const t = await render(<CertificationsScreen />);

    expect(certificationRowNames(t)).toEqual(['SSI', 'Open Water', 'Certification']);
  });

  // The second line, from `formatCertificationSummary` — the card number and what its dates say.
  it('shows a card’s number and dates under its name', async () => {
    stubCertifications({ certifications: [certification({ cardNumber: '1234567', issuedOn: '2018-07-14' })] });
    const t = await render(<CertificationsScreen />);

    expect(textIn(t).join(' ')).toContain('#1234567 · issued 14 Jul 2018');
  });

  /**
   * **An expired card says so, and nothing else happens.** The fact is the whole of it: no
   * colour (§0.1 spends hue on depth alone), no icon, no banner. §3 gives *currency* and its
   * refresher sentence to the Stats screen, which is where a sentence telling a diver to go and
   * do something belongs.
   *
   * **The day comes from the mocked owner, and the two cards sit one day either side of it.**
   * That is what makes this an assertion about the PAGE rather than about
   * `formatCertificationSummary`: a page that read the clock itself — `new
   * Date().toISOString().slice(0, 10)`, the UTC day — would judge these rows against a different
   * day from the one the diver is having, which is the defect
   * `certifications.utc-plus-14.test.ts` demonstrates in full.
   */
  it('says a card has expired, and says a live one expires, judged against the device’s day', async () => {
    (todayCalendarDate as jest.Mock).mockReturnValue('2026-09-04');
    stubCertifications({
      certifications: [
        certification({ course: 'Oxygen Provider', expiresOn: '2026-09-03' }),
        certification({ course: 'First Aid', expiresOn: '2026-09-04' }),
      ],
    });
    const t = await render(<CertificationsScreen />);
    const said = textIn(t).join(' ');

    expect(said).toContain('expired 3 Sep 2026');
    // The same day the device reports is still current: a certification is valid through its
    // printed date (`certificationExpiry`, domain/certifications.ts).
    expect(said).toContain('expires 4 Sep 2026');
  });

  /** #144: a card that does not expire says so on its row, and a card with no date says nothing. */
  it('says doesn’t expire on the row of a card that does not expire, and nothing for one with no date', async () => {
    (todayCalendarDate as jest.Mock).mockReturnValue('2026-09-04');
    stubCertifications({
      certifications: [
        certification({ course: 'Advanced Open Water', issuedOn: '2021-06-12', neverExpires: true }),
        certification({ course: 'Rescue Diver', issuedOn: '2023-09-02' }),
      ],
    });
    const t = await render(<CertificationsScreen />);
    const said = textIn(t);

    expect(said).toContain('issued 12 Jun 2021 · doesn’t expire');
    expect(said).toContain('issued 2 Sep 2023');
  });

  /** And moving the device's day moves the verdict, which is the half that proves the page is
   * reading it at all rather than having been handed a lucky fixture. */
  it('follows the device’s day when it moves', async () => {
    (todayCalendarDate as jest.Mock).mockReturnValue('2026-09-05');
    stubCertifications({ certifications: [certification({ expiresOn: '2026-09-04' })] });
    const t = await render(<CertificationsScreen />);

    expect(textIn(t).join(' ')).toContain('expired 4 Sep 2026');
  });

  // A card holding nothing beyond its name draws no second line at all, because an empty second
  // line under a name reads as a value that failed to load.
  it('draws no second line for a card with nothing to put in it', async () => {
    stubCertifications({ certifications: [certification({ agency: 'PADI', course: 'Rescue Diver' })] });
    const t = await render(<CertificationsScreen />);

    expect(textIn(t)).toContain('PADI Rescue Diver');
    expect(textIn(t).join(' ')).not.toContain('issued');
    expect(textIn(t).join(' ')).not.toContain('#');
  });

  it('opens the editor for the card whose row was tapped', async () => {
    const wanted = certification({ agency: 'SSI', course: 'Rescue Diver' });
    stubCertifications({ certifications: [certification({ agency: 'PADI', course: 'Open Water' }), wanted] });
    const t = await render(<CertificationsScreen />);

    fireEvent.press(findCertificationRow(t, 'SSI Rescue Diver'));

    expect(mockPush).toHaveBeenCalledWith(`/certification/${wanted.id}`);
  });

  /**
   * **The wallet has a way in.** A certification is copied off a plastic card with no dive
   * attached to it, so without this row the page would have no way to fill itself.
   */
  it('offers a way to add a card, whether or not the wallet holds any', async () => {
    for (const cards of [[], [certification()]]) {
      stubCertifications({ certifications: cards });
      const t = await render(<CertificationsScreen />);
      expect(`${String(cards.length)}: ${String(buttonLabels(t).includes('Add a certification'))}`).toBe(
        `${String(cards.length)}: true`,
      );
    }
  });

  it('opens the editor in create mode from that row', async () => {
    stubCertifications();
    const t = await render(<CertificationsScreen />);

    fireEvent.press(findAddCertificationRow(t));

    expect(mockPush).toHaveBeenCalledWith('/certification/new');
  });

  /**
   * **A failed read is said, and it is not the same sentence as an empty wallet** —
   * `useCertifications`' `error` field exists for that distinction, and the sentence is the
   * editor's own (`certificationsUnreadable`) rather than a second literal here.
   */
  it('says the read failed rather than leaving an empty page', async () => {
    stubCertifications({ certifications: [], error: new Error('no database') });
    const t = await render(<CertificationsScreen />);

    expect(textIn(t).join(' ')).toContain("Couldn't load your certifications");
  });

  /**
   * **And nothing is said before there is an answer to say it about** (M1f) — the reason
   * `resolved` exists at all. A page with no answer must not state one.
   *
   * The other half of the guard is the empty case: an unread wallet and an empty one must both
   * be silent, because the *Add* row already says what to do.
   */
  it('says nothing about the wallet before the read has answered, nor when it is simply empty', async () => {
    stubCertifications({ certifications: [], resolved: false, error: new Error('x') });
    const unread = await render(<CertificationsScreen />);
    expect(textIn(unread).join(' ')).not.toContain("Couldn't load your certifications");
    // The page still names itself, so nothing above the line moves when the line arrives.
    expect(textIn(unread).join(' ')).toContain('Certifications');

    stubCertifications({ certifications: [], resolved: true });
    const empty = await render(<CertificationsScreen />);
    expect(textIn(empty).join(' ')).not.toContain("Couldn't load your certifications");
    expect(textIn(empty).join(' ')).toContain('Certifications');
  });

  // The card's dates and the page's words follow the language (moved with the wallet's Czech
  // check on Settings, #163): a date is written the Czech way.
  it('speaks Czech when the app does', async () => {
    setActiveLanguage('cs');
    try {
      stubCertifications({ certifications: [certification({ cardNumber: '1234567', expiresOn: '2027-07-14' })] });
      const t = await render(<CertificationsScreen />);
      const text = textIn(t).join(' ');
      expect(text).toContain('Certifikace');
      expect(text).toContain('platí do 14. 7. 2027');
      expect(text).not.toContain('Certifications');
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });

  // Ported from Settings' #5 tests, which covered the card row while it lived there.
  it('ends each card in › and centres it on the row, as its last child', async () => {
    stubCertifications({ certifications: [certification()] });
    const t = await render(<CertificationsScreen />);
    const styles = makeStyles('light');
    const row = findCertificationRow(t, 'PADI Rescue Diver');
    expect(marksIn(row, 'row-mark-page')).toHaveLength(1);
    expect(marksIn(row, 'row-mark-out')).toHaveLength(0);
    const [mark] = marksIn(row, 'row-mark-page');
    const line = mark.parent;
    expect(flat(line.props.style).alignItems).toBe('center');
    expect(flat(line.props.style).flexDirection).toBe('row');
    expect(line.children[line.children.length - 1]).toBe(mark);
    // Not the detail row's box, which assumes that row's 12 pt padding.
    expect([mark.props.style].flat(5)).not.toContain(styles.detailRowMark);
  });

  it('draws the add control as a pill, with the plus in its words and not in its announcement', async () => {
    stubCertifications({ certifications: [certification()] });
    const t = await render(<CertificationsScreen />);
    const styles = makeStyles('light');
    const button = findAddCertificationRow(t);
    const shape = button.queryAll((n: any) => [n.props?.style].flat(5).includes(styles.outlinePillShape));
    expect(shape).toHaveLength(1);
    expect(flat(shape[0]!.props.style).borderWidth).toBe(1);
    expect(flat(button.props.style).minHeight).toBe(48);
    expect(marksIn(button, 'row-mark-page').length + marksIn(button, 'row-mark-out').length).toBe(0);
    expect(t.getByRole('button', { name: 'Add a certification' })).toBeTruthy();
    expect(textIn(t)).toContain('+ Add a certification');
  });
});
