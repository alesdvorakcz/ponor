import { Link } from 'react-router';

import { useDiver } from '../diver/useDiver';
import type { PlaceLine } from '../placeWords';
import { DiveCount } from './DiveCount';

/** Sites one under another, each a way to its page, and how often whoever is signed in has dived there. */
export function PlaceList({ places }: { places: readonly PlaceLine[] }) {
  const { diver } = useDiver();
  return (
    <ul className="places">
      {places.map((place, at) => (
        // Nothing in a row is held to be its alone: two regions can share even a name.
        <li key={at}>
          <Link to={place.path}>
            <span className="place-name">
              <strong>
                {place.name}
                <DiveCount times={diver?.at(place) ?? 0} />
              </strong>
              {place.about !== null && <span>{place.about}</span>}
            </span>
            {place.depth !== null && <span className="place-depth">{place.depth}</span>}
            {place.end !== null && <span className="place-end">{place.end}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
