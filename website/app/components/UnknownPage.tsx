import { Link } from 'react-router';

import { text } from '../text';
import { StatePage } from './StatePage';

/** Nothing has ever been at this address, as far as we know. */
export function UnknownPage() {
  return (
    <StatePage title={text.unknown.title} text={text.unknown.text}>
      <Link className="button-outline" to="/map">
        {text.find}
      </Link>
    </StatePage>
  );
}
