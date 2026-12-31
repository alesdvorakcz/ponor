import { Link } from 'react-router';

import type { PlaceLine } from '../placeWords';

/** Sites one under another, each a way to its page. */
export function PlaceList({ places }: { places: readonly PlaceLine[] }) {
  return (
    <ul className="places">
      {places.map((place) => (
        // Two regions can share an address, and never a name with it.
        <li key={`${place.path} ${place.name}`}>
          <Link to={place.path}>
            <span className="place-name">
              <strong>{place.name}</strong>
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
