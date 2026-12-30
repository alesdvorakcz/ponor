import type { SitePageView } from '../sitePage';
import { SourceRefs } from './SourceRefs';

export function NoticeCard({ notice }: { notice: SitePageView['notices'][number] }) {
  return (
    <div className="notice">
      <strong>{notice.title}</strong>
      {notice.text !== null && (
        <p>
          {notice.text}
          <SourceRefs numbers={notice.sources} />
        </p>
      )}
    </div>
  );
}
