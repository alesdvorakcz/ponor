import type { ReactNode } from 'react';

import type { RegionsView } from '../listPage';
import { ClosingBand } from './ClosingBand';
import { Crumbs } from './Crumbs';
import { Footer } from './Footer';
import { Header } from './Header';

/** The page of all the regions and the page of all the countries (board b181, strips 5b and 5c). */
export function Listing({ view, children }: { view: Pick<RegionsView, 'crumbs' | 'heading' | 'about'>; children: ReactNode }) {
  return (
    <>
      <Header />
      <main className="listing">
        <Crumbs crumbs={view.crumbs} />
        <h1>{view.heading}</h1>
        <p className="listing-about">{view.about}</p>
        {children}
      </main>
      <ClosingBand />
      <Footer />
    </>
  );
}
