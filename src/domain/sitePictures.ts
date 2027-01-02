/**
 * **A place's own picture, read out of what the server sent** (#267, DESIGN.md §6).
 *
 * `DiveSite.pictures` is a list of objects the server renders from its own table (file 18), in the order to show
 * them. This is its one reader, for the app and for the website. A page shows the first picture it can read:
 * a damaged one, or one a later build writes another way, is passed over, and a place with none has no picture.
 *
 * The words (`kind`, `licence`) are stored and never checked (§10): a kind this build does not know says nothing
 * about the picture, and a licence is shown as it is written.
 */
export interface SitePicture {
  /** The name of the file, `yongala-3f2a1b.webp`: it stands at ponor.app/photos. */
  file: string;
  /** The file's own pixels. `top` of the height are the picture's blurred continuation, above the picture itself. */
  width: number;
  height: number;
  top: number;
  /** The whole file 24 pixels wide, as base64 of a WebP: what a page draws until the file is there. */
  preview: string | null;
  kind: string;
  /** When the picture was made, and only if that is known. */
  year: number | null;
  /** Null for an author nobody knows. */
  author: string | null;
  licence: string;
  licenceUrl: string | null;
  /** The page the picture was taken from, where the original is. */
  source: string | null;
}

/** A licence that asks for nothing, which the pages say in the diver's language. Every other is a name. */
export const PUBLIC_DOMAIN = 'public_domain';

/** A name and nothing else: it goes into an address and into a path on the phone. */
const FILE = /^[a-z0-9][a-z0-9-]*\.webp$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const words = (value: unknown): string | null => {
  const said = typeof value === 'string' ? value.trim() : '';
  return said === '' ? null : said;
};
const pixels = (value: unknown, least: number): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= least ? value : null;
/** A link the app may open: https alone. */
const link = (value: unknown): string | null => {
  const said = words(value);
  return said !== null && said.startsWith('https://') ? said : null;
};

function read(value: unknown): SitePicture | null {
  if (typeof value !== 'object' || value === null) return null;
  const row = value as Record<string, unknown>;
  const file = words(row.file);
  const width = pixels(row.width, 1);
  const height = pixels(row.height, 1);
  const top = pixels(row.top, 0);
  const licence = words(row.licence);
  // Without its licence a picture may not be shown, and without its size a page cannot keep room for it.
  if (file === null || !FILE.test(file) || width === null || height === null || top === null || top >= height || licence === null) return null;
  const preview = words(row.preview);
  return {
    file,
    width,
    height,
    top,
    preview: preview !== null && BASE64.test(preview) ? preview : null,
    kind: words(row.kind) ?? 'photo',
    year: pixels(row.year, 1),
    author: words(row.author),
    licence,
    licenceUrl: link(row.licence_url),
    source: link(row.source),
  };
}

/**
 * The name of the picture's second file, which has no blurred top: for a page where no bar stands on the picture, in a
 * window with the rail and on ponor.app. In the first one the picture's upper tenth is blurred and dark as well.
 */
export const plainFile = (file: string): string => file.replace(/\.webp$/, '-plain.webp');

/** What the link to the original is called: Wikimedia Commons by its name, any other source by where it is. */
export function originalAt(source: string): string {
  const host = source.replace(/^https:\/\/(?:www\.)?/, '').replace(/[/?#].*$/, '');
  return host === 'commons.wikimedia.org' ? 'Wikimedia Commons' : host;
}

/** The picture a place's pages show: the first one that can be read, or null. */
export function sitePicture(pictures: unknown): SitePicture | null {
  if (!Array.isArray(pictures)) return null;
  for (const one of pictures as readonly unknown[]) {
    const picture = read(one);
    if (picture !== null) return picture;
  }
  return null;
}
