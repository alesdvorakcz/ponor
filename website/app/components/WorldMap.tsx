import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';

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
  const ofKind = useMemo(() => {
    if (places === null || kind === null) return null;
    const its = new Set(places.data.marks.filter((_mark, at) => places.rows[at]?.[6].includes(kind)));
    return (mark: ListMark) => its.has(mark);
  }, [places, kind]);
  const onView = useCallback((its: number[]) => setInView(its), []);

  const seen = places === null || inView === null ? null : inView.map((at) => places.data.marks[at]).filter((mark) => mark !== undefined && (ofKind === null || ofKind(mark))) as ListMark[];

  return (
    <main className="world">
      {places === null ? (
        <div className="map map-of-places">
          <p>{failed && text.noMap}</p>
          <noscript>{words.needsScript}</noscript>
        </div>
      ) : (
        <PlacesMap data={places.data} title={words.title} needsScript={words.needsScript} whole wanted={ofKind} onView={onView} />
      )}
      <div className="world-list" ref={list}>
        <div className="world-head">
          <h1>{seen === null ? words.title : words.inView(seen.length)}</h1>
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
            </ul>
            {seen.length === 0 ? <p>{words.nothing}</p> : <PlaceList places={seen.slice(0, HUNDRED).map(([, , , line]) => line)} />}
            {seen.length > HUNDRED && <p>{words.closer}</p>}
          </>
        )}
      </div>
    </main>
  );
}
