import { data } from 'react-router';

import { UnknownPage } from '../components/UnknownPage';
import { text } from '../text';

/** Every address nobody has. */
export function loader() {
  return data(null, { status: 404 });
}

export const meta = () => [{ title: text.unknown.title }];

export default UnknownPage;
