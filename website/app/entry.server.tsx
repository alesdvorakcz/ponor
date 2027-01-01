import { renderToReadableStream } from 'react-dom/server';
import { type EntryContext, type RouterContextProvider, ServerRouter } from 'react-router';

import { policyFor } from './contentPolicy';
import { catalogueEnv } from './context';
import { ScriptMark } from './scriptMark';

/** A page is written whole before it is sent: the fingerprints of its scripts go in a header. */
export default async function handleRequest(
  request: Request,
  status: number,
  headers: Headers,
  context: EntryContext,
  settings: RouterContextProvider,
): Promise<Response> {
  const mark = crypto.randomUUID();
  let answered = status;
  const page = (
    <ScriptMark value={mark}>
      <ServerRouter context={context} url={request.url} nonce={mark} />
    </ScriptMark>
  );
  const body = await renderToReadableStream(page, {
    nonce: mark,
    onError(error) {
      answered = 500;
      console.error(error);
    },
  });
  await body.allReady;
  const { html, policy } = await policyFor(await new Response(body).text(), mark, settings.get(catalogueEnv).SUPABASE_URL);

  headers.set('Content-Type', 'text/html; charset=utf-8');
  // Vite's dev server puts the style sheets into the page itself. A built page has none, and `false` here.
  headers.set('Content-Security-Policy', import.meta.env.DEV ? policy.replace("style-src 'self'", "$& 'unsafe-inline'") : policy);
  return new Response(html, { status: answered, headers });
}
