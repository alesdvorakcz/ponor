import { Link } from 'react-router';

import type { SitePageView } from '../sitePage';
import { text } from '../text';
import { NoticeCard } from './NoticeCard';

/** What a site is, at a glance: on the map of a laptop, and under the map of a phone. */
export function PlacePanel({ view }: { view: SitePageView }) {
  return (
    <div className="panel">
      <nav aria-label={text.where}>
        <ol className="crumbs">
          {view.crumbs.map((crumb) => (
            <li key={crumb.text}>{crumb.path === null ? crumb.text : <Link to={crumb.path}>{crumb.text}</Link>}</li>
          ))}
        </ol>
      </nav>
      <h1>{view.name}</h1>
      {view.depth !== null && (
        <p className="panel-depth">
          {view.depth.lead !== null && <span>{view.depth.lead} </span>}
          {view.depth.figure}
        </p>
      )}
      {view.lines.length > 0 && (
        <p className="panel-lines">
          {view.lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </p>
      )}
      {view.notices.map((notice) => (
        <NoticeCard key={notice.title} notice={notice} />
      ))}
      {view.logDive !== null && (
        <a className="button-primary" href={view.logDive}>
          {text.logDive}
        </a>
      )}
    </div>
  );
}
