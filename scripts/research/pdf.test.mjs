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
