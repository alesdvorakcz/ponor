import { useEffect, useMemo, useRef, useState } from 'react';

import type { AtPlace } from '../diver/diver';
import { useDiver } from '../diver/useDiver';
import { text } from '../text';

const words = text.dives;
const SECTION = 'your-dives';
/** Rows before the button that shows the rest. */
const FIRST = 5;

/**
 * The line in a site's panel (#181, board b181 strip 13, pick 12 A), which leads to the dives further down. The
 * dives come a moment after the page, and nothing under this may move when they do: its room is there from the
 * first paint for whoever is signed in, and stays when they have not dived here. Needs a `key` of the place.
 */
export function DivedLine({ place }: { place: AtPlace }) {
  const { state, diver } = useDiver();
  const [early] = useState(state !== 'here');
  const times = diver?.at(place) ?? 0;
  if (times === 0 && !early) return null;
  return (
    <p className="panel-dived signed-in-only">
      {diver !== null && times > 0 && <a href={`#${SECTION}`}>{words.line(times, diver.last(place) ?? '')}</a>}
    </p>
  );
}

/** Somebody's own dives at a site, each the way to it in the app. Nothing for whoever has none here. Needs a `key` of the place. */
export function YourDives({ place: { path, name } }: { place: AtPlace }) {
  const { state, diver } = useDiver();
  const dives = useMemo(() => diver?.divesAt({ path, name }) ?? [], [diver, path, name]);
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The button that had the focus is gone: it goes on at the first of the rows that came.
  useEffect(() => {
    if (all) list.current?.querySelectorAll('a')[FIRST]?.focus();
  }, [all]);

  if (dives.length === 0 && state !== 'failed') return null;
  return (
    <section className="near" id={SECTION}>
      <h2>{words.here}</h2>
      {dives.length === 0 ? (
        <p>{words.missing}</p>
      ) : (
        <ul className="places" ref={list}>
          {(all ? dives : dives.slice(0, FIRST)).map((dive) => (
            <li key={dive.id}>
              <a href={dive.path}>
                <span className="place-name">
                  <strong>{dive.date}</strong>
                  <span className="dive-about">{dive.about}</span>
                </span>
                {dive.depth !== null && <span className={`dive-depth depth-${dive.band}`}>{dive.depth}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
      {!all && dives.length > FIRST && (
        <button type="button" className="button-outline" onClick={() => setAll(true)}>
          {words.all(dives.length)}
        </button>
      )}
    </section>
  );
}
