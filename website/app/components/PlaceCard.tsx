import { Link } from 'react-router';

import type { PlaceLine } from '../placeWords';
import { text } from '../text';

/** What a mark on a map is, and the way to its page. */
export function PlaceCard({ place }: { place: PlaceLine }) {
  return (
    <div className="card">
      <strong>{place.name}</strong>
      {place.depth !== null && <span className="card-depth">{place.depth}</span>}
      {place.about !== null && <span className="card-about">{place.about}</span>}
      <Link to={place.path}>{text.readAbout}</Link>
    </div>
  );
}
