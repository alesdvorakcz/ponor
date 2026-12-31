import { Link } from 'react-router';

import { joined, SEPARATOR } from '../joined';
import type { PlaceLine } from '../placeWords';
import { text } from '../text';

/** What a mark on a map is, and the way to its page. `kind` is said where marks of more kinds are together. */
export function PlaceCard({ place, kind = null }: { place: PlaceLine; kind?: string | null }) {
  const about = joined([kind, place.about], SEPARATOR);
  return (
    <div className="card">
      <strong>{place.name}</strong>
      {place.depth !== null && <span className="card-depth">{place.depth}</span>}
      {about !== '' && <span className="card-about">{about}</span>}
      <Link to={place.path}>{text.readAbout}</Link>
    </div>
  );
}
