// The browser's file by its full name: Jest resolves `./shareFile` to the phone's, as Metro does for
// a phone.
import { SHARING_COVERS_THE_SCREEN, shareTextFile } from './shareFile.web';

/**
 * **What a browser does with the export: a whole file, downloaded** (#141).
 *
 * The page's side of a download is faked, because Jest has no page: a link that records what it was
 * when it was pressed, and the two calls that lend a blob an address. The blob itself is real, so
 * what is asserted about the file is asserted about its bytes.
 */
interface Pressed {
  readonly tag: string;
  readonly href: string;
  readonly download: string;
}

const pressed: Pressed[] = [];
const createObjectURL = jest.fn<string, [Blob]>();
const revokeObjectURL = jest.fn<void, [string]>();
const kept = { document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL };

beforeEach(() => {
  jest.useFakeTimers();
  pressed.length = 0;
  createObjectURL.mockReset().mockReturnValue('blob:https://ponor.app/1');
  revokeObjectURL.mockReset();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  Object.assign(globalThis, {
    document: {
      createElement: (tag: string) => {
        const link = {
          href: '',
          download: '',
          click: () => void pressed.push({ tag, href: link.href, download: link.download }),
        };
        return link;
      },
    },
  });
});

afterEach(() => {
  jest.useRealTimers();
  Object.assign(URL, { createObjectURL: kept.create, revokeObjectURL: kept.revoke });
  Object.assign(globalThis, { document: kept.document });
});

const handedOver = (): Blob => createObjectURL.mock.calls[0]![0];

describe('shareTextFile in a browser (#141)', () => {
  it('downloads one file under the name a phone gives it', async () => {
    await expect(shareTextFile('ponor-dives-2026-09-06.csv', 'a,b\r\n')).resolves.toBe('shared');
    expect(pressed).toEqual([{ tag: 'a', href: 'blob:https://ponor.app/1', download: 'ponor-dives-2026-09-06.csv' }]);
  });

  it('puts the text in the file byte for byte, the byte-order mark and the accents included', async () => {
    const text = '\uFEFFsite\r\nDivoká Šárka\r\n';
    await shareTextFile('dives.csv', text);
    expect(Buffer.from(await handedOver().arrayBuffer())).toEqual(Buffer.from(text, 'utf8'));
  });

  it('says what each file is, so it opens in the right program', async () => {
    await shareTextFile('dives.csv', 'a\r\n');
    await shareTextFile('logbook.json', '{}\n');
    expect(createObjectURL.mock.calls.map(([blob]) => blob.type)).toEqual(['text/csv', 'application/json']);
  });

  it('downloads nothing when the file could not be made, and says so', async () => {
    createObjectURL.mockImplementation(() => {
      throw new Error('out of memory');
    });
    await expect(shareTextFile('dives.csv', 'a\r\n')).rejects.toThrow('out of memory');
    expect(pressed).toEqual([]);
  });

  // iOS 13's Safari lost a file whose address was taken back at once (WebKit bug 211234, fixed as 212279),
  // and one never taken back keeps the whole file for as long as the page is open.
  it('leaves the file its address while the browser saves it, and takes it back afterwards', async () => {
    await shareTextFile('dives.csv', 'a\r\n');
    jest.advanceTimersByTime(30_000);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    jest.runAllTimers();
    expect(revokeObjectURL.mock.calls).toEqual([['blob:https://ponor.app/1']]);
  });
});

// #216: which decides whether a file made after the diver left the page is handed over at once.
it('covers nothing in a browser, and the screen on a phone', () => {
  expect(SHARING_COVERS_THE_SCREEN).toBe(false);
  expect(jest.requireActual('./shareFile').SHARING_COVERS_THE_SCREEN).toBe(true);
});
