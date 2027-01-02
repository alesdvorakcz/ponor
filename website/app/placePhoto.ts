import { plainFile, type SitePicture } from '@app/domain/sitePictures';
import { METADATA_SEPARATOR } from '@app/format/display';
import { pictureAuthor, pictureKind, pictureLicence } from '@app/format/pictureCredit';

import { photoPath } from './address';
import { t } from './i18n';

/** A place's own picture (#267), its plain file, and whose it is. */
export interface PlacePhoto {
  file: string;
  width: number;
  height: number;
  shows: string;
  /** What it is, when it was made and by whom, in the page's order. */
  credit: string;
  licence: { text: string; url: string | null };
  /** The original. */
  source: string | null;
}

/** The picture as a page shows it, a site's own or the front page. */
export const photoOf = (name: string, picture: SitePicture): PlacePhoto => ({
  file: photoPath(plainFile(picture.file)),
  width: picture.width,
  height: picture.height - picture.top,
  shows: t('picture.heard', { name, credit: pictureAuthor(picture) }),
  credit: [pictureKind(picture), picture.year, pictureAuthor(picture)].filter((part) => part !== null).join(METADATA_SEPARATOR),
  licence: { text: pictureLicence(picture), url: picture.licenceUrl },
  source: picture.source,
});
