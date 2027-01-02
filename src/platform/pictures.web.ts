/**
 * `platform/pictures.ts` in a browser, which keeps the file itself: it comes with leave to be kept for a year
 * (`website/public/_headers`), and a page opened again has it without a network.
 */
const PICTURES_AT = 'https://ponor.app/photos';

/** A browser does not say what it keeps. */
export function keptPicture(_file: string): string | null {
  return null;
}

/** Nor does it let a page take anything out of what it keeps. */
export function dropPicture(_file: string): void {}

export async function fetchPicture(file: string): Promise<string> {
  const address = `${PICTURES_AT}/${file}`;
  const image = new window.Image();
  // The app's page is isolated (wa-sqlite needs it), and takes a picture from another address only when asked so.
  image.crossOrigin = 'anonymous';
  image.src = address;
  await image.decode();
  return address;
}
