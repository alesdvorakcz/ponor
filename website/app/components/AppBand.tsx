import { Link } from 'react-router';

import { appLinks } from '../appLinks';
import dive from '../pictures/app-dive.png?url';
import dives from '../pictures/app-dives.png?url';
import { text } from '../text';
import { SignIn } from './SignIn';

/**
 * The front page's closing band (board b181, 4 B): where the others show three dives, this one shows the
 * app, for whoever has come to see what Ponor is. The pictures are photographs of it, with dives nobody made.
 */
export function AppBand() {
  const { title, text: about, start, screens } = text.band;
  return (
    <section className="band band-app on-dark guest-only">
      <div className="band-words">
        <h2>{title}</h2>
        <p>{about}</p>
        <div className="band-ways">
          <a className="button-primary" href={appLinks.home}>
            {start}
          </a>
          <Link to="/about">{text.about}</Link>
        </div>
        <p className="band-sign-in phone-only">
          {text.band.already}
          <SignIn />
        </p>
      </div>
      <div className="band-screens">
        <img src={dives} width="524" height="904" alt={screens.dives} loading="lazy" />
        <img src={dive} width="524" height="904" alt={screens.dive} loading="lazy" />
      </div>
    </section>
  );
}
