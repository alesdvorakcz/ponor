import { Link } from 'react-router';

import { ClosingBand } from '../components/ClosingBand';
import { Crumbs } from '../components/Crumbs';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { ListSwitch } from '../components/ListSwitch';
import { OtherPage, otherTitle } from '../components/OtherPage';
import { PlaceList } from '../components/PlaceList';
import { PlacesMap } from '../components/PlacesMap';
import { catalogueEnv } from '../context';
import { headOfList } from '../head';
import { centresAnswer } from '../sitesAnswer';
import { text } from '../text';
import type { Route } from './+types/centres';

/** A country's dive centres (board b181, strip 11 A). */
export const loader = ({ params, url, context }: Route.LoaderArgs) => centresAnswer(params.country, url, context.get(catalogueEnv));

export const meta = ({ loaderData }: Route.MetaArgs): Route.MetaDescriptors =>
  loaderData?.kind === 'centres' ? headOfList(loaderData.view) : otherTitle(loaderData?.kind);

export default function CentresPage({ loaderData }: Route.ComponentProps) {
  if (loaderData.kind !== 'centres') return <OtherPage kind={loaderData.kind} />;
  const { view } = loaderData;
  return (
    <>
      <Header />
      <main className={view.map === null ? 'sites' : 'sites sites-with-map'}>
        <div className="sites-head">
          <Crumbs crumbs={view.crumbs} />
          <h1>{view.heading}</h1>
          {view.switch === null ? <p className="sites-figures">{text.centre.all}</p> : <ListSwitch lists={view.switch} />}
        </div>
        {view.map !== null && <PlacesMap key={view.crumbs.at(-1)?.path} data={view.map} centres title={text.centre.mapOf(view.heading)} needsScript={text.centre.mapNeedsScript} />}
        <div className="sites-list">
          <section className="sites-group">
            <PlaceList places={view.places} />
          </section>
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
