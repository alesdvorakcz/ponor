// The list of places' own pictures (#267), and what may be in it. `pictures.json` is written by hand: which
// picture, of which places, whose it is. Only `made` and `was` in it are `make.mjs`'s.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const LIST = fileURLToPath(new URL('pictures.json', import.meta.url));
export const FILES = fileURLToPath(new URL('../../website/public/photos/', import.meta.url));

/** What a picture shows, when a page has to say so. The app and the website translate them (§10: others pass). */
export const KINDS = ['photo', 'painting', 'drawing', 'print', 'model', 'replica', 'bell', 'lake', 'area'];

/** Licences that allow this project what it does with a picture, each but the first with its text's address. */
const LICENCES = [
  [/^public_domain$/, () => undefined],
  [/^CC0$/, () => 'https://creativecommons.org/publicdomain/zero/1.0/'],
  [/^CC BY(-SA)? (\d\.\d)(?: ([a-z]{2}))?$/, ([, alike, version, country]) =>
    `https://creativecommons.org/licenses/by${alike === undefined ? '' : '-sa'}/${version}/${country === undefined ? '' : `${country}/`}`],
];
/** The address of a licence's text, undefined for the public domain and null for a licence this list may not have. */
export const licenceUrl = (licence) => {
  for (const [shape, url] of LICENCES) {
    const found = shape.exec(licence ?? '');
    if (found !== null) return url(found);
  }
  return null;
};

/** The picture without the blurred top, beside its file: `yongala-3f2a1b4c-plain.webp` (`plainFile`, src/domain/sitePictures.ts). */
export const plainOf = (file) => file.replace(/\.webp$/, '-plain.webp');

/** Which picture an entry is of: a file on Wikimedia Commons by its name, or one elsewhere by its address. */
export const pictureOf = ({ commons, original }) => commons ?? original;

/** The page a picture was taken from, on Wikimedia Commons or elsewhere. */
export const sourceOf = ({ commons, page }) =>
  commons === undefined ? page : `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(commons.replaceAll(' ', '_')).replaceAll('%2C', ',')}`;

export const readList = (path = LIST) => JSON.parse(readFileSync(path, 'utf8'));

/** Every fault of the list, as sentences. `isFile` says whether a made file is there. */
export function faultsOf(list, isFile) {
  const faults = [];
  const placed = new Map();
  const slugs = new Set();
  for (const [at, one] of list.entries()) {
    const name = one.slug ?? `picture ${at + 1}`;
    const say = (fault) => faults.push(`${name}: ${fault}`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(one.slug ?? '')) say('its slug is not lower-case words with hyphens');
    if (slugs.has(one.slug)) say('another picture has the same slug');
    slugs.add(one.slug);
    const elsewhere = [one.page, one.original].filter((address) => typeof address === 'string' && address.startsWith('https://')).length;
    if (one.commons !== undefined && elsewhere > 0) say('it is on Commons and elsewhere, and only one can be its source');
    else if (elsewhere < 2 && (typeof one.commons !== 'string' || one.commons === '')) say('no file on Commons, and no page and original elsewhere');
    if (!Array.isArray(one.places) || one.places.length === 0) say('no place');
    for (const place of one.places ?? []) {
      if (!/^(osm:(node|way|relation)\/\d+|site:[0-9a-f-]{36})$/.test(place)) say(`${place} is no source key of a place`);
      if (placed.has(place)) say(`${place} has ${placed.get(place)} already`);
      placed.set(place, name);
    }
    if (!KINDS.includes(one.kind)) say(`${one.kind} is no kind`);
    if (one.year !== undefined && !(Number.isInteger(one.year) && one.year >= 1800 && one.year <= 2100)) say(`${one.year} is no year`);
    if (one.edges !== undefined && !(Array.isArray(one.edges) && one.edges.length === 4 && one.edges.every((edge) => edge >= 0 && edge < 30))) say('its edges are not four per cents under 30');
    const url = licenceUrl(one.licence);
    if (url === null) say(`its licence, ${one.licence}, is not one we may use`);
    else if (one.licence !== 'public_domain' && one.licence !== 'CC0' && !one.author) say('its licence asks for the author, and none is named');
    if (one.made === undefined) say('no file was made of it (make.mjs)');
    // Or the picture before it would stand under this one's author and licence.
    else if (one.made.of !== pictureOf(one)) say('its file was made of another picture (make.mjs)');
    else for (const file of [one.made.file, plainOf(one.made.file)]) if (!isFile(file)) say(`${file} is not in website/public/photos`);
  }
  return faults;
}
