import { Link } from 'react-router';

import { appLinks } from '../appLinks';
import { text } from '../text';

/**
 * The front page's closing band (board b181, 4 B): where the others show three dives, this one shows the
 * app, for whoever has come to see what Ponor is.
 */
export function AppBand() {
  const { title, text: about, start } = text.band;
  return (
    <section className="band band-app on-dark">
      <div className="band-words">
        <h2>{title}</h2>
        <p>{about}</p>
        <div className="band-ways">
          <a className="button-primary" href={appLinks.home}>
            {start}
          </a>
          <Link to="/about">{text.about}</Link>
        </div>
      </div>
    </section>
  );
}
