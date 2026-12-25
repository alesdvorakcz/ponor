import { data } from 'react-router';

/** Every address nobody has. */
export function loader() {
  return data(null, { status: 404 });
}

/** The page is task 6 of the plan. */
export default function UnknownPage() {
  return <h1>none</h1>;
}
