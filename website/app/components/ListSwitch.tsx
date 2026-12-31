import { Link } from 'react-router';

import type { ListSwitch as Lists } from '../listPage';
import { text } from '../text';

/** From a country's dive sites to its dive centres and back (#181, board b181 strip 11 A). */
export function ListSwitch({ lists }: { lists: Lists | null }) {
  if (lists === null) return null;
  const way = (which: 'sites' | 'centres', word: string) => (
    <Link to={lists[which].path} aria-current={lists.shown === which ? 'page' : undefined}>
      {word} <span className="figure">{lists[which].count}</span>
    </Link>
  );
  return (
    <nav className="switch" aria-label={text.lists.which}>
      {way('sites', text.allSites)} {way('centres', text.centre.all)}
    </nav>
  );
}
