import { Link } from 'react-router';

import { appLinks } from '../appLinks';
import { text } from '../text';
import { Lens } from './Lens';
import { SearchField } from './SearchField';
import { SignIn } from './SignIn';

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
      {/* Not a `Link`: when the root is given back to the app (`scripts/keepApp.mjs`), only a whole new page
          finds it there. */}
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
      {search && <SearchField />}
      {/* A phone has no room for it here: it is in the band at the end of the page. */}
      <SignIn className="header-sign-in guest-only" />
      <a className="header-app" href={appLinks.home}>
        <span className="guest-only">{text.openApp}</span>
        <span className="signed-in-only">{text.yourLogbook}</span>
      </a>
      {search && (
        <Link className="header-lens" to="/search" aria-label={text.find}>
          <Lens />
        </Link>
      )}
    </header>
  );
}
