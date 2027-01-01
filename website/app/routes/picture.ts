import { redirect } from 'react-router';

import share from '../pictures/share.png?url';

/**
 * **A picture that is not there** (#181). Those that are there are files, which Cloudflare hands out without asking the
 * Worker. Left are a site added since the last deploy, one whose name Ponor's typeface cannot write, and one that is
 * gone: a message shows the website's own picture then, and not an empty place.
 */
export const loader = () => redirect(share, 302);
