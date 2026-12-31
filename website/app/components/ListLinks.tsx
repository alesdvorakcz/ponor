import { Link } from 'react-router';

import type { ListLink } from '../listPage';

/** Regions or countries one under another, with how many sites each has. */
export function ListLinks({ links }: { links: readonly ListLink[] }) {
  return (
    <ul className="list-links">
      {links.map(({ name, path, count }) => {
        const said = (
          <>
            <span>{name}</span>
            <span className="figure">{count}</span>
          </>
        );
        // Two regions could share a name, and then they share a page.
        return <li key={`${name} ${count}`}>{path === null ? <span className="list-link">{said}</span> : <Link className="list-link" to={path}>{said}</Link>}</li>;
      })}
    </ul>
  );
}
