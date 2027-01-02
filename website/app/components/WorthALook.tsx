import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

import { type Look, type Shown, threeAt } from '../threeAt';
import { text } from '../text';
import { PlacePhoto } from './PlacePhoto';

const words = text.front.look;

/** How many times the button was pressed since the page was loaded, for whoever opens a place and comes back. */
let pressed = 0;

const Words = ({ place }: { place: Shown }) => (
  <Link className="look-one" to={place.path}>
    <span className="look-kind">{place.kind}</span>
    <strong>{place.name}</strong>
    <span className="look-where">
      <span>{place.where}</span>
      {place.depth !== null && <span className="look-depth">{place.depth}</span>}
    </span>
    <span className="look-why">{place.hook}</span>
  </Link>
);

/**
 * Three places for somebody who is not looking for any (#181, board b181 strip 8 A), and others at a press. One of them
 * leads with its picture (#274). Without any picture the three stand beside each other, in words.
 */
export function WorthALook({ look }: { look: Look }) {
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
  const others = look.kinds.every(({ places }) => places.length > 1);
  const { lead, rest } = threeAt(look, step);

  return (
    <section className="look">
      <div className="look-head">
        <h2>{words.title}</h2>
        {others && <p>{words.tomorrow}</p>}
      </div>
      <div className={lead === null ? undefined : 'look-led'} aria-live="polite">
        {lead !== null && lead.photo !== null && (
          // By its place, or the last one's picture would stand over the new one's author until the new file is there.
          <div key={lead.path} className="look-lead">
            {/* Not read out at a press: the author and the licence would come before the place. */}
            <div aria-live="off">
              <PlacePhoto photo={lead.photo} to={lead.path} />
            </div>
            <Words place={lead} />
          </div>
        )}
        <div key="rest">
          <ul className={lead === null ? 'look-three' : 'look-two'}>
            {rest.map((place) => (
              <li key={place.kind}>
                <Words place={place} />
              </li>
            ))}
          </ul>
          {/* Not to be seen before it does something, and its room is kept, or the page would jump. */}
          {others && (
            <button ref={button} type="button" className="button-outline" disabled={!ready} onClick={showOthers}>
              {words.others}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
