import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

import { text } from '../text';
import type { LookKind } from '../worthALookView';

const words = text.front.look;

/** How many times the button was pressed since the page was loaded, for whoever opens a place and comes back. */
let pressed = 0;

/** Three places for somebody who is not looking for any (#181, board b181 strip 8 A), and others at a press. */
export function WorthALook({ kinds }: { kinds: readonly LookKind[] }) {
  const [step, setStep] = useState(() => pressed);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const button = useRef<HTMLButtonElement>(null);
  const stood = useRef<number | null>(null);
  const showOthers = () => {
    stood.current = button.current?.getBoundingClientRect().top ?? null;
    pressed = step + 1;
    setStep(pressed);
  };
  // The others are longer or shorter. The page moves instead of the button, or the next press would open one of them.
  useLayoutEffect(() => {
    if (stood.current === null || button.current === null) return;
    window.scrollBy({ top: button.current.getBoundingClientRect().top - stood.current, behavior: 'instant' });
    stood.current = null;
  }, [step]);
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
        <button ref={button} type="button" className="button-outline" disabled={!ready} onClick={showOthers}>
          {words.others}
        </button>
      )}
    </section>
  );
}
