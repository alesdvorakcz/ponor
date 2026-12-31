import { Link } from 'react-router';

import { appLinks } from '../appLinks';
import { text } from '../text';
import { Lens } from './Lens';

const Mark = () => (
  <svg className="mark" aria-hidden="true" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="2,5.4 5.5,3.6 9,5.4 12.5,3.6 16,5.4 19.5,3.9" strokeWidth="1.6" />
    <polyline points="5,4.6 7.8,17 11.6,17 14,11.4 18.4,11.4" strokeWidth="2" />
  </svg>
);

/**
 * A phone has the lens in place of the field, and the lists at the foot of the page. `search={false}` is
 * for a page with a search field of its own.
 */
export function Header({ search = true }: { search?: boolean }) {
  return (
    <header className="header">
      {/* Not a `Link`: the root is still the browser app's, and only ponor.app can say so. */}
      <a className="wordmark" href="/" aria-label={text.home}>
        <Mark />
        <span>PONOR</span>
      </a>
      <nav className="header-pages" aria-label={text.mainPages}>
        <Link to="/map">{text.map}</Link>
        <Link to="/regions">{text.regions}</Link>
        <Link to="/countries">{text.countries}</Link>
        <Link to="/about">{text.about}</Link>
      </nav>
      {search && (
        <form className="header-search" action="/search" role="search">
          <Lens />
          <input type="search" name="q" placeholder={text.find} aria-label={text.find} autoComplete="off" />
        </form>
      )}
      <a className="header-app" href={appLinks.home}>
        {text.openApp}
      </a>
      {search && (
        <Link className="header-lens" to="/search" aria-label={text.find}>
          <Lens />
        </Link>
      )}
    </header>
  );
}
