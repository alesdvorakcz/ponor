import { Link } from 'react-router';

import { appLinks } from '../appLinks';
import { text } from '../text';

const Mark = () => (
  <svg className="mark" aria-hidden="true" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="2,5.4 5.5,3.6 9,5.4 12.5,3.6 16,5.4 19.5,3.9" strokeWidth="1.6" />
    <polyline points="5,4.6 7.8,17 11.6,17 14,11.4 18.4,11.4" strokeWidth="2" />
  </svg>
);

/**
 * Leads to the pages there are. The map, the regions, the countries and the search join them with their
 * own pages (board b181).
 */
export function Header() {
  return (
    <header className="header">
      {/* Not a `Link`: the root is still the browser app's, and only ponor.app can say so. */}
      <a className="wordmark" href="/" aria-label={text.home}>
        <Mark />
        <span>PONOR</span>
      </a>
      <nav className="header-pages" aria-label={text.mainPages}>
        <Link to="/about">{text.about}</Link>
      </nav>
      <a className="header-app" href={appLinks.home}>
        {text.openApp}
      </a>
    </header>
  );
}
