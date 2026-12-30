/** A page of words: what it is called, where it is and what language it is in. */
export interface TextPageInfo {
  path: string;
  lang: 'en' | 'cs';
  title: string;
  /** The few words under the title in a search. */
  summary: string;
  /** The same page in the other language, and that language's own name. */
  other?: { path: string; lang: 'en' | 'cs'; name: string };
}

/**
 * **The pages of words** (#15). The website is in English. *Contact* and *Privacy* are in Czech too, the
 * app's other language: whoever's data it is has to be able to read what happens to it. What the pages
 * say is the owner's (approved 2026-12-30) and stands in their routes; a change of what the app keeps,
 * sends or deletes changes *Privacy* in both languages, and the day at its top.
 */
export const textPages = {
  about: {
    path: '/about',
    lang: 'en',
    title: 'What is Ponor',
    summary: 'A free dive log that works without a signal, and a map of dive sites with their sources: what it does, where the sites come from and who makes it.',
  },
  contact: {
    en: {
      path: '/support',
      lang: 'en',
      title: 'Contact',
      summary: 'Where to write, and what you can do yourself: choose a new password, export your data, delete your account or correct a dive site.',
      other: { path: '/cs/support', lang: 'cs', name: 'Česky' },
    },
    cs: {
      path: '/cs/support',
      lang: 'cs',
      title: 'Kontakt',
      summary: 'Kam napsat a co zvládnete sami: nastavit nové heslo, vyexportovat data, smazat účet nebo opravit lokalitu.',
      other: { path: '/support', lang: 'en', name: 'English' },
    },
  },
  privacy: {
    en: {
      path: '/privacy',
      lang: 'en',
      title: 'Privacy',
      summary: 'What Ponor keeps about you and why, who helps to run it, how long it stays, and how to export it or delete it.',
      other: { path: '/cs/privacy', lang: 'cs', name: 'Česky' },
    },
    cs: {
      path: '/cs/privacy',
      lang: 'cs',
      title: 'Soukromí',
      summary: 'Co o vás Ponor uchovává a proč, kdo pomáhá s provozem, jak dlouho údaje zůstávají a jak je vyexportovat nebo smazat.',
      other: { path: '/privacy', lang: 'en', name: 'English' },
    },
  },
} as const satisfies Record<string, TextPageInfo | Record<'en' | 'cs', TextPageInfo>>;
