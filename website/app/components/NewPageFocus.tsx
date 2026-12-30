import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/**
 * A click inside the website puts another page in place of this one without a browser loading it, and a
 * screen reader would say nothing. The new page's heading takes the focus, so it is read out and the
 * keyboard goes on from there. Nothing moves on the screen: where the page stands is `ScrollRestoration`'s.
 */
export function NewPageFocus() {
  const { pathname } = useLocation();
  const told = useRef(pathname);
  useEffect(() => {
    if (told.current === pathname) return;
    told.current = pathname;
    const heading = document.querySelector('h1');
    if (heading === null) return;
    heading.tabIndex = -1;
    // On the way back it may be the one that has it, with other words in it by now.
    heading.blur();
    heading.focus({ preventScroll: true });
  }, [pathname]);
  return null;
}
