import { Link } from 'react-router';

import { text } from '../text';

export interface Crumb {
  text: string;
  path: string | null;
}

/** Where a page is among the others. `className` tells a site's, whose first one a phone leaves out. */
export function Crumbs({ crumbs, className = 'crumbs' }: { crumbs: readonly Crumb[]; className?: string }) {
  return (
    <nav aria-label={text.where}>
      <ol className={className}>
        {crumbs.map((crumb) => (
          <li key={crumb.text}>{crumb.path === null ? crumb.text : <Link to={crumb.path}>{crumb.text}</Link>}</li>
        ))}
      </ol>
    </nav>
  );
}
