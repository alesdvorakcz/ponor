import { foldForMatching } from '@app/domain/search';
import { countryName } from '@app/format/display';

export { endFromParam, placeEnd } from './placeEnd';

const LONGEST_SLUG = 80;

/** Letters that are not a plain letter with a mark, so taking marks off (`foldForMatching`) leaves them. */
const WRITTEN_OUT: Readonly<Record<string, string>> = {
  ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i',
};

/**
 * A name as an address writes it: lower case, no accents, hyphens for everything between words. An
 * apostrophe is inside a word, so *Shark’s Bay* is `sharks-bay`. A name with nothing Latin in it gives
 * `''`, and the address is then the end alone.
 */
export function slugOf(name: string | null): string {
  return foldForMatching(name ?? '')
    .replace(/[øłđðþßæœı]/g, (letter) => WRITTEN_OUT[letter] ?? '')
    .replace(/['’ʼ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, LONGEST_SLUG)
    .replace(/-$/, '');
}

/** The one right address of a site. */
export function sitePath(place: { end: string; name: string | null }): string {
  const slug = slugOf(place.name);
  return `/site/${slug === '' ? '' : `${slug}-`}${place.end}`;
}

/** A site's own picture for a shared link: a file, which `scripts/drawPictures.mjs` draws. */
export const picturePath = (end: string): string => `/pictures/${end}.png`;

/** A place's own picture (#267), as the app asks for it too. */
export const photoPath = (file: string): string => `/photos/${file}`;

/** The one right address of a dive centre. */
export function centrePath(place: { end: string; name: string | null }): string {
  return sitePath(place).replace('/site/', '/centre/');
}

const listPath = (list: string, name: string | null): string | null => {
  const slug = slugOf(name);
  return slug === '' ? null : `/${list}/${slug}`;
};

/** A region's list. Null for a name that leaves an address nothing to be found by. */
export const regionPath = (name: string): string | null => listPath('region', name);

/** A country's dive centres, a page beside its sites. */
export const centresPath = (country: string): string => `${country}/centres`;

/** A country's list, by its English name; null for a code nobody knows. */
export const countryPath = (code: string): string | null => listPath('country', countryName(code));
