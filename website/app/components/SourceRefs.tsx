import { text } from '../text';

/** The small numbers after a text, each leading to its source at the foot of the page. */
export function SourceRefs({ numbers }: { numbers: readonly number[] }) {
  if (numbers.length === 0) return null;
  return (
    <span className="refs">
      {numbers.map((n) => (
        <a key={n} href={`#source-${n}`} aria-label={text.source(n)}>
          {n}
        </a>
      ))}
    </span>
  );
}
