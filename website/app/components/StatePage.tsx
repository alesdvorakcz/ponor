import type { ReactNode } from 'react';

import { Footer } from './Footer';
import { Header } from './Header';

/** A page that has no place to show, and says why (board b181, strip 2). */
export function StatePage({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <>
      <Header />
      <main className="state">
        <h1>{title}</h1>
        <p>{text}</p>
        {children}
      </main>
      <Footer />
    </>
  );
}
