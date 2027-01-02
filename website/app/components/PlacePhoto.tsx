import type { PlacePhoto as Photo } from '../sitePage';
import { text } from '../text';
import { Leaves } from './Leaves';

/**
 * A place's own picture with whose it is under it (#267). Its shape is known before the file is there, so nothing moves
 * when it comes. It stands under the map and the place's name, so a browser asks for it when it is nearly in sight.
 */
export function PlacePhoto({ photo }: { photo: Photo }) {
  return (
    <figure className="photo">
      <img src={photo.file} width={photo.width} height={photo.height} alt={photo.shows} loading="lazy" decoding="async" />
      <figcaption>
        {photo.credit} · {photo.licence.url === null ? photo.licence.text : <a href={photo.licence.url}>{photo.licence.text}</a>}
        {photo.source !== null && (
          <>
            {' · '}
            <a className="photo-source" href={photo.source}>
              {text.original} <Leaves />
            </a>
          </>
        )}
        {` · ${text.madeSmaller}`}
      </figcaption>
    </figure>
  );
}
