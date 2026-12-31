import type { WorldMarks } from '../world/marks';
import { WORLD } from '../world/projection';

/**
 * **The world, drawn on the page** (#181, the owner's picks 3 C and 6 B): the land is a file of ours, in
 * the page's own colour, and each mark a dive site, filled when it is confirmed. It is a picture and not
 * a map, so it is there with the first words and without JavaScript.
 */
export function DrawnWorld({ marks, label }: { marks: WorldMarks; label: string }) {
  return (
    <div className="drawn" role="img" aria-label={label}>
      <div className="drawn-land" />
      <svg viewBox={`0 0 ${WORLD.width} ${WORLD.height}`} aria-hidden="true">
        <defs>
          {/* The dots keep their size whatever the world's. A style sheet does not reach a path drawn through `use`. */}
          <path id="marks-other" d={marks.other} vectorEffect="non-scaling-stroke" />
          <path id="marks-confirmed" d={marks.confirmed} vectorEffect="non-scaling-stroke" />
        </defs>
        {/* A dot is a point drawn with a thick round line, and a ring is one dot on another. */}
        <use href="#marks-other" className="drawn-ring" />
        <use href="#marks-other" className="drawn-hollow" />
        <use href="#marks-confirmed" className="drawn-halo" />
        <use href="#marks-confirmed" className="drawn-dot" />
      </svg>
    </div>
  );
}
