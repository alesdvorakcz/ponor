import { fileTypeOf } from './fileTypes';
import type { ShareOutcome, shareTextFile as nativeShareTextFile } from './shareFile';

/**
 * **The browser's half of handing over a file: it is downloaded** (#141; `shareFile.ts` says what
 * the phone does). Until then a browser went through `expo-sharing`, which there shares an address
 * and not a file, and only where `navigator.share` exists at all: a diver at a desk could not take
 * their logbook out, which §8 promises at any time.
 *
 * **Always a download, never the browser's own share sheet**, though some browsers have one.
 * Chromium shares only the file types on its list, and JSON is not on it: `canShare` says yes and
 * `share` then refuses, so one of the two exports would fail. A share also has to follow the press
 * within seconds, and a long logbook is read and built after it. A download has neither limit, and
 * every browser keeps it where the diver already looks for one.
 *
 * What `shareFile.ts` promises holds here too. The whole document is in the blob before the link is
 * pressed, so a file that could not be made is never offered and the error reaches the caller. What
 * the page cannot know is whether the browser then saved it: that is between the browser and the
 * diver, and it says so itself when it could not. So `'shared'` means what it means on a phone,
 * handed over whole, and `'unavailable'` is never the answer.
 */
export async function shareTextFile(name: string, text: string): Promise<ShareOutcome> {
  const address = URL.createObjectURL(new Blob([text], { type: fileTypeOf(name).mimeType }));
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), KEPT_MS);
  return 'shared';
}

/**
 * How long the file keeps its address. Safari on an iPhone has saved nothing when the address was
 * taken back in the moment of the press (WebKit bug 211234, iOS 13). macOS's WebKit no longer minds
 * (measured on 27.2), but the app runs from Safari 16 up, and waiting costs nothing. Taken back in
 * the end, because until then the browser keeps the whole file.
 */
const KEPT_MS = 60_000;

type Assert<T extends true> = T;

/** Type-level proof that the browser's hand-over is substitutable for the phone's, as
 * `WebNotifyMatchesNative` (notify.web.ts) is for a notice. */
export type WebShareFileMatchesNative = Assert<typeof shareTextFile extends typeof nativeShareTextFile ? true : false>;
