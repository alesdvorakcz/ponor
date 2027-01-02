import { dropPicture, fetchPicture, keptPicture } from './pictures';

/** A folder of files by their paths, which is all the module asks of `expo-file-system`. */
const mockFiles = new Map<string, string>();
const mockDownload = jest.fn();
jest.mock('expo-file-system', () => {
  class File {
    path: string;
    constructor(...parts: (string | { path: string })[]) {
      this.path = parts.map((part) => (typeof part === 'string' ? part : part.path)).join('/');
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    get uri() {
      return `file://${this.path}`;
    }
    delete() {
      mockFiles.delete(this.path);
    }
    async move(to: File) {
      mockFiles.set(to.path, mockFiles.get(this.path) ?? '');
      mockFiles.delete(this.path);
    }
    static downloadFileAsync = (url: string, to: File, options: unknown) => mockDownload(url, to, options);
  }
  class Directory extends File {
    create() {}
  }
  return { File, Directory, Paths: { cache: '/cache' } };
});

beforeEach(() => {
  mockFiles.clear();
  mockDownload.mockReset();
});

it('has nothing until the picture was downloaded, and then the file by its own name', async () => {
  expect(keptPicture('teti.webp')).toBeNull();
  mockDownload.mockImplementation(async (_url, to) => {
    mockFiles.set(to.path, 'picture');
    // Half of it may be all there is: it must not pass for the picture.
    expect(keptPicture('teti.webp')).toBeNull();
    return to;
  });
  await expect(fetchPicture('teti.webp')).resolves.toBe('file:///cache/photos/teti.webp');
  expect(mockDownload).toHaveBeenCalledWith('https://ponor.app/photos/teti.webp', expect.objectContaining({ path: '/cache/photos/teti.webp.part' }), { idempotent: true });
  expect(keptPicture('teti.webp')).toBe('file:///cache/photos/teti.webp');
  expect([...mockFiles.keys()]).toEqual(['/cache/photos/teti.webp']);
});

it('is not downloaded when another page has brought it, and is when it was dropped', async () => {
  mockFiles.set('/cache/photos/teti.webp', 'picture');
  await expect(fetchPicture('teti.webp')).resolves.toBe('file:///cache/photos/teti.webp');
  expect(mockDownload).not.toHaveBeenCalled();
  dropPicture('teti.webp');
  expect(keptPicture('teti.webp')).toBeNull();
  mockDownload.mockImplementation(async (_url, to) => to);
  await fetchPicture('teti.webp');
  expect(mockDownload).toHaveBeenCalledTimes(1);
});

it('is downloaded once when two pages ask for it, and again after a failure', async () => {
  mockDownload.mockRejectedValueOnce(new Error('offline'));
  const both = [fetchPicture('teti.webp'), fetchPicture('teti.webp')];
  await expect(both[0]).rejects.toThrow('offline');
  await expect(both[1]).rejects.toThrow('offline');
  expect(mockDownload).toHaveBeenCalledTimes(1);
  mockDownload.mockImplementation(async (_url, to) => to);
  await fetchPicture('teti.webp');
  expect(mockDownload).toHaveBeenCalledTimes(2);
});
