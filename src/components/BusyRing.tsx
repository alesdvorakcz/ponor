import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, useColorScheme } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useReduceMotion } from '../hooks/useReduceMotion';
import { resolveScheme, themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';

/** One turn of the ring, in milliseconds. */
const TURN_MS = 900;
/** The share of the circle the turning arc covers. */
const ARC = 0.28;

/**
 * **The turning ring**: an arc of ink over a hairline track, one turn in 0.9 s, linear, for the
 * moment something is on its way — a read in the middle of a pane (`AdminWaiting`), an act before its
 * control's word (`ActLabel`). It is ink on the ground (`fg` over the `border` hairline); on an
 * inverted button (`onAction`) the arc takes the button's label colour and the track the same
 * colour at reduced opacity. Still under *Reduce motion* — the arc stays where it starts, at
 * twelve o'clock — and it carries no words of its own: the caller says what is happening.
 *
 * Cross-platform on purpose (react-native-svg and `Animated`, native-driven only where the
 * platform has a native driver, not on the web), so the web app's start page and every
 * button can use it as it is. `scheme` is for a control that is handed its theme, whose ring is
 * drawn in the same one; the phone's own otherwise.
 */
export function BusyRing({ size = 22, onAction = false, scheme: given }: { size?: 22 | 18; onAction?: boolean; scheme?: ColorScheme }) {
  const reduce = useReduceMotion();
  const own = resolveScheme(useColorScheme());
  const scheme = given ?? own;
  const theme = themeFor(scheme);
  const styles = makeStyles(scheme);
  const [turn] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduce) {
      turn.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: TURN_MS,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, turn]);

  const stroke = size === 22 ? 2.2 : 2;
  const radius = (size - stroke) / 2;
  const centre = size / 2;
  const circumference = 2 * Math.PI * radius;
  const ink = onAction ? theme.actionFg : theme.fg;
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <Animated.View
      testID="busy-ring"
      style={[styles.busyRing, { width: size, height: size, transform: [{ rotate }] }]}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke={onAction ? theme.actionFg : theme.border}
          strokeOpacity={onAction ? 0.3 : 1}
          strokeWidth={stroke}
        />
        <Circle
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke={ink}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference * ARC} ${circumference}`}
          transform={`rotate(-90 ${centre} ${centre})`}
        />
      </Svg>
    </Animated.View>
  );
}
