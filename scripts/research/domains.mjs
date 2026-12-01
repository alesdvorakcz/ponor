// Who published a page. Counting sources by publisher (not by URL) is what keeps two pages of one
// website from passing for two independent confirmations.
import { readFileSync } from 'node:fs';

const SUFFIX_2 = /^(co|com|org|net|gov|ac|edu|or|ne)\.[a-z]{2}$/;

export function loadDomainLists() {
  const { blocked, directory } = JSON.parse(
    readFileSync(new URL('./domains.json', import.meta.url), 'utf8'),
  );
  return { blocked, directory };
}

function hostOf(url) {
  return new URL(url).hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
}

export function siteOf(url) {
  const labels = hostOf(url).split('.');
  if (labels.length <= 2) return labels.join('.');
  const take = SUFFIX_2.test(labels.slice(-2).join('.')) ? 3 : 2;
  return labels.slice(-take).join('.');
}

export function isListed(url, domains) {
  const host = hostOf(url);
  return domains.some((d) => host === d || host.endsWith('.' + d));
}

// The researcher labels sources itself; a directory is never trusted to be anything else.
export function kindOf(url, declared, lists) {
  return isListed(url, lists.directory) ? 'directory' : declared;
}

// Who stands behind a checked source: the site the reader actually ended on (a redirect can lead
// anywhere), so the publishing rule and the value picker count the same publishers.
export function publisherOf(source) {
  return source.kind === 'osm' ? 'openstreetmap.org' : siteOf(source.final_url ?? source.url);
}
