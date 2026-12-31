import type { Fact } from '../sitePage';

/** To a page anybody could have named: no word for it to a search engine, and no way back into this one. */
export const OUTSIDE = 'nofollow noopener';

export function FactList({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className="facts">
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>
            <span className={fact.figure ? 'figure' : undefined}>
              {fact.href === undefined ? fact.value : <a href={fact.href} rel={OUTSIDE}>{fact.value}</a>}
            </span>
            {fact.under.map((line) => (
              <small key={line}>{line}</small>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}
