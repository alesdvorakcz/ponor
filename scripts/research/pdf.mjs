// PDF text for the page reader. pdfjs runs without a worker and without eval, because the file is
// untrusted input.
import { createRequire } from 'node:module';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const MAX_PDF_PAGES = 200;

// Without this pdfjs warns on every standard font; the path needs its trailing slash.
const STANDARD_FONTS = path.join(
  path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')),
  'standard_fonts',
) + path.sep;

// `signal` is the reader's deadline. pdfjs parses on after the reader has stopped waiting (up to
// MAX_PDF_PAGES pages), and the reader's process would outlive its own "timeout" answer, so an abort
// rejects whatever this waits on at once and the loading task is destroyed, also when pdfjs refuses
// the file. `load` stands in for getDocument in tests.
export async function pdfToText(bytes, { signal, load = getDocument } = {}) {
  signal?.throwIfAborted();
  // pdfjs refuses a Buffer; a copy also stops it from detaching the caller's memory.
  const task = load({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    standardFontDataUrl: STANDARD_FONTS,
    verbosity: 0,
  });
  let stop = () => {};
  const stopped = new Promise((_, reject) => {
    stop = () => reject(signal.reason);
  });
  stopped.catch(() => {});
  signal?.addEventListener('abort', stop, { once: true });
  const until = (p) => (signal ? Promise.race([p, stopped]) : p);
  try {
    const doc = await until(task.promise);
    const lines = [];
    const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
    for (let n = 1; n <= pages; n++) {
      const page = await until(doc.getPage(n));
      const content = await until(page.getTextContent());
      let line = '';
      for (const item of content.items) {
        if (typeof item.str !== 'string') continue;
        line += item.str;
        if (item.hasEOL) {
          lines.push(line);
          line = '';
        }
      }
      if (line) lines.push(line);
      page.cleanup();
    }
    return joinHyphenated(lines);
  } finally {
    signal?.removeEventListener('abort', stop);
    await task.destroy();
  }
}

// A word broken across lines ("shal-" / "lows") must read as one word, or a quote of the page
// text would never match. Only a letter-then-hyphen followed by a lowercase start is joined, so
// "5 -" and "Anglo-" / "Saxon" keep their hyphen.
function joinHyphenated(lines) {
  const out = [];
  for (const raw of lines) {
    const line = raw.replace(/[\s ]+/g, ' ').trim();
    if (!line) continue;
    const prev = out[out.length - 1];
    if (prev !== undefined && /\p{L}-$/u.test(prev) && /^\p{Ll}/u.test(line)) {
      out[out.length - 1] = prev.slice(0, -1) + line;
    } else {
      out.push(line);
    }
  }
  return out.join('\n');
}
