import { data } from 'react-router';

import { answered, ledTo } from '../answer';
import { askCatalogue } from '../catalogue';
import { readIndex } from '../catalogueLists';
import { Listing } from '../components/Listing';
import { ListLinks } from '../components/ListLinks';
import { OtherPage, otherTitle } from '../components/OtherPage';
import { catalogueEnv } from '../context';
import { headOfList } from '../head';
import { countriesView } from '../listPage';
import { text } from '../text';
import type { Route } from './+types/countries';

/** All the countries, by name. */
export function loader({ url, context }: Route.LoaderArgs) {
  return answered(async () => {
    if (url.pathname !== '/countries') return ledTo('/countries');
    const index = readIndex(await askCatalogue(context.get(catalogueEnv), 'website_index', {}));
    return data({ kind: 'list' as const, view: countriesView(index) });
  });
}

export const meta = ({ loaderData }: Route.MetaArgs): Route.MetaDescriptors =>
  loaderData?.kind === 'list' ? headOfList(loaderData.view) : otherTitle(loaderData?.kind);

export default function CountriesPage({ loaderData }: Route.ComponentProps) {
  if (loaderData.kind !== 'list') return <OtherPage kind={loaderData.kind} />;
  const { view } = loaderData;
  return (
    <Listing view={view}>
      <div className="letters">
        {view.letters.map(({ letter, countries }) => (
          <section key={letter}>
            <h2>{letter}</h2>
            <ListLinks links={countries} />
          </section>
        ))}
      </div>
      {view.onlyCentres.length > 0 && (
        <section className="only-centres">
          <h2>{text.centre.onlyThem}</h2>
          <ListLinks links={view.onlyCentres} />
        </section>
      )}
    </Listing>
  );
}
