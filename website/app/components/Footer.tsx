import { Link } from 'react-router';

import { text } from '../text';

/** Leads to the pages there are, as the header does. */
export function Footer() {
  return (
    <footer className="footer">
      <p>{text.credit}</p>
      <ul>
        <li><Link to="/about">{text.about}</Link></li>
        <li><Link to="/support">{text.contact}</Link></li>
        <li><Link to="/privacy">{text.privacy}</Link></li>
      </ul>
    </footer>
  );
}
