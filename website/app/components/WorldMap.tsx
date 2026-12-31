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
  const [inView, setInView] = useState<number[] | null>(null);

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
  const [withCentres, setWithCentres] = useState(false);
  const [centres, setCentres] = useState<ListMark[] | null>(null);
  const [noCentres, setNoCentres] = useState(false);
  useEffect(() => {
    if (!withCentres || centres !== null) return undefined;
    const leave = new AbortController();
    const { signal } = leave;
    untilItComes((_one, anew) => loadCentres(anew), { signal, failed: () => setNoCentres(true) }).then(
      (file) => signal.aborted || setCentres(marksOfCentres(file)),
      () => {},
    );
    return () => leave.abort();
  }, [withCentres, centres]);
  const more = withCentres && centres !== null ? centres : undefined;

  const ofKind = useMemo(() => {
    if (places === null || kind === null) return null;
    const its = new Set(places.data.marks.filter((_mark, at) => places.rows[at]?.[6].includes(kind)));
    return (mark: ListMark) => mark[2] === 2 || its.has(mark);
  }, [places, kind]);
  const onView = useCallback((its: number[]) => setInView(its), []);

  const seen = useMemo(() => {
    if (places === null || inView === null) return null;
    const all = [...places.data.marks, ...(more ?? [])];
    // A place among marks that have gone since is nobody's.
    const marks = inView.map((at) => all[at]).filter((mark): mark is ListMark => mark !== undefined && (ofKind === null || ofKind(mark)));
    return { sites: marks.filter(([, , of]) => of !== 2), centres: more === undefined ? null : marks.filter(([, , of]) => of === 2) };
  }, [places, inView, more, ofKind]);

  return (
    <main className="world">
      {places === null ? (
        <div className="map map-of-places">
          <p>{failed && text.noMap}</p>
          <noscript>{words.needsScript}</noscript>
        </div>
      ) : (
        <PlacesMap data={places.data} more={more} title={words.title} needsScript={words.needsScript} whole wanted={ofKind} onView={onView} />
      )}
      <div className="world-list" ref={list}>
        <div className="world-head">
          <h1>{seen === null ? words.title : words.inView(seen.sites.length, seen.centres?.length ?? null)}</h1>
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
            <ul className="kinds" aria-label={text.lists.kinds}>
              {[null, ...places.kinds].map((one) => (
                <li key={one}>
                  <button type="button" aria-pressed={kind === one} onClick={() => setKind(one)}>
                    {one === null ? text.lists.all : (file.kinds[one] ?? one)}
                  </button>
                </li>
              ))}
              <li>
                <button type="button" aria-pressed={withCentres} onClick={() => setWithCentres(!withCentres)}>
                  <span className="square" aria-hidden="true" />
                  {text.centre.all}
                </button>
              </li>
            </ul>
            {withCentres && centres === null && noCentres && <p>{words.noCentres}</p>}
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
