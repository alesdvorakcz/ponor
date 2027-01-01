import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';

import { marksOfCentres } from '../centresFile';
import { loadCentres } from '../centresInBrowser';
import type { Bounds, ListMark } from '../map/placesMapData';
import { lineOfRow, type PlacesFile } from '../placesFile';
import { loadPlaces } from '../placesInBrowser';
import { text } from '../text';
import { untilItComes } from '../untilItComes';
import { PlaceList } from './PlaceList';
import { PlacesMap } from './PlacesMap';

const words = text.worldMap;

/** What the map opens on when its address says nothing: every coast somebody dives at. */
const WORLD: Bounds = [[-168, -55], [191, 74]];
/** Whether the dive centres are on. Kept for the visit: who comes back from one of them finds them there. */
let centresAreOn = false;
/** Rows of the list. More of them say less than coming closer does. */
const HUNDRED = 100;

const onTheMap = (file: PlacesFile) => {
  // The sites without a position are not here, so a mark's place among the marks finds its row.
  const rows = file.sites.filter(([, , , latitude, longitude]) => latitude !== null && longitude !== null);
  const marks = rows.map((row): ListMark => [row[4] ?? 0, row[3] ?? 0, row[5], lineOfRow(file, row)]);
  const many = new Map<string, number>();
  for (const [, , , , , , kinds] of rows) for (const kind of kinds) many.set(kind, (many.get(kind) ?? 0) + 1);
  return { rows, data: { marks, bounds: WORLD }, kinds: [...many.keys()].sort((a, b) => (many.get(b) ?? 0) - (many.get(a) ?? 0)) };
};

/**
 * **The map page** (#181, board b181 strip 6a): every site, and a list that follows the map. What the
 * server sends, and what stays when the map or its file does not come, is the way to the other lists.
 */
export function WorldMap() {
  const list = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<PlacesFile | null>(null);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<string | null>(null);
  const [view, setView] = useState<{ marks: ListMark[]; more: readonly ListMark[] } | null>(null);

  useEffect(() => {
    const leave = new AbortController();
    const { signal } = leave;
    untilItComes((_one, anew) => loadPlaces(anew), { signal, failed: () => setFailed(true) }).then(
      (its) => signal.aborted || setFile(its),
      () => {},
    );
    return () => leave.abort();
  }, []);

  const places = useMemo(() => (file === null ? null : onTheMap(file)), [file]);
  const [withCentres, setWithCentres] = useState(centresAreOn);
  const [centres, setCentres] = useState<ListMark[] | null>(null);
  const [noCentres, setNoCentres] = useState(false);
  const givenUp = useRef(false);
  useEffect(() => {
    if (!withCentres || centres !== null) return undefined;
    const leave = new AbortController();
    const { signal } = leave;
    // One that hangs is let go of at a press after it was said not to come, and not before: it may be slow.
    let letGo = givenUp.current;
    givenUp.current = false;
    const failed = () => {
      givenUp.current = true;
      setNoCentres(true);
    };
    const ask = (_one: AbortSignal, anew: boolean) => {
      const its = loadCentres(anew || letGo);
      letGo = false;
      return its;
    };
    untilItComes(ask, { signal, failed }).then(
      (file) => signal.aborted || setCentres(marksOfCentres(file)),
      () => {},
    );
    return () => leave.abort();
  }, [withCentres, centres]);
  const more = withCentres && centres !== null ? centres : undefined;
  const turnCentres = () => {
    centresAreOn = !withCentres;
    setWithCentres(centresAreOn);
    setNoCentres(false);
  };

  const ofKind = useMemo(() => {
    if (places === null || kind === null) return null;
    const its = new Set(places.data.marks.filter((_mark, at) => places.rows[at]?.[6].includes(kind)));
    return (mark: ListMark) => mark[2] === 2 || its.has(mark);
  }, [places, kind]);
  const onView = useCallback((marks: ListMark[], its: readonly ListMark[]) => setView({ marks, more: its }), []);

  const seen = useMemo(() => {
    if (view === null) return null;
    const marks = view.marks.filter((mark) => ofKind === null || ofKind(mark));
    // Counted once they are on the map: until then none of them is in view.
    return { sites: marks.filter(([, , of]) => of !== 2), centres: more === undefined || view.more !== more ? null : marks.filter(([, , of]) => of === 2) };
  }, [view, more, ofKind]);

  const kindChip = (one: string | null, word: string) => (
    <li key={one}>
      <button type="button" aria-pressed={kind === one} onClick={() => setKind(one)}>
        {word}
      </button>
    </li>
  );
  const centresChip = (where: 'phone-only' | 'wide-only') => (
    <li className={where}>
      <button type="button" aria-pressed={withCentres} onClick={turnCentres}>
        <span className="square" aria-hidden="true" />
        {text.centre.all}
      </button>
    </li>
  );

  return (
    <main className="world">
      {places === null ? (
        <div className="map map-of-places">
          <p>{failed && text.noMap}</p>
          <noscript>{words.needsScript}</noscript>
        </div>
      ) : (
        <PlacesMap data={places.data} more={more} moreKind={text.centre.kind} title={words.title} needsScript={words.needsScript} whole wanted={ofKind} onView={onView} />
      )}
      <div className="world-list" ref={list}>
        <div className="world-head">
          <div>
            <h1>{seen === null ? words.title : words.inView(seen.sites.length, seen.centres?.length ?? null)}</h1>
            {/* There from the press on, for a screen reader to hear what comes into it. */}
            {withCentres && seen !== null && (
              <p className="world-missing" role="status">
                {centres === null && noCentres && words.noCentres}
              </p>
            )}
          </div>
          {seen !== null && (
            <button type="button" className="button-outline phone-only" onClick={() => list.current?.scrollIntoView({ behavior: 'smooth' })}>
              {words.showList}
            </button>
          )}
        </div>
        {seen === null || places === null || file === null ? (
          <p>
            {words.byList}
            <Link to="/regions">{words.byRegion}</Link>
            {words.or}
            <Link to="/countries">{words.byCountry}</Link>.
          </p>
        ) : (
          <>
            <ul className="kinds" aria-label={words.shows}>
              {kindChip(null, text.lists.all)}
              {/* A phone's row is moved with a finger, and at its end nobody would find them. */}
              {centresChip('phone-only')}
              {places.kinds.map((one) => kindChip(one, file.kinds[one] ?? one))}
              {centresChip('wide-only')}
            </ul>
            {seen.sites.length === 0 ? <p>{words.nothing}</p> : <PlaceList places={seen.sites.slice(0, HUNDRED).map(([, , , line]) => line)} />}
            {seen.sites.length > HUNDRED && <p>{words.closer}</p>}
            {seen.centres !== null && seen.centres.length > 0 && (
              <section className="world-centres">
                <h2>{text.centre.all}</h2>
                <PlaceList places={seen.centres.slice(0, HUNDRED).map(([, , , line]) => line)} />
                {seen.centres.length > HUNDRED && <p>{words.closer}</p>}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
