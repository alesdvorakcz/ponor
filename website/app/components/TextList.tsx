import type { SourcedText } from '@app/domain/siteDetails';

import { SourceRefs } from './SourceRefs';

export function TextList({ heading, items }: { heading: string; items: readonly SourcedText[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h2>{heading}</h2>
      <ul className="texts">
        {items.map((item) => (
          <li key={item.text}>
            {item.text}
            <SourceRefs numbers={item.sources} />
          </li>
        ))}
      </ul>
    </section>
  );
}
