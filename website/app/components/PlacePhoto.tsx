import { originalAt } from '@app/domain/sitePictures';
import { Link } from 'react-router';

import type { PlacePhoto as Photo } from '../placePhoto';
import { text } from '../text';
import { Leaves } from './Leaves';

/**
 * A place's own picture with whose it is under it (#267). Its shape is known before the file is there, so nothing moves
 * when it comes. It stands far down its page, so a browser asks for it when it is nearly in sight. `to` is where a
 * press on it leads: on the front page to the place, whose name under it is the link for whoever goes by keyboard.
 */
export function PlacePhoto({ photo, to }: { photo: Photo; to?: string }) {
  const image = <img src={photo.file} width={photo.width} height={photo.height} alt={photo.shows} loading="lazy" decoding="async" />;
  return (
    <figure className="photo">
      {to === undefined ? image : <Link to={to} tabIndex={-1}>{image}</Link>}
      <figcaption>
        {photo.credit} · {photo.licence.url === null ? photo.licence.text : <a href={photo.licence.url}>{photo.licence.text}</a>}
        {photo.source !== null && (
          <>
            {' · '}
            <a className="photo-source" href={photo.source}>
              {originalAt(photo.source)} <Leaves />
            </a>
          </>
        )}
        {` · ${text.madeSmaller}`}
      </figcaption>
    </figure>
  );
}
