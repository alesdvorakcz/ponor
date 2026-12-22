/**
 * **What each file this app hands out is**, in the two vocabularies a platform asks in: a Uniform
 * Type Identifier on iOS, and a MIME type on Android and in a browser.
 *
 * Keyed by extension and stated here rather than left to the platform to guess, because the guess
 * is what decides whether Mail offers to attach the file and whether Files gives it the right
 * icon — and an unrecognised `.csv` arriving as `public.data` is a file a diver cannot open from
 * the sheet they just used to send it.
 *
 * A file of its own because `shareFile.ts` and its browser's twin both read it, and a twin cannot
 * import from the file it stands in for (`webTwins.test.ts`).
 */
export interface FileType {
  readonly uti: string;
  readonly mimeType: string;
}

const FILE_TYPES: Record<string, FileType> = {
  '.csv': { uti: 'public.comma-separated-values-text', mimeType: 'text/csv' },
  '.json': { uti: 'public.json', mimeType: 'application/json' },
};

/** The fallback for an extension nothing above names: plain text, which every platform can at
 * least carry. Not an error — refusing to hand over a file over its own suffix would be this
 * module deciding something it has no stake in. */
const PLAIN_TEXT: FileType = { uti: 'public.plain-text', mimeType: 'text/plain' };

export function fileTypeOf(name: string): FileType {
  const dot = name.lastIndexOf('.');
  return (dot < 0 ? undefined : FILE_TYPES[name.slice(dot).toLowerCase()]) ?? PLAIN_TEXT;
}
