import { Link } from 'react-router';

import type { SitePageView } from '../sitePage';
import { text } from '../text';

export function NearList({ places }: { places: SitePageView['near'] }) {
  if (places.length === 0) return null;
  return (
    <section className="near">
      <h2>{text.near}</h2>
      <ul>
        {places.map((place) => (
          <li key={place.path}>
            <Link to={place.path}>
              <span className="near-name">
                <strong>{place.name}</strong>
                {place.about !== null && <span>{place.about}</span>}
              </span>
              {place.depth !== null && <span className="near-depth">{place.depth}</span>}
              {place.distance !== null && <span className="near-distance">{place.distance}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
