import { text } from '../text';
import { StatePage } from './StatePage';

/** Nothing has ever been at this address, as far as we know. */
export function UnknownPage() {
  return (
    <StatePage title={text.unknown.title} text={text.unknown.text}>
      {/* Not a `Link`: until the website has a map, ponor.app answers with the app's. */}
      <a className="button-outline" href="/map">
        {text.find}
      </a>
    </StatePage>
  );
}
