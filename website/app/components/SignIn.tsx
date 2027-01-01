import { useLocation } from 'react-router';

import { appLinks } from '../appLinks';
import { text } from '../text';

/** The way to the app's sign-in form, the only one there is, which comes back to this page (#181, board b181 strip 15). */
export function SignIn({ className }: { className?: string }) {
  const { pathname, search } = useLocation();
  return (
    <a
      className={className}
      href={appLinks.signIn(pathname + search)}
      // Where a map stands is written behind the # as it is moved, past the router.
      onClick={({ currentTarget }) => (currentTarget.href = appLinks.signIn(window.location.pathname + window.location.search + window.location.hash))}
    >
      {text.signIn}
    </a>
  );
}
