import Svg, { Circle, Path } from 'react-native-svg';

export type AdminGlyphName = 'waiting' | 'research' | 'places' | 'divers' | 'back';

const STROKE = { fill: 'none', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/**
 * **The rail's glyphs**, drawn as the board draws them (22-unit grid, 1.6 stroke, monochrome):
 * a tray for what waits, an open book for research, a pin, a person, and the chevron of the way
 * back. Colour is the caller's ink, never a hue of their own.
 */
export function AdminGlyph({ name, color, size = 22 }: { name: AdminGlyphName; color: string; size?: number }) {
  const s = { ...STROKE, stroke: color };
  return (
    <Svg width={size} height={size} viewBox="0 0 22 22" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {name === 'waiting' && (
        <>
          <Path d="M3 12.5h4.6l1.4 2.6h4l1.4-2.6H19" {...s} />
          <Path d="M3 12.5 5.6 5h10.8L19 12.5V18H3z" {...s} />
        </>
      )}
      {name === 'research' && (
        <>
          <Path d="M4 4.5h5.5a2 2 0 0 1 2 2V18a1.6 1.6 0 0 0-1.6-1.6H4z" {...s} />
          <Path d="M18 4.5h-4.5a2 2 0 0 0-2 2V18a1.6 1.6 0 0 1 1.6-1.6H18z" {...s} />
        </>
      )}
      {name === 'places' && (
        <>
          <Path d="M11 19.2s5.8-5.2 5.8-9.6a5.8 5.8 0 0 0-11.6 0c0 4.4 5.8 9.6 5.8 9.6z" {...s} />
          <Circle cx="11" cy="9.6" r="2" {...s} />
        </>
      )}
      {name === 'divers' && (
        <>
          <Circle cx="11" cy="7.4" r="3.2" {...s} />
          <Path d="M4.6 18.6c.8-3.4 3.4-5.2 6.4-5.2s5.6 1.8 6.4 5.2" {...s} />
        </>
      )}
      {name === 'back' && <Path d="M13.5 5.5 8 11l5.5 5.5" {...s} />}
    </Svg>
  );
}
