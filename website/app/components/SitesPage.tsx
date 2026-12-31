import { Link } from 'react-router';

import type { SitesView } from '../listPage';
import { text } from '../text';
import { ClosingBand } from './ClosingBand';
import { Crumbs } from './Crumbs';
import { Footer } from './Footer';
import { Header } from './Header';
import { ListSwitch } from './ListSwitch';
import { PlaceList } from './PlaceList';
import { PlacesMap } from './PlacesMap';

/** A region's sites, or a country's (board b181, strip 5a). */
export function SitesPage({ view }: { view: SitesView }) {
  return (
    <>
      <Header />
      <main className={view.map === null ? 'sites' : 'sites sites-with-map'}>
        <div className="sites-head">
          <Crumbs crumbs={view.crumbs} />
          <h1>{view.heading}</h1>
          <ListSwitch lists={view.switch} />
          <p className="sites-figures">{view.figures}</p>
          {view.countries.length > 0 && (
            <ul className="sites-countries">
              {view.countries.map(({ name, path, count }) => (
                <li key={name}>
                  {path === null ? name : <Link to={path}>{name}</Link>} <span className="figure">{count}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {view.map !== null && <PlacesMap key={view.mapKey} data={view.map} title={text.mapOfSites(view.heading)} needsScript={text.mapNeedsScript} />}
        <div className="sites-list">
          {view.kinds.length > 0 && (
            <nav aria-label={text.lists.kinds}>
              <ul className="kinds">
                {view.kinds.map(({ word, count, path, chosen }) => (
                  <li key={word}>
                    <Link to={path} aria-current={chosen ? 'true' : undefined} preventScrollReset>
                      {word} <span className="figure">{count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {view.groups.map(({ title, note, places }) => (
            <section key={title ?? ''} className="sites-group">
              {title !== null && <h2>{title}</h2>}
              {note !== null && <p>{note}</p>}
              <PlaceList places={places} />
            </section>
          ))}
          {(view.before !== null || view.next !== null) && (
            <nav className="pages" aria-label={text.lists.pages}>
              {view.before !== null && <Link to={view.before}>{text.lists.before}</Link>}
              {view.next !== null && <Link to={view.next.path}>{view.next.text}</Link>}
            </nav>
          )}
        </div>
      </main>
      <ClosingBand />
      <Footer />
    </>
  );
}
