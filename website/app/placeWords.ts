import { listMark } from '@app/domain/sitePage';
import { wordsOf } from '@app/domain/words';
import { countryName, formatMarkWord, formatPlaceToken, formatSiteRange, isDisplayableDepth, unnamedSite } from '@app/format/display';

import { sitePath } from './address';
import type { ListedSite } from './catalogueLists';
import { joined, listed, orNull, SEPARATOR } from './joined';
import { text } from './text';

/** How a site is put in words wherever it is one of several: in a list, near another one, on a map. */

export const named = (name: string | null): string => name?.trim() || unnamedSite();

/** A depth with one end known says which: *to 15 m*. */
export interface Depth {
  lead: string | null;
  figure: string;
}

export const depthOf = (min: number | null, max: number | null): Depth | null => {
  const figure = formatSiteRange(min, max, 'depth', 'metric');
  if (figure === null) return null;
  if (!isDisplayableDepth(min)) return { lead: text.to, figure };
  return { lead: isDisplayableDepth(max) ? null : text.from, figure };
};
export const depthText = (depth: Depth | null): string | null => (depth === null ? null : joined([depth.lead, depth.figure], ' '));

/** One line of a list: every word of it, so that the browser is handed words and no rules. */
export interface PlaceLine {
  path: string;
  name: string;
  about: string | null;
  depth: string | null;
  /** What stands at the end, after the depth: how far it is. */
  end: string | null;
}

/** What a list has said already: under *Not confirmed yet* no row says it again. */
interface Said {
  unconfirmed?: boolean;
}

export function placeLine(
  site: Pick<ListedSite, 'end' | 'name' | 'siteTypes' | 'minDepthM' | 'maxDepthM' | 'research' | 'notice'>,
  where: string | null = null,
  end: string | null = null,
  said: Said = {},
): PlaceLine {
  const mark = listMark(site);
  return {
    path: sitePath(site),
    name: named(site.name),
    about: orNull(
      joined(
        [
          listed(wordsOf(site.siteTypes).map((kind) => formatPlaceToken('siteTypes', kind))),
          where,
          mark === null || (mark === 'unclear' && said.unconfirmed) ? null : formatMarkWord(mark),
        ],
        SEPARATOR,
      ),
    ),
    depth: depthText(depthOf(site.minDepthM, site.maxDepthM)),
    end,
  };
}

export const countryOf = (site: Pick<ListedSite, 'country'>): string | null => (site.country === null ? null : countryName(site.country));
