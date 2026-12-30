import { useLocation } from 'react-router';

import { text } from '../text';
import { StatePage } from './StatePage';

/** The catalogue does not answer, or something of ours broke. *Try again* asks for the whole page anew. */
export function UnavailablePage() {
  const { pathname, search } = useLocation();
  return (
    <StatePage title={text.unavailable.title} text={text.unavailable.text}>
      <a className="button-outline" href={pathname + search}>
        {text.unavailable.again}
      </a>
    </StatePage>
  );
}
