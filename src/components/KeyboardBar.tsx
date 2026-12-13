import { Keyboard, Platform, Pressable, Text, View } from 'react-native';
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
 * **The bar over the keys** (#154, §0.6): a step back and a step on through the page's text fields, and
 * *Done*, which puts the keyboard away. Nothing else did: a number pad has no key for it, and in
 * *Notes* the return key starts a new line.
 *
 * The app's own view on top of the keyboard, not iOS's `InputAccessoryView`, which React Native is
 * taking out. `FormPage` stands it there. The iPhone's alone: Android's navigation bar closes the
 * keyboard, and a computer shows none.
 */
export function KeyboardBar({ shown, scheme }: { shown: boolean; scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  const walk = useWalk();
  if (!shown || Platform.OS !== 'ios') return null;
  return (
    <View style={styles.keyboardBar}>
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
        onPress={() => Keyboard.dismiss()}
        accessibilityRole="button"
        accessibilityLabel={t('keys.done')}
      >
        <Text style={styles.keyboardBarDoneLabel}>{t('keys.done')}</Text>
      </Pressable>
    </View>
  );
}
