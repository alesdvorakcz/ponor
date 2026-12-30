import type { MetaDescriptor } from 'react-router';

import { ORIGIN } from './origin';
import type { TextPageInfo } from './textPages';

/** What a browser, a search engine and a shared link are told of a page. `address` is its one right one, whole. */
export const headTags = ({ title, summary, address }: { title: string; summary: string; address: string }): MetaDescriptor[] => [
  { title },
  { name: 'description', content: summary },
  { property: 'og:title', content: title },
  { property: 'og:description', content: summary },
  { property: 'og:url', content: address },
  { tagName: 'link', rel: 'canonical', href: address },
];

export function headOf({ title, summary, path, lang, other }: TextPageInfo): MetaDescriptor[] {
  const languages = other === undefined ? [] : [{ lang, path }, other].sort((a, b) => Number(b.lang === 'en') - Number(a.lang === 'en'));
  return [
    ...headTags({ title: `${title} · Ponor`, summary, address: ORIGIN + path }),
    ...languages.map((one) => ({ tagName: 'link' as const, rel: 'alternate', hrefLang: one.lang, href: ORIGIN + one.path })),
  ];
}
