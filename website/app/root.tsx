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

import type { ReactNode } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from 'react-router';

import favicon from '../../assets/images/favicon.png';
import { NewPageFocus } from './components/NewPageFocus';
import { UnavailablePage } from './components/UnavailablePage';
import { text } from './text';

/** The browser app's own (app.config.ts). Named here, or every visitor's browser asks for `/favicon.ico`. */
export const links = () => [{ rel: 'icon', type: 'image/png', href: favicon }];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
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

export default function Root() {
  return (
    <>
      <Outlet />
      <NewPageFocus />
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
