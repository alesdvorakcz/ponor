import type { PlacePhoto as Photo } from '../sitePage';
import { text } from '../text';
import { Leaves } from './Leaves';

/**
 * A place's own picture with whose it is under it (#267). The file begins with a blurred top, which is for the app's
 * bar, and it is the drawing's own window that leaves it out: a page may not carry a style of its own
 * (contentPolicy.ts), and the picture's shape is known before the file is there, so nothing moves when it comes.
 */
export function PlacePhoto({ photo }: { photo: Photo }) {
  return (
    <figure className="photo">
      <svg viewBox={`0 ${photo.top} ${photo.width} ${photo.height - photo.top}`} role="img" aria-label={photo.shows}>
        <image href={photo.file} width={photo.width} height={photo.height} />
      </svg>
      <figcaption>
        {photo.credit} · {photo.licence.url === null ? photo.licence.text : <a href={photo.licence.url}>{photo.licence.text}</a>}
        {photo.source !== null && (
          <>
            {' · '}
            <a href={photo.source}>
              {text.original} <Leaves />
            </a>
          </>
        )}
        {` · ${text.madeSmaller}`}
      </figcaption>
    </figure>
  );
}
