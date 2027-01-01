import type { SitePageView } from '../sitePage';
import { text } from '../text';
import { Crumbs } from './Crumbs';
import { NoticeCard } from './NoticeCard';
import { DivedLine } from './YourDives';

/** What a site is, at a glance: on the map of a laptop, and under the map of a phone. */
export function PlacePanel({ view }: { view: SitePageView }) {
  return (
    <div className="panel">
      <Crumbs crumbs={view.crumbs} className="crumbs crumbs-of-site" />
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
      <DivedLine key={view.path} place={view} />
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
