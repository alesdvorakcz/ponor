import { data, Link } from 'react-router';

import { answered } from '../answer';
import { askCatalogue } from '../catalogue';
import { readIndex, readPlaces } from '../catalogueLists';
import { AppBand } from '../components/AppBand';
import { DrawnWorld } from '../components/DrawnWorld';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { ListLinks } from '../components/ListLinks';
import { OtherPage, otherTitle } from '../components/OtherPage';
import { SearchField } from '../components/SearchField';
import { catalogueEnv } from '../context';
import { headTags } from '../head';
import { homeView } from '../homePage';
import { ORIGIN } from '../origin';
import { text } from '../text';
import type { Route } from './+types/home';

export function loader({ context }: Route.LoaderArgs) {
  return answered(async () => {
    const env = context.get(catalogueEnv);
    const [index, places] = await Promise.all([askCatalogue(env, 'website_index', {}), askCatalogue(env, 'website_places', {})]);
    return data({ kind: 'home' as const, view: homeView(readIndex(index), readPlaces(places)) });
  });
}

/** Its name is what a search engine writes over every page of the website. */
const NAMED = { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Ponor', url: `${ORIGIN}/` };

export const meta = ({ loaderData }: Route.MetaArgs): Route.MetaDescriptors =>
  loaderData?.kind === 'home'
    ? [...headTags({ title: text.front.title, summary: text.front.summary, address: `${ORIGIN}/` }), { 'script:ld+json': NAMED }]
    : otherTitle(loaderData?.kind);

export default function HomePage({ loaderData }: Route.ComponentProps) {
  if (loaderData.kind !== 'home') return <OtherPage kind={loaderData.kind} />;
  const { view } = loaderData;
  return (
    <>
      <Header search={false} />
      <main className="front">
        <div className="front-words">
          <h1>{view.heading}</h1>
          <div>
            <p>{view.about}</p>
            <SearchField large />
          </div>
        </div>
        {view.world !== null && (
          <>
            {/* The words under it lead to the same page, so whoever goes by keyboard or by ear meets one link. */}
            <Link className="front-world" to="/map" tabIndex={-1} aria-hidden="true">
              <DrawnWorld marks={view.world} label="" />
            </Link>
            <div className="front-legend">
              <span className="mark-confirmed">{text.lists.confirmedOnes}</span> <span className="mark-other">{text.lists.otherOnes}</span>{' '}
              <Link to="/map">{text.searchPage.openMap}</Link>
            </div>
          </>
        )}
        <div className="front-lists">
          <section>
            <h2>{text.regions}</h2>
            <ListLinks links={view.regions} />
            <Link className="front-all" to="/regions">{view.allRegions}</Link>
          </section>
          <section>
            <h2>{text.countries}</h2>
            <ListLinks links={view.countries} />
            <Link className="front-all" to="/countries">{view.allCountries}</Link>
          </section>
        </div>
      </main>
      <AppBand />
      <Footer />
    </>
  );
}
