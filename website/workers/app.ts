import { createRequestHandler, RouterContextProvider } from 'react-router';
// Asked for here and not inside the first request: a Worker's start-up is counted apart, and the
// trial's pages took half the time for it (docs/superpowers/plans/2026-12-24-public-website-1-site-page.md).
import * as build from 'virtual:react-router/server-build';

import { answerHeaders, KEPT } from '../app/answerHeaders';
import type { CatalogueEnv } from '../app/catalogue';
import { catalogueEnv } from '../app/context';

interface Env extends CatalogueEnv {
  /** Set on a preview alone. */
  PREVIEW?: string;
}

const answer = createRequestHandler(build, import.meta.env.MODE);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const context = new RouterContextProvider();
    context.set(catalogueEnv, env);
    const answered = await answer(request, context);
    const response = new Response(answered.body, answered);
    const headers = answerHeaders({ preview: env.PREVIEW !== undefined, status: response.status });
    for (const [name, value] of Object.entries(headers)) {
      // A page that is to be kept for less has said so itself, unless it went wrong.
      if (name === KEPT && response.status < 500 && response.headers.has(KEPT)) continue;
      response.headers.set(name, value);
    }
    return response;
  },
};
