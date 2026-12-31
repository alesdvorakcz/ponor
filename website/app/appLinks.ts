/**
 * **Every link from the website into the app** (#181), made here and nowhere else. The browser app is
 * at `/app` on the same address (#229), and these are its own routes (`src/app`).
 */
export const appLinks = {
  home: '/app/',
  site: (id: string): string => `/app/site/${id}`,
  centre: (id: string): string => `/app/center/${id}`,
  /** A new dive with the site filled in (#157). */
  logDive: (id: string): string => `/app/dive/new?site=${id}`,
};
