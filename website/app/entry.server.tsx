import { renderToReadableStream } from 'react-dom/server';
import { type EntryContext, ServerRouter } from 'react-router';

import { policyFor } from './contentPolicy';

/** A page is written whole before it is sent: the fingerprints of its scripts go in a header. */
export default async function handleRequest(
  request: Request,
  status: number,
  headers: Headers,
  context: EntryContext,
): Promise<Response> {
  const mark = crypto.randomUUID();
  let answered = status;
  const body = await renderToReadableStream(<ServerRouter context={context} url={request.url} nonce={mark} />, {
    nonce: mark,
    onError(error) {
      answered = 500;
      console.error(error);
    },
  });
  await body.allReady;
  const { html, policy } = await policyFor(await new Response(body).text(), mark);

  headers.set('Content-Type', 'text/html; charset=utf-8');
  // Vite's dev server puts the style sheets into the page itself. A built page has none, and `false` here.
  headers.set('Content-Security-Policy', import.meta.env.DEV ? policy.replace("style-src 'self'", "$& 'unsafe-inline'") : policy);
  return new Response(html, { status: answered, headers });
}
