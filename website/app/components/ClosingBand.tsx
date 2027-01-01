import { appLinks } from '../appLinks';
import { text } from '../text';
import { SignIn } from './SignIn';

/** Where the website mentions Ponor: once, after everything a visitor came for (board b181, 2 A). Nobody signed in needs it. */
export function ClosingBand() {
  const { title, text: about, start, dives } = text.band;
  return (
    <section className="band on-dark guest-only">
      <div className="band-words">
        <h2>{title}</h2>
        <p>{about}</p>
        <a className="button-primary" href={appLinks.home}>
          {start}
        </a>
        <p className="band-sign-in phone-only">
          {text.band.already}
          <SignIn />
        </p>
      </div>
      <ul className="band-dives">
        {dives.map((dive) => (
          <li key={dive.about}>
            <div>
              <strong>{dive.name}</strong>
              <span>{dive.about}</span>
            </div>
            <span className={`band-depth depth-${dive.band}`}>{dive.depth}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
