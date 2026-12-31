import { data, Link } from 'react-router';

import { answered, ledTo } from '../answer';
import { askCatalogue, CatalogueUnavailable } from '../catalogue';
import { readFound, readIndex, readNear } from '../catalogueLists';
import { ClosingBand } from '../components/ClosingBand';
import { DrawnWorld } from '../components/DrawnWorld';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { OtherPage, otherTitle } from '../components/OtherPage';
import { PlaceList } from '../components/PlaceList';
import { SearchField } from '../components/SearchField';
import { catalogueEnv } from '../context';
import { noindex } from '../head';
import { searchView, wantedIn } from '../searchPage';
import { text } from '../text';
import type { Route } from './+types/search';

/** How many near names are offered when nothing is called what was typed. */
const NEAREST = 5;

export function loader({ url, context }: Route.LoaderArgs) {
  return answered(async () => {
    if (url.pathname !== '/search') return ledTo(`/search${url.search}`);
    const wanted = wantedIn(url.searchParams);
    if (wanted === '') return data({ kind: 'search' as const, view: null });

    const env = context.get(catalogueEnv);
    const [index, found] = await Promise.all([
      askCatalogue(env, 'website_index', {}).then(readIndex),
      askCatalogue(env, 'website_search', { p_text: wanted }).then(readFound),
    ]);
    const view = searchView(wanted, index, found, []);
    if (view.areas.length + view.sites.length > 0) return data({ kind: 'search' as const, view });

    // The page can say *Nothing by that name* without this, and it takes a second.
    const near = await askCatalogue(env, 'search_sites', { p_query: wanted, p_limit: NEAREST })
      .then(readNear)
      .catch((error: unknown) => {
        if (!(error instanceof CatalogueUnavailable)) throw error;
        console.error(String(error));
        return [];
      });
    return data({ kind: 'search' as const, view: searchView(wanted, index, found, near) });
  });
}

/** What a search finds, other pages say: none is offered to a search engine. */
export const meta = ({ loaderData }: Route.MetaArgs): Route.MetaDescriptors =>
  loaderData?.kind === 'search' ? [{ title: loaderData.view?.title ?? `${text.find} · Ponor` }, noindex] : otherTitle(loaderData?.kind);

export default function SearchPage({ loaderData }: Route.ComponentProps) {
  if (loaderData.kind !== 'search') return <OtherPage kind={loaderData.kind} />;
  const { view } = loaderData;
  const words = text.searchPage;
  return (
    <>
      <Header search={false} />
      <main className="found">
        <div className="found-words">
          {/* Told by what is searched for, so that another search inside the website puts its own words in. */}
          <SearchField key={view?.wanted} large wanted={view?.wanted} />
          {view === null ? (
            <>
              <h1 className="unseen">{text.find}</h1>
              <ul className="ways">
                <li><Link to="/map">{words.theMap}</Link></li>
                <li><Link to="/regions">{words.allRegions}</Link></li>
                <li><Link to="/countries">{words.allCountries}</Link></li>
              </ul>
            </>
          ) : (
            <>
              {/* A second search changes only this part of the page, and nothing else would say so. */}
              <div aria-live="polite">
                <h1 className={view.heading === words.nothing ? undefined : 'found-count'}>{view.heading}</h1>
                {view.note !== null && <p>{view.note}</p>}
              </div>
              {view.areas.length + view.sites.length > 0 ? (
                <PlaceList places={[...view.areas, ...view.sites]} />
              ) : (
                <Link className="button-outline" to="/map">
                  {words.openMap}
                </Link>
              )}
            </>
          )}
        </div>
        {view !== null && view.world !== null && <DrawnWorld marks={view.world} label={words.world} />}
      </main>
      <ClosingBand />
      <Footer />
    </>
  );
}
