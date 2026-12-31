import type { PlaceLine } from '../placeWords';
import { text } from '../text';
import { PlaceList } from './PlaceList';

export function NearList({ places, heading = text.near, note = null }: { places: readonly PlaceLine[]; heading?: string; note?: string | null }) {
  if (places.length === 0) return null;
  return (
    <section className="near">
      <h2>{heading}</h2>
      {note !== null && <p>{note}</p>}
      <PlaceList places={places} />
    </section>
  );
}
