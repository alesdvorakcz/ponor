import { data, redirect } from 'react-router';

import { CatalogueUnavailable } from './catalogue';

/** An address nobody has. */
export const nobody = () => data({ kind: 'none' as const }, { status: 404 });

/** The one right address of what was asked for: for good, so that a search engine moves to it. */
export const ledTo = (address: string) => redirect(address, 301);

/**
 * What a page's loader answers, or *can't be read right now* when the catalogue gives it nothing to
 * show. Whatever else went wrong is ours, and goes on to React Router.
 */
export async function answered<T>(asking: () => Promise<T>) {
  try {
    return await asking();
  } catch (error) {
    if (!(error instanceof CatalogueUnavailable)) throw error;
    console.error(String(error));
    return data({ kind: 'unavailable' as const }, { status: 503 });
  }
}
