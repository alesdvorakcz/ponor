import { answered, ledTo } from '../answer';
import { ClosingBand } from '../components/ClosingBand';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { WorldMap } from '../components/WorldMap';
import { headTags } from '../head';
import { ORIGIN } from '../origin';
import { text } from '../text';
import type { Route } from './+types/map';

/** The page is the same whatever the catalogue holds: what is on the map comes to the browser in a file. */
export const loader = ({ url }: Route.LoaderArgs) => answered(async () => (url.pathname === '/map' ? null : ledTo('/map')));

export const meta: Route.MetaFunction = () => headTags({ title: `${text.worldMap.title} · Ponor`, summary: text.worldMap.summary, address: `${ORIGIN}/map` });

export default function MapPage() {
  return (
    <>
      <Header />
      <WorldMap />
      <ClosingBand />
      <Footer />
    </>
  );
}
