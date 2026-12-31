import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { text } from '../text';
import type { LookKind } from '../worthALookView';

const words = text.front.look;

/** Three places for somebody who is not looking for any (#181, board b181 strip 8 A), and others at a press. */
export function WorthALook({ kinds }: { kinds: readonly LookKind[] }) {
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const others = kinds.every(({ places }) => places.length > 1);

  return (
    <section className="look">
      <div className="look-head">
        <h2>{words.title}</h2>
        {others && <p>{words.tomorrow}</p>}
      </div>
      <ul className="look-three" aria-live="polite">
        {kinds.map(({ title, places }) => {
          const place = places[step % places.length];
          return (
            place !== undefined && (
              <li key={title}>
                <Link className="look-one" to={place.path}>
                  <span className="look-kind">{title}</span>
                  <strong>{place.name}</strong>
                  <span className="look-where">
                    <span>{place.where}</span>
                    {place.depth !== null && <span className="look-depth">{place.depth}</span>}
                  </span>
                  <span className="look-why">{place.hook}</span>
                </Link>
              </li>
            )
          );
        })}
      </ul>
      {/* Not to be seen before it does something, and its room is kept, or the page would jump. */}
      {others && (
        <button type="button" className="button-outline" disabled={!ready} onClick={() => setStep(step + 1)}>
          {words.others}
        </button>
      )}
    </section>
  );
}
