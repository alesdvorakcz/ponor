import { Link } from 'react-router';

import { text } from '../text';

/** On a phone it leads to the lists too, which its header has no room for. */
export function Footer() {
  return (
    <footer className="footer">
      <p>{text.credit}</p>
      <ul>
        <li className="phone-only"><Link to="/map">{text.map}</Link></li>
        <li className="phone-only"><Link to="/regions">{text.regions}</Link></li>
        <li className="phone-only"><Link to="/countries">{text.countries}</Link></li>
        <li><Link to="/about">{text.about}</Link></li>
        <li><Link to="/support">{text.contact}</Link></li>
        <li><Link to="/privacy">{text.privacy}</Link></li>
      </ul>
    </footer>
  );
}
