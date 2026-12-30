import type { ReactNode } from 'react';
import { Link } from 'react-router';

import type { TextPageInfo } from '../textPages';
import { Footer } from './Footer';
import { Header } from './Header';

/** A page of words (#15), in the look of a site's text. */
export function TextPage({ page: { title, lang, other }, children }: { page: TextPageInfo; children: ReactNode }) {
  return (
    <>
      <Header />
      <main className="words" lang={lang}>
        <h1>{title}</h1>
        {other !== undefined && (
          <Link to={other.path} lang={other.lang} hrefLang={other.lang}>
            {other.name}
          </Link>
        )}
        {children}
      </main>
      <Footer />
    </>
  );
}
