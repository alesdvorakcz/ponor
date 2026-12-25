import { createRequestHandler } from 'react-router';
// Asked for here and not inside the first request: a Worker's start-up is counted apart, and the
// trial's pages took half the time for it (docs/superpowers/plans/2026-12-24-public-website-1-site-page.md).
import * as build from 'virtual:react-router/server-build';

const answer = createRequestHandler(build, import.meta.env.MODE);

export default {
  fetch: (request: Request): Promise<Response> => answer(request),
};
