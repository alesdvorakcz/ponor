import { Keyboard, Platform, Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useWalk } from './FocusChain';

const UP = 'M4 11.5 L9 6.5 L14 11.5';
const DOWN = 'M4 6.5 L9 11.5 L14 6.5';

function Step({ way, onPress, possible, scheme }: { way: 'back' | 'on'; onPress: () => void; possible: boolean; scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', [styles.keyboardBarStep, !possible && styles.keyboardBarStepShut])}
      onPress={onPress}
      disabled={!possible}
      accessibilityRole="button"
      accessibilityLabel={t(way === 'back' ? 'keys.previous' : 'keys.next')}
      accessibilityState={{ disabled: !possible }}
    >
      <Svg width={18} height={18} viewBox="0 0 18 18" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Path
          d={way === 'back' ? UP : DOWN}
          fill="none"
          stroke={themeFor(scheme).fg}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

/**
 * **The bar itself**: a step back and a step on through the page's fields, and *Done* at the trailing
 * edge. It stands over the keys, over the picker that takes their place on a phone, and on the window
 * a picker floats in on a tablet (#155, `PagePicker`), so there is one way to finish with any of them.
 */
export function WalkBar({ scheme, onDone, style }: { scheme: ColorScheme; onDone: () => void; style?: StyleProp<ViewStyle> }) {
  const styles = makeStyles(scheme);
  const walk = useWalk();
  return (
    // A layer of its own (`collapsable`): without one its controls are laid out against the page, and an
    // arrow that came alive while the bar was moving with the keyboard went ahead of it.
    <View style={[styles.keyboardBar, style]} collapsable={false}>
      <View style={styles.keyboardBarSteps}>
        {!walk.alone && (
          <>
            <Step way="back" onPress={walk.goBack} possible={walk.canGoBack} scheme={scheme} />
            <Step way="on" onPress={walk.goOn} possible={walk.canGoOn} scheme={scheme} />
          </>
        )}
      </View>
      <Pressable
        style={pressedStyle(styles, 'dim', styles.keyboardBarDone)}
        onPress={() => onDone()}
        accessibilityRole="button"
        accessibilityLabel={t('keys.done')}
      >
        <Text style={styles.keyboardBarDoneLabel}>{t('keys.done')}</Text>
      </Pressable>
    </View>
  );
}

/**
 * **The bar over the keys** (#154, §0.6): `WalkBar`, whose *Done* puts the keyboard away. Nothing else
 * did: a number pad has no key for it, and in *Notes* the return key starts a new line.
 *
 * The app's own view on top of the keyboard, not iOS's `InputAccessoryView`, which React Native is
 * taking out. `FormPage` stands it there, and keeps the same one when a picker takes the keys' place
 * or the keys take the picker's (#155), handing it that picker's `onDone`. The iPhone's alone:
 * Android's navigation bar closes the keyboard, and a computer shows none.
 */
export function KeyboardBar({ shown, scheme, onDone = Keyboard.dismiss }: { shown: boolean; scheme: ColorScheme; onDone?: () => void }) {
  if (!shown || Platform.OS !== 'ios') return null;
  return <WalkBar scheme={scheme} onDone={onDone} />;
}
