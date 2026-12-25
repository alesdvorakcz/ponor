import { Link } from 'react-router';

import { appLinks } from '../appLinks';
import { text } from '../text';

const Mark = () => (
  <svg className="mark" aria-hidden="true" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="2,5.4 5.5,3.6 9,5.4 12.5,3.6 16,5.4 19.5,3.9" strokeWidth="1.6" />
    <polyline points="5,4.6 7.8,17 11.6,17 14,11.4 18.4,11.4" strokeWidth="2" />
  </svg>
);

const Lens = () => (
  <svg className="lens" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
    <circle cx="8.5" cy="8.5" r="5.5" />
    <path d="M12.7 12.7 17 17" />
  </svg>
);

/** A phone has the lens in place of the field, and the lists at the foot of the page. */
export function Header() {
  return (
    <header className="header">
      <Link className="wordmark" to="/" aria-label={text.home}>
        <Mark />
        <span>PONOR</span>
      </Link>
      <nav className="header-pages" aria-label={text.mainPages}>
        <Link to="/map">{text.map}</Link>
        <Link to="/regions">{text.regions}</Link>
        <Link to="/countries">{text.countries}</Link>
        <Link to="/about">{text.about}</Link>
      </nav>
      <form className="header-search" action="/search" role="search">
        <Lens />
        <input type="search" name="q" placeholder={text.find} aria-label={text.find} autoComplete="off" />
      </form>
      <a className="header-app" href={appLinks.home}>
        {text.openApp}
      </a>
      <Link className="header-lens" to="/search" aria-label={text.find}>
        <Lens />
      </Link>
    </header>
  );
}
