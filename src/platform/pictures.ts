import { Directory, File, Paths } from 'expo-file-system';

/**
 * **A place's own picture, as a file this phone keeps** (#267, DESIGN.md §5) — the one place that knows where
 * the files are and where they are kept.
 *
 * It is downloaded when a page that shows it is first opened, and stays in the **cache** folder: a page seen before
 * has its picture at sea (in a window of another width the other of its two files, `hooks/useSitePicture.ts`). iOS may take a cache away when the phone is full, and then it is downloaded again; in
 * documents it would be in the diver's backup, which Apple asks for files nobody can download again.
 *
 * A file's name changes with what is in it, so a kept file is never out of date. It is downloaded under another name
 * and renamed when it is whole, so that a download cut short is never taken for the picture.
 */
const PICTURES_AT = 'https://ponor.app/photos';
const kept = (file: string) => new File(Paths.cache, 'photos', file);

/** Where this phone has the picture, or null when it has not. */
export function keptPicture(file: string): string | null {
  try {
    const held = kept(file);
    return held.exists ? held.uri : null;
  } catch {
    return null;
  }
}

const onTheWay = new Map<string, Promise<string>>();

/** The kept file turned out to be no picture, or is gone: it is downloaded when it is asked for next. */
export function dropPicture(file: string): void {
  try {
    const held = kept(file);
    if (held.exists) held.delete();
  } catch {
    // What cannot be deleted is written over by the next download.
  }
}

/**
 * The picture, downloaded and kept. Rejects when it cannot be had. Asked twice at once it is downloaded once, and not
 * at all when another page has brought it meanwhile: a whole lake's picture is one file for all its sites.
 */
export function fetchPicture(file: string): Promise<string> {
  const here = keptPicture(file);
  if (here !== null) return Promise.resolve(here);
  const asked = onTheWay.get(file);
  if (asked !== undefined) return asked;
  const download = (async () => {
    const folder = new Directory(Paths.cache, 'photos');
    folder.create({ intermediates: true, idempotent: true });
    const part = await File.downloadFileAsync(`${PICTURES_AT}/${file}`, new File(folder, `${file}.part`), { idempotent: true });
    const whole = kept(file);
    if (whole.exists) whole.delete();
    await part.move(whole);
    return kept(file).uri;
  })().finally(() => onTheWay.delete(file));
  onTheWay.set(file, download);
  return download;
}
