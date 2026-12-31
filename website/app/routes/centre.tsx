import { data, Link, redirect } from 'react-router';

import { centrePath, endFromParam, placeEnd } from '../address';
import { answered, ledTo, nobody } from '../answer';
import { askCatalogue } from '../catalogue';
import { readCentreAnswer } from '../centreAnswer';
import { centrePageView } from '../centrePage';
import { ClosingBand } from '../components/ClosingBand';
import { Crumbs } from '../components/Crumbs';
import { FactList, OUTSIDE } from '../components/FactList';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { NearList } from '../components/NearList';
import { OtherPage, otherTitle } from '../components/OtherPage';
import { PlaceList } from '../components/PlaceList';
import { SiteMap } from '../components/SiteMap';
import { StatePage } from '../components/StatePage';
import { catalogueEnv } from '../context';
import { headOfList } from '../head';
import { text } from '../text';
import type { Route } from './+types/centre';

/** A dive centre, or what became of it, found by the end of its address as a site is (`site.tsx`). */
export const loader = ({ params, url, context }: Route.LoaderArgs) =>
  answered(async () => {
    const end = endFromParam(params.place);
    if (end === null) return nobody();
    const answer = readCentreAnswer(await askCatalogue(context.get(catalogueEnv), 'website_centre', { p_end: end }));
    switch (answer.kind) {
      case 'merged':
        return redirect(centrePath(answer), 301);
      case 'gone':
        return data(answer, { status: 410 });
      case 'none':
        return nobody();
      case 'centre': {
        const right = centrePath({ end: placeEnd(answer.centre.id), name: answer.centre.name });
        return url.pathname === right ? data({ kind: 'centre' as const, view: centrePageView(answer) }) : ledTo(right);
      }
    }
  });

export const meta = ({ loaderData }: Route.MetaArgs): Route.MetaDescriptors => {
  if (loaderData?.kind === 'centre') return headOfList(loaderData.view);
  return loaderData?.kind === 'gone' ? [{ title: text.gone.title }] : otherTitle(loaderData?.kind);
};

export default function CentrePage({ loaderData }: Route.ComponentProps) {
  if (loaderData.kind === 'gone')
    return (
      <StatePage title={text.gone.title} text={text.gone.text}>
        <Link className="button-outline" to="/map">
          {text.find}
        </Link>
      </StatePage>
    );
  if (loaderData.kind !== 'centre') return <OtherPage kind={loaderData.kind} />;

  const { view } = loaderData;
  const words = text.centre;
  return (
    <>
      <Header />
      <main>
        <div className={view.map === null ? 'hero hero-without-map' : 'hero'}>
          {view.map !== null && <SiteMap key={view.address} data={view.map} name={view.name} position={view.position} />}
          <div className="panel">
            <Crumbs crumbs={view.crumbs} className="crumbs crumbs-of-site" />
            <h1>{view.name}</h1>
            <p className="panel-lines">
              {view.lines.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </p>
            {view.action !== null && (
              <a className="button-primary" href={view.action.href} rel={OUTSIDE}>
                {view.action.text}
              </a>
            )}
          </div>
        </div>

        <div className="about">
          {view.onlyPlace && (
            <p className="description">
              {words.onlyPlace}
              <a href={view.inApp}>{words.suggest}</a>.
            </p>
          )}
          {view.description !== null && <p className="description">{view.description}</p>}
          {view.facts.length > 0 && (
            <section className="about-facts">
              <h2>{words.facts}</h2>
              <FactList facts={view.facts} />
            </section>
          )}
          {view.goes !== null && (
            <section className="goes">
              <h2>{words.goes}</h2>
              <p>{view.goes.note}</p>
              <PlaceList places={view.goes.places} />
            </section>
          )}
        </div>
        <NearList places={view.near} heading={words.near} />
      </main>
      <ClosingBand />
      <Footer />
    </>
  );
}
