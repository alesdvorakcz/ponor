// Run with `node --test 'scripts/research/*.test.mjs'` (CI runs it with the osm tests).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normalise, htmlToText, quoteFound, wordRuns, countWords } from './text.mjs';

test('a verbatim quote in Czech, Polish and German is found exactly', () => {
  const page = normalise(htmlToText('<p>Zatopený čedičový lom v&nbsp;Rotavě</p><p>Wrak „Jana Heweliusza”</p><p>Straße zum Ein­stieg</p>').text);
  assert.equal(quoteFound('Zatopený čedičový lom v Rotavě', page), 'exact');
  assert.equal(quoteFound('Wrak "Jana Heweliusza"', page), 'exact');
  assert.equal(quoteFound('Straße zum Einstieg', page), 'exact');
});

test('Greek letters survive normalisation', () => {
  assert.equal(normalise('Ναυάγιο Ζηνοβία'), 'ναυαγιο ζηνοβια');
});

test('a quote with one word changed is found loosely, a paraphrase is not', () => {
  const page = normalise('The wreck lies on a sandy slope between nine and thirty metres deep near the beach.');
  assert.equal(quoteFound('The wreck lies on a sandy slope between nine and thirty metres deep', page), 'exact');
  assert.equal(quoteFound('The wreck lies on a sandy slope between 9 and thirty metres deep near the beach', page), 'loose');
  assert.equal(quoteFound('A ship rests on sand at 9 to 30 m', page), null);
});

test('a short quote must match exactly', () => {
  assert.equal(quoteFound('sandy bottom', normalise('a sandy slope')), null);
});

test('htmlToText drops navigation and scripts and keeps the title', () => {
  const { title, text } = htmlToText('<title>Dixi</title><nav>Home</nav><script>x()</script><h1>Dixi</h1><ul><li>22 m</li></ul><footer>©</footer>');
  assert.equal(title, 'Dixi');
  assert.equal(text, 'Dixi\n22 m');
});

test('htmlToText decodes numeric and named entities', () => {
  assert.equal(htmlToText('<p>Tom &amp; Jerry &#8211; &#x41;&quot;</p>').text, 'Tom & Jerry – A"');
});

test('wordRuns and countWords', () => {
  assert.deepEqual([...wordRuns('One two, three four five', 3)], ['one two three', 'two three four', 'three four five']);
  assert.equal(countWords('Hello,  wide world!'), 3);
  assert.equal(countWords(''), 0);
});

test('quotes survive pages that write letters and punctuation as named entities', () => {
  const page = normalise(htmlToText('<p>Stra&szlig;e zum Ein&shy;stieg, &Scaron;koda &bdquo;Lina&ldquo;</p>').text);
  assert.equal(quoteFound('Straße zum Einstieg', page), 'exact');
  assert.equal(quoteFound('Škoda "Lina"', page), 'exact');
  assert.equal(htmlToText('<p>&auml; &yuml; &bogus;</p>').text, 'ä ÿ &bogus;');
});

test('htmlToText stays fast on openers that never close', () => {
  // Site-controlled input: a failed close must not restart the scan at every opener.
  const cases = {
    comment: '<!--'.repeat(40000),
    title: '<title'.repeat(40000),
    script: '<script>'.repeat(40000),
    block: '<p '.repeat(40000),
    bracket: '<'.repeat(40000),
  };
  for (const [name, html] of Object.entries(cases)) {
    const start = process.hrtime.bigint();
    htmlToText(html + 'tail');
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    assert.ok(ms < 1000, `${name}: ${ms.toFixed(0)} ms`);
  }
});

test('htmlToText removes each comment whole and keeps the text between comments', () => {
  assert.equal(htmlToText('<p>keep1</p><!-- a --><p>KEEP2</p><!-- b --><p>keep3</p>').text, 'keep1\nKEEP2\nkeep3');
  assert.equal(htmlToText('<p>one</p><!----><p>two</p>').text, 'one\ntwo');
  assert.equal(htmlToText('<p>one</p><!-- a > b --><p>two</p>').text, 'one\ntwo');
  const start = process.hrtime.bigint();
  htmlToText('<p>text</p>' + '<!--'.repeat(40000));
  assert.ok(Number(process.hrtime.bigint() - start) / 1e6 < 1000);
});
