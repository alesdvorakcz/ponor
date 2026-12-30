// Who published a page. Counting sources by publisher (not by URL) is what keeps two pages of one
// website from passing for two independent confirmations.
import { readFileSync } from 'node:fs';

const SUFFIX_2 = /^(co|com|org|net|gov|ac|edu|or|ne)\.[a-z]{2}$/;

// The reader's refusals that say a whole website is closed to us, whatever page is asked for (#133):
// its robots.txt refuses us or cannot be had, a bot wall answers, or its pages hold no text.
export const FIXED_REASONS = ['robots', 'bot-protection', 'robots-unavailable', 'no-text'];

export function loadDomainLists() {
  const { blocked, directory, social = [], closed = {} } = JSON.parse(
    readFileSync(new URL('./domains.json', import.meta.url), 'utf8'),
  );
  return { blocked, directory, social, closed };
}

// The host a URL names, in lower case and without its www.
export function hostOf(url) {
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

// The closed domain a URL falls under, the longest listed one first, or null (#133). A closed
// domain refused every page for a fixed reason; it is a fact about today, not a rule like blocked.
export function closedDomain(url, closed) {
  const host = hostOf(url);
  const hits = Object.keys(closed ?? {}).filter((d) => host === d || host.endsWith('.' + d));
  return hits.length ? hits.reduce((a, b) => (b.length > a.length ? b : a)) : null;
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
