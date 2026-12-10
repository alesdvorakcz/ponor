import { Redirect } from 'expo-router';

/**
 * The phone has no admin area (#56): the admin works at a desk, in the browser. A route needs
 * its plain file beside the `.web.tsx` one (expo-router refuses a platform-only route), and
 * on a device this is the one that loads — straight back to the logbook.
 */
export default function AdminOnThePhone() {
  return <Redirect href="/" />;
}
