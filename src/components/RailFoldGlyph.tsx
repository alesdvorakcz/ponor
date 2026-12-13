import Svg, { Polyline, Rect } from 'react-native-svg';

/**
 * The fold's own glyph, as the canvas's strips 15 and 17 draw it: the edge the rail goes to and the
 * chevron that says which way, mirrored once it is there. The caller's ink, never a hue (§0.1), and
 * silent: the control around it says what it does.
 */
export function RailFoldGlyph({ folded, color }: { folded: boolean; color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 20 20" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect x={folded ? 15.4 : 3} y={3.5} width={1.6} height={13} rx={0.8} fill={color} />
      <Polyline points={folded ? '6,6 10,10 6,14' : '14,6 10,10 14,14'} fill="none" stroke={color} strokeWidth={1.5} />
    </Svg>
  );
}
