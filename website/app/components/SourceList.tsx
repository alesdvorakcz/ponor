import type { SitePageView } from '../sitePage';
import { text } from '../text';
import { Leaves } from './Leaves';

/**
 * Where the page's words come from, and where to say that one is wrong. A site nobody has researched has
 * no sources, and still something that can be wrong. The one known by its position alone asks for more
 * than that already, in a sentence of its own.
 */
export function SourceList({ view }: { view: SitePageView }) {
  if (view.sources.length === 0) {
    return view.onlyPlace ? null : (
      <p className="correction">
        {text.wrong} <a href={view.inApp}>{text.correct}</a>
      </p>
    );
  }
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
