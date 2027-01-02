import { data, Link, redirect } from 'react-router';

import { endFromParam, placeEnd, sitePath } from '../address';
import { askCatalogue, CatalogueUnavailable } from '../catalogue';
import { ClosingBand } from '../components/ClosingBand';
import { FactList } from '../components/FactList';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { NearList } from '../components/NearList';
import { PlacePanel } from '../components/PlacePanel';
import { PlacePhoto } from '../components/PlacePhoto';
import { SiteMap } from '../components/SiteMap';
import { SourceList } from '../components/SourceList';
import { SourceRefs } from '../components/SourceRefs';
import { StatePage } from '../components/StatePage';
import { TextList } from '../components/TextList';
import { UnavailablePage } from '../components/UnavailablePage';
import { UnknownPage } from '../components/UnknownPage';
import { YourDives } from '../components/YourDives';
import { catalogueEnv } from '../context';
import { headTags } from '../head';
import { readSiteAnswer } from '../siteAnswer';
import { sitePageView } from '../sitePage';
import { text } from '../text';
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
        return url.pathname === right ? data({ kind: 'site' as const, view: sitePageView(answer) }) : redirect(right, 301);
      }
    }
  } catch (error) {
    if (!(error instanceof CatalogueUnavailable)) throw error;
    console.error(String(error));
    return data({ kind: 'unavailable' as const }, { status: 503 });
  }
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  switch (loaderData?.kind) {
    case 'site': {
      const { title, summary, address, picture, structured } = loaderData.view;
      return [
        ...headTags({ title, summary, address, picture }),
        ...structured.map((one) => ({ 'script:ld+json': one as Record<string, string> })),
      ];
    }
    case 'gone':
      return [{ title: text.gone.title }];
    case 'none':
      return [{ title: text.unknown.title }];
    default:
      return [{ title: text.unavailable.title }];
  }
}

export default function SitePage({ loaderData }: Route.ComponentProps) {
  switch (loaderData.kind) {
    case 'gone':
      return (
        <StatePage title={text.gone.title} text={text.gone.text}>
          <Link className="button-outline" to="/map">
            {text.find}
          </Link>
        </StatePage>
      );
    case 'unavailable':
      return <UnavailablePage />;
    case 'none':
      return <UnknownPage />;
  }

  const { view } = loaderData;
  const { description, headings, history } = view;
  return (
    <>
      <Header />
      <main>
        <div className={view.map === null ? 'hero hero-without-map' : 'hero'}>
          {view.map !== null && <SiteMap key={view.address} data={view.map} name={view.name} position={view.position} />}
          <PlacePanel view={view} />
        </div>

        <div className="about">
          {/* By its file: in an image that is kept, a browser shows the last place's picture until the next one is here. */}
          {view.photo !== null && <PlacePhoto key={view.photo.file} photo={view.photo} />}
          {view.onlyPlace && (
            <p className="description">
              {text.onlyPlace}
              <a href={view.inApp}>{text.addInApp}</a>.
            </p>
          )}
          {description !== null && (
            <p className="description">
              {description.text}
              <SourceRefs numbers={description.sources} />
            </p>
          )}
          {view.facts.length > 0 && (
            <section className="about-facts">
              <h2>{headings.facts}</h2>
              <FactList facts={view.facts} />
              {view.factSources.length > 0 && (
                <p className="fact-sources">
                  {headings.sources}
                  <SourceRefs numbers={view.factSources} />
                </p>
              )}
            </section>
          )}
          <TextList heading={headings.highlights} items={view.highlights} />
          <TextList heading={headings.hazards} items={view.hazards} />
        </div>

        {history !== null && (
          <section className="history">
            <h2>{headings.history}</h2>
            <p>
              {history.text}
              <SourceRefs numbers={history.sources} />
            </p>
          </section>
        )}
        <YourDives key={view.path} place={view} />
        {view.centres !== null && <NearList places={view.centres.places} heading={text.centre.goHere} note={view.centres.note} />}
        <NearList places={view.near} />
        <SourceList view={view} />
      </main>
      <ClosingBand />
      <Footer />
    </>
  );
}
