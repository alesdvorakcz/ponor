import { data, redirect } from 'react-router';

import { endFromParam, placeEnd, sitePath } from '../address';
import { askCatalogue, CatalogueUnavailable } from '../catalogue';
import { catalogueEnv } from '../context';
import { readSiteAnswer } from '../siteAnswer';
import type { Route } from './+types/site';

/**
 * A site, or what became of it. Only the end of the address finds a site; whatever else stands there is
 * led to the one right address, and so is a site that was merged into another.
 */
export async function loader({ params, url, context }: Route.LoaderArgs) {
  const end = endFromParam(params.place);
  if (end === null) return data({ kind: 'none' as const }, { status: 404 });

  try {
    const answer = readSiteAnswer(await askCatalogue(context.get(catalogueEnv), 'website_site', { p_end: end }));
    switch (answer.kind) {
      case 'merged':
        return redirect(sitePath(answer), 301);
      case 'gone':
        return data(answer, { status: 410 });
      case 'none':
        return data(answer, { status: 404 });
      case 'site': {
        const right = sitePath({ end: placeEnd(answer.site.id), name: answer.site.name });
        // `url`, not `request.url`: a click inside the website asks for the same path with `.data` behind it.
        return url.pathname === right ? data(answer) : redirect(right, 301);
      }
    }
  } catch (error) {
    if (!(error instanceof CatalogueUnavailable)) throw error;
    console.error(String(error));
    return data({ kind: 'unavailable' as const }, { status: 503 });
  }
}

/** The page is task 6 of the plan. */
export default function SitePage({ loaderData }: Route.ComponentProps) {
  if (loaderData.kind !== 'site') return <h1>{loaderData.kind}</h1>;
  return (
    <main>
      <h1>{loaderData.site.name}</h1>
      <p>{loaderData.site.description}</p>
    </main>
  );
}
