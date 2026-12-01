import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { pdfToText } from './pdf.mjs';
import { normalise, quoteFound } from './text.mjs';

test('a PDF brochure yields its text with the hyphenated word joined', async () => {
  const text = await pdfToText(readFileSync(new URL('./fixtures/brochure.pdf', import.meta.url)));
  assert.equal(quoteFound('Visibility in the shallows is about 5 to 7 metres', normalise(text)), 'exact');
  assert.equal(
    quoteFound('from 25 m about 10 metres', normalise(text)),
    'exact',
  );
});

test('bytes that are not a PDF are rejected', async () => {
  await assert.rejects(pdfToText(new TextEncoder().encode('not a pdf')));
});

// ---- review of PR #101: a PDF the reader gave up on is not parsed on -------------------------------

// A stand-in for pdfjs's getDocument that records whether its loading task was destroyed.
function fakeLoad(promise) {
  const calls = { load: 0, destroy: 0 };
  const load = () => {
    calls.load += 1;
    return { promise, destroy: async () => { calls.destroy += 1; } };
  };
  return { load, calls };
}

test('an abort destroys the loading task and rejects at once', async () => {
  const { load, calls } = fakeLoad(new Promise(() => {}));
  const controller = new AbortController();
  const reading = pdfToText(new Uint8Array([1]), { signal: controller.signal, load });
  controller.abort();
  await assert.rejects(reading);
  assert.equal(calls.destroy, 1);
});

test('a file pdfjs cannot open still has its loading task destroyed', async () => {
  const { load, calls } = fakeLoad(Promise.reject(new Error('Invalid PDF structure')));
  await assert.rejects(pdfToText(new Uint8Array([1]), { load }), /Invalid PDF structure/);
  assert.equal(calls.destroy, 1);
});

test('an aborted signal starts no parse; a live one changes nothing', async () => {
  const { load, calls } = fakeLoad(new Promise(() => {}));
  await assert.rejects(pdfToText(new Uint8Array([1]), { signal: AbortSignal.abort(), load }));
  assert.equal(calls.load, 0);
  const text = await pdfToText(readFileSync(new URL('./fixtures/brochure.pdf', import.meta.url)), { signal: new AbortController().signal });
  assert.equal(quoteFound('Visibility in the shallows is about 5 to 7 metres', normalise(text)), 'exact');
});
