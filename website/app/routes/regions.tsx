import { data } from 'react-router';

import { answered, ledTo } from '../answer';
import { askCatalogue } from '../catalogue';
import { readIndex } from '../catalogueLists';
import { Listing } from '../components/Listing';
import { OtherPage, otherTitle } from '../components/OtherPage';
import { Part } from '../components/Part';
import { catalogueEnv } from '../context';
import { headOfList } from '../head';
import { regionsView } from '../listPage';
import type { Route } from './+types/regions';

/** All the regions, by part of the world. */
export function loader({ url, context }: Route.LoaderArgs) {
  return answered(async () => {
    if (url.pathname !== '/regions') return ledTo('/regions');
    const index = readIndex(await askCatalogue(context.get(catalogueEnv), 'website_index', {}));
    return data({ kind: 'list' as const, view: regionsView(index) });
  });
}

export const meta = ({ loaderData }: Route.MetaArgs): Route.MetaDescriptors =>
  loaderData?.kind === 'list' ? headOfList(loaderData.view) : otherTitle(loaderData?.kind);

export default function RegionsPage({ loaderData }: Route.ComponentProps) {
  if (loaderData.kind !== 'list') return <OtherPage kind={loaderData.kind} />;
  const { view } = loaderData;
  return (
    <Listing view={view}>
      {view.parts.map((part) => (
        <Part key={part.name} part={part} />
      ))}
    </Listing>
  );
}
