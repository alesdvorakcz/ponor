import { text } from '../text';

/** How many times somebody has dived at a place, after its name: the app's own mark (#181, board b181 strip 14, pick 13 A). */
export function DiveCount({ times }: { times: number }) {
  if (times === 0) return null;
  return (
    <span className="dive-count">
      <span aria-hidden="true">{times}</span>
      <span className="unseen">, {text.dives.times(times)}</span>
    </span>
  );
}
