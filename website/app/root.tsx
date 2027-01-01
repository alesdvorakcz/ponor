import '@fontsource/archivo/latin-400.css';
import '@fontsource/archivo/latin-ext-400.css';
import '@fontsource/archivo/latin-500.css';
import '@fontsource/archivo/latin-ext-500.css';
import '@fontsource/archivo/latin-600.css';
import '@fontsource/archivo/latin-ext-600.css';
import '@fontsource/archivo/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-ext-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './theme.css';
import './styles.css';

import { type ReactNode, use } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteLoaderData } from 'react-router';

import favicon from '../../assets/images/favicon.png';
import { NewPageFocus } from './components/NewPageFocus';
import { UnavailablePage } from './components/UnavailablePage';
import { catalogueEnv } from './context';
import { DiverWatch } from './diver/DiverWatch';
import { loadsAnew } from './loadAnew';
import homeScreen from './pictures/home-screen.png?url';
import { ScriptMark } from './scriptMark';
import { sessionCheck, sessionKey } from './session';
import { text } from './text';
import type { Route } from './+types/root';

/** The browser app's own (app.config.ts). Named here, or every visitor's browser asks for `/favicon.ico`. */
export const links = () => [
  { rel: 'icon', type: 'image/png', href: favicon },
  // The app's own icon, for an iPhone's home screen and its favourites. It takes no other.
  { rel: 'apple-touch-icon', href: homeScreen },
];

/**
 * Where a signed-in diver's dives are, and the public key, for their browser to ask for them (`diver/`). The
 * same for everybody, so a page can be kept, and no secret: the app has both in its own files.
 */
export function loader({ context }: Route.LoaderArgs) {
  const { SUPABASE_URL: url, SUPABASE_ANON_KEY: key } = context.get(catalogueEnv);
  return { dives: { url, key } };
}

/** It is the same on every page. Asked for again at every click, a page of words could not open without the server. */
export const shouldRevalidate = () => false;

export function Layout({ children }: { children: ReactNode }) {
  const mark = use(ScriptMark);
  const dives = useRouteLoaderData<typeof loader>('root')?.dives;
  return (
    // The script in the head has put its class here before React comes.
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script nonce={mark}>{loadsAnew}</script>
        {dives !== undefined && <script nonce={mark}>{sessionCheck(sessionKey(dives.url))}</script>}
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <Outlet />
      <NewPageFocus />
      <DiverWatch where={loaderData.dives} />
    </>
  );
}

/** Something of ours broke. The server's log has what; a visitor is told that it is not them. */
export function ErrorBoundary() {
  return (
    <>
      <title>{text.unavailable.title}</title>
      <UnavailablePage />
    </>
  );
}
