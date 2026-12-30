// Who published a page. Counting sources by publisher (not by URL) is what keeps two pages of one
// website from passing for two independent confirmations.
import { readFileSync } from 'node:fs';

import { getDomain } from 'tldts';

const SUFFIX_2 = /^(co|com|org|net|gov|ac|edu|or|ne)\.[a-z]{2}$/;

// The reader's refusals that say a whole website is closed to us, whatever page is asked for (#133):
// its robots.txt refuses us or cannot be had, a bot wall answers, or its pages hold no text.
export const FIXED_REASONS = ['robots', 'bot-protection', 'robots-unavailable', 'no-text'];

export function loadDomainLists() {
  const { blocked, directory, social = [], shared = [], closed = {} } = JSON.parse(
    readFileSync(new URL('./domains.json', import.meta.url), 'utf8'),
  );
  return { blocked, directory, social, shared, closed };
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

// How many folders of a URL's path name the customer on a shared host of our list, or null when its host is
// none. The list holds what the public suffix list lacks. An entry is a domain (`wixsite.com`), one of any ending (`blogspot.*`), or either with a `/*` for each
// folder (`sites.google.com/*/*`).
function sharedFolders(url, shared) {
  const host = hostOf(url);
  return hostsOf(shared ?? []).find(({ isIts }) => isIts(host))?.folders ?? null;
}

// Each list read once: a page may hold a million links to ask about.
const readLists = new WeakMap();
function hostsOf(shared) {
  if (!readLists.has(shared)) {
    readLists.set(shared, shared.map((entry) => {
      const [domain, ...folders] = entry.split('/');
      const pattern = domain.endsWith('.*') ? new RegExp(`(?:^|\\.)${domain.slice(0, -2)}(?:\\.[a-z]{2,}){1,2}$`) : null;
      return { folders: folders.length, isIts: (host) => (pattern ? pattern.test(host) : host === domain || host.endsWith(`.${domain}`)) };
    }));
  }
  return readLists.get(shared);
}

/**
 * Whose website a URL is on (#235): its registered domain, so a shop's subdomain is the shop's; on a host
 * that gives each customer a subdomain or a folder, that customer's alone. The public suffix list knows the
 * countries' endings (`asso.fr`, `in.th`) and many such hosts (`wixsite.com`, `myshopify.com`). It comes with
 * jest-expo, not as a package of ours, so a run without it stops at the preflight. `siteOf` counts the
 * publishers of a site's facts and stays as it is.
 */
export function tenantOf(url, shared) {
  const folders = sharedFolders(url, shared);
  if (folders === null) return getDomain(hostOf(url), { allowPrivateDomains: true }) ?? hostOf(url);
  return [hostOf(url), ...new URL(url).pathname.split('/').filter(Boolean).slice(0, folders)].join('/');
}

/** Where the website of a URL starts. */
export function homeOf(url, shared) {
  const { origin, pathname } = new URL(url);
  return `${origin}/${pathname.split('/').filter(Boolean).slice(0, sharedFolders(url, shared) ?? 0).join('/')}`;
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
