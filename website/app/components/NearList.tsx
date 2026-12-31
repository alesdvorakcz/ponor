import type { PlaceLine } from '../placeWords';
import { text } from '../text';
import { PlaceList } from './PlaceList';

export function NearList({ places }: { places: readonly PlaceLine[] }) {
  if (places.length === 0) return null;
  return (
    <section className="near">
      <h2>{text.near}</h2>
      <PlaceList places={places} />
    </section>
  );
}
