import { data, Link } from 'react-router';

import { answered, ledTo } from '../answer';
import { KEPT } from '../answerHeaders';
import { askCatalogue, CatalogueUnavailable } from '../catalogue';
import { readCentres, readFound, readIndex, readNear, readPlaces } from '../catalogueLists';
import { ClosingBand } from '../components/ClosingBand';
import { DrawnWorld } from '../components/DrawnWorld';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { OtherPage, otherTitle } from '../components/OtherPage';
import { PlaceList } from '../components/PlaceList';
import { SearchField } from '../components/SearchField';
import { catalogueEnv } from '../context';
import { noindex } from '../head';
import { foundIn, searchView, wantedIn } from '../searchPage';
import { text } from '../text';
import type { Route } from './+types/search';

/** How many near names are offered when nothing is called what was typed. */
const NEAREST = 5;

/** Ten minutes and never longer, not even while the catalogue is away: *Privacy* says so of what was typed. */
const TEN_MINUTES = { headers: { [KEPT]: 'public, max-age=600' } };
/** *Nothing by that name* without the nearest ones is right, and not for everybody who asks after. */
const THIS_ONCE = { headers: { [KEPT]: 'no-store' } };

export function loader({ url, context }: Route.LoaderArgs) {
  return answered(async () => {
    if (url.pathname !== '/search') return ledTo(`/search${url.search}`);
    const wanted = wantedIn(url.searchParams);
    if (wanted === '') return data({ kind: 'search' as const, view: null }, TEN_MINUTES);

    const env = context.get(catalogueEnv);
    const [index, first] = await Promise.all([
      askCatalogue(env, 'website_index', {}).then(readIndex),
      askCatalogue(env, 'website_search', { p_text: wanted }).then(readFound),
    ]);
    const everything = first.more ? await askCatalogue(env, 'website_places', {}) : null;
    const found = foundIn(wanted, first, () => ({ sites: readPlaces(everything), centres: readCentres(everything) }));
    const view = searchView(wanted, index, found, []);
    if (view.areas.length + view.sites.length > 0 || view.centres !== null) return data({ kind: 'search' as const, view }, TEN_MINUTES);

    try {
      const near = readNear(await askCatalogue(env, 'search_sites', { p_query: wanted, p_limit: NEAREST }));
      return data({ kind: 'search' as const, view: searchView(wanted, index, found, near) }, TEN_MINUTES);
    } catch (error) {
      if (!(error instanceof CatalogueUnavailable)) throw error;
      console.error(String(error));
      return data({ kind: 'search' as const, view }, THIS_ONCE);
    }
  });
}

/** How long it is kept goes with the page as it goes with its data. */
export const headers: Route.HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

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
          <SearchField large wanted={view?.wanted} />
          {/* A second search changes only this part of the page, and nothing else would say so. It is here before
              the first, or what comes into it would not be read out. */}
          <div aria-live="polite">
            <h1 className={view === null ? 'unseen' : view.heading === words.nothing ? undefined : 'found-count'}>{view === null ? text.find : view.heading}</h1>
            {view !== null && view.note !== null && <p>{view.note}</p>}
          </div>
          {view === null ? (
            <ul className="ways">
              <li><Link to="/map">{words.theMap}</Link></li>
              <li><Link to="/regions">{words.allRegions}</Link></li>
              <li><Link to="/countries">{words.allCountries}</Link></li>
            </ul>
          ) : view.areas.length + view.sites.length > 0 || view.centres !== null ? (
            <>
              {view.areas.length + view.sites.length > 0 && <PlaceList places={[...view.areas, ...view.sites]} />}
              {view.centres !== null && (
                <section className="found-centres">
                  <h2>{text.centre.all}</h2>
                  {view.centres.note !== null && <p>{view.centres.note}</p>}
                  <PlaceList places={view.centres.places} />
                </section>
              )}
            </>
          ) : (
            <Link className="button-outline" to="/map">
              {words.openMap}
            </Link>
          )}
        </div>
        {view !== null && view.world !== null && <DrawnWorld marks={view.world} label={words.world} />}
      </main>
      <ClosingBand />
      <Footer />
    </>
  );
}
