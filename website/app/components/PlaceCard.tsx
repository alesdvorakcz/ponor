import { Link } from 'react-router';

import { joined, SEPARATOR } from '../joined';
import type { PlaceLine } from '../placeWords';
import { text } from '../text';
import { DiveCount } from './DiveCount';

/** What a mark on a map is, and the way to its page. `kind` is said where marks of more kinds are together, `times` how often somebody has dived there. */
export function PlaceCard({ place, kind = null, times = 0 }: { place: PlaceLine; kind?: string | null; times?: number }) {
  const about = joined([kind, place.about], SEPARATOR);
  return (
    <div className="card">
      <strong>
        {place.name}
        <DiveCount times={times} />
      </strong>
      {place.depth !== null && <span className="card-depth">{place.depth}</span>}
      {about !== '' && <span className="card-about">{about}</span>}
      <Link to={place.path}>{text.readAbout}</Link>
    </div>
  );
}
