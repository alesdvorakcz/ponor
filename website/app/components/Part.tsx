import { useEffect, useRef } from 'react';

import type { RegionsView } from '../listPage';
import { ListLinks } from './ListLinks';

const WIDE = '(min-width: 900px)';

/**
 * A part of the world and its regions. On a phone it opens under its name, so that the page is eight rows
 * and not eighty-four; it is a `<details>`, which does that without a script. A laptop has room for all of
 * them: the style sheet shows what is closed, and the script opens it, so that a screen reader is not told
 * that it is.
 */
export function Part({ part }: { part: RegionsView['parts'][number] }) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const wide = window.matchMedia(WIDE);
    const open = () => {
      if (wide.matches && details.current !== null) details.current.open = true;
    };
    open();
    wide.addEventListener('change', open);
    return () => wide.removeEventListener('change', open);
  }, []);
  return (
    <details className="part" ref={details}>
      <summary>
        <h2>{part.name}</h2>
        <span className="part-figures">
          <span className="phone-only">{part.count} · </span>
          {part.sites}
        </span>
      </summary>
      <ListLinks links={part.regions} />
    </details>
  );
}
