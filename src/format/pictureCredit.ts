import { PUBLIC_DOMAIN, type SitePicture } from '../domain/sitePictures';
import { t, type TranslationKey } from '../i18n';
import { METADATA_SEPARATOR } from './display';

/** The kinds a page says. A photo is what anybody would think, and a word of a later build would say nothing. */
const SAID_KINDS = ['painting', 'drawing', 'print', 'model', 'replica', 'bell', 'lake', 'area'] as const;

/** What a picture shows, when that is not the ship or the place itself: *Model of the ship*. Null for a photo. */
export function pictureKind({ kind }: SitePicture): string | null {
  const said = SAID_KINDS.find((one) => one === kind);
  return said === undefined ? null : t(`picture.kind.${said}` as TranslationKey);
}

export const pictureAuthor = ({ author }: SitePicture): string => author ?? t('picture.unknownAuthor');

/** A licence is a name and the same in every language, but for the public domain, which is none. */
export const pictureLicence = ({ licence }: SitePicture): string => (licence === PUBLIC_DOMAIN ? t('picture.publicDomain') : licence);

/** The line under a picture, as a museum's label: *Model of the ship · 2007 · Peripitus · CC BY-SA 4.0*. */
export function pictureCredit(picture: SitePicture): string {
  return [pictureKind(picture), picture.year === null ? null : String(picture.year), pictureAuthor(picture), pictureLicence(picture)]
    .filter((part) => part !== null)
    .join(METADATA_SEPARATOR);
}
