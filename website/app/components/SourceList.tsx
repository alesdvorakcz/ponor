import type { SitePageView } from '../sitePage';
import { text } from '../text';

/** Drawn, because an iPhone would put an emoji in place of the letter ↗. */
const Leaves = () => (
  <svg className="leaves" aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 9.5 9.5 2.5M4.5 2.5h5v5" />
  </svg>
);

export function SourceList({ view }: { view: SitePageView }) {
  if (view.sources.length === 0) return null;
  return (
    <section className="sources">
      <h2>{view.headings.sources}</h2>
      <ol>
        {view.sources.map((source) => (
          <li key={source.n} id={`source-${source.n}`}>
            <span className="source-number">{source.n}</span>
            <div>
              {source.url === null ? (
                <span>{source.title}</span>
              ) : (
                <a href={source.url}>
                  {source.title} <Leaves />
                </a>
              )}
              {source.about !== null && <small>{source.about}</small>}
            </div>
          </li>
        ))}
      </ol>
      <p>
        {view.researched} {text.wrong} <a href={view.inApp}>{text.correct}</a>
      </p>
    </section>
  );
}
