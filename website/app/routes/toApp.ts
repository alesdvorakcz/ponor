import { redirect } from 'react-router';

import { KEPT } from '../answerHeaders';
import type { Route } from './+types/toApp';

/**
 * **An address from when the app had the root** (#229, #181), which leads to the same one under `/app`:
 * the picture and the fonts of older mails, the link of the older morning mails, and the icon a robot asks
 * for by its old name.
 *
 * And `/app?…` without the slash, which Cloudflare gives to the website: the exception for the app cannot
 * hold an address with anything after a `?` (`scripts/keepApp.mjs`). A sign-in link has its code there, so
 * all of it goes along, and nobody keeps the answer.
 */
export function loader({ url }: Route.LoaderArgs) {
  const under = url.pathname === '/app' ? '/' : url.pathname;
  // A font is read from another origin only when each step on the way to it says that it may be.
  const headers = new Headers({ [KEPT]: 'no-store' });
  if (url.pathname.startsWith('/mail/')) headers.set('Access-Control-Allow-Origin', '*');
  return redirect(`/app${under}${url.search}`, { status: 302, headers });
}
