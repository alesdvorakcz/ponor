import type { MetaDescriptor } from 'react-router';

import { ORIGIN } from './origin';
import share from './pictures/share.png?url';
import { text } from './text';
import type { TextPageInfo } from './textPages';

/** What a browser, a search engine and a shared link are told of a page. `address` is its one right one, whole. */
export const headTags = ({ title, summary, address, picture = { path: share, shows: text.shared } }: { title: string; summary: string; address: string; picture?: { path: string; shows: string } }): MetaDescriptor[] => [
  { title },
  { name: 'description', content: summary },
  { property: 'og:title', content: title },
  { property: 'og:description', content: summary },
  { property: 'og:url', content: address },
  // A site has its own (scripts/drawPictures.mjs), and every other page the website's.
  { property: 'og:image', content: ORIGIN + picture.path },
  { property: 'og:image:width', content: '1200' },
  { property: 'og:image:height', content: '630' },
  { property: 'og:image:alt', content: picture.shows },
  { name: 'twitter:card', content: 'summary_large_image' },
  { tagName: 'link', rel: 'canonical', href: address },
];

/** The way to a page, told to a search engine as the page tells it to a reader. */
export const breadcrumbs = (steps: readonly { text: string; path: string | null }[], here: { text: string; address: string }): object => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [...steps.flatMap(({ text, path }) => (path === null ? [] : [{ name: text, item: ORIGIN + path }])), { name: here.text, item: here.address }].map(
    (step, at) => ({ '@type': 'ListItem', position: at + 1, ...step }),
  ),
});

/** For a page that only says again what others say. */
export const noindex: MetaDescriptor = { name: 'robots', content: 'noindex' };

export const headOfList = (view: { title: string; summary: string; address: string; structured: object[]; repeats?: boolean }): MetaDescriptor[] => [
  ...headTags(view),
  ...(view.repeats ? [noindex] : []),
  ...view.structured.map((one) => ({ 'script:ld+json': one as Record<string, string> })),
];

export function headOf({ title, summary, path, lang, other }: TextPageInfo): MetaDescriptor[] {
  const languages = other === undefined ? [] : [{ lang, path }, other].sort((a, b) => Number(b.lang === 'en') - Number(a.lang === 'en'));
  return [
    ...headTags({ title: `${title} · Ponor`, summary, address: ORIGIN + path }),
    ...languages.map((one) => ({ tagName: 'link' as const, rel: 'alternate', hrefLang: one.lang, href: ORIGIN + one.path })),
  ];
}
