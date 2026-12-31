import { OtherPage, otherTitle } from '../components/OtherPage';
import { SitesPage } from '../components/SitesPage';
import { catalogueEnv } from '../context';
import { headOfList } from '../head';
import { sitesAnswer } from '../sitesAnswer';
import type { Route } from './+types/country';

/** A country’s sites, the confirmed ones first. */
export const loader = ({ params, url, context }: Route.LoaderArgs) => sitesAnswer('countries', params.country, url, context.get(catalogueEnv));

export const meta = ({ loaderData }: Route.MetaArgs): Route.MetaDescriptors =>
  loaderData?.kind === 'sites' ? headOfList(loaderData.view) : otherTitle(loaderData?.kind);

export default function CountryPage({ loaderData }: Route.ComponentProps) {
  return loaderData.kind === 'sites' ? <SitesPage view={loaderData.view} /> : <OtherPage kind={loaderData.kind} />;
}
