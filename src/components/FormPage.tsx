import { type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { liftedBottomInset, makeStyles, screenTopInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { FocusChainProvider } from './FocusChain';
import { RevealingScrollView } from './FormReveal';
import { KeyboardBar } from './KeyboardBar';

export interface FormPageProps {
  scheme: ColorScheme;
  /** The way out, over the scroll. */
  top?: ReactNode;
  children: ReactNode;
  /** Said over the footer: a save that failed. */
  notice?: ReactNode;
  /** What stands in the footer: the page's button, and whatever belongs to it. */
  footer?: ReactNode;
  footerStyle?: StyleProp<ViewStyle>;
  scrollStyle: StyleProp<ViewStyle>;
  contentStyle: StyleProp<ViewStyle>;
  /** The page's text fields by name, top to bottom, and the page's own way into one where it has
   * one. Left out by a page with a single field. */
  walk?: { order: readonly string[]; focus?: (name: string) => void };
}

/**
 * **A page with text fields, and what the keyboard does to it** (#154, §0.6) — one owner, because the
 * last rule of this kind was written screen by screen and two screens never got it.
 *
 * The keyboard away, the footer stands on the screen's bottom edge, where §0.5 puts the primary action,
 * and clears the home indicator. **The keyboard up, the notice and the footer are the page's last
 * things**, so the form has the room between the way out and the keys to itself, and the bar that puts
 * the keyboard away stands on them (`KeyboardBar`). The footer used to ride on the keys (M3m), because
 * then nothing could close a number pad and *Save* was behind it.
 *
 * A drag closes the keyboard, as on the search page and the pickers, unless a list of suggestions is
 * open (`useListOpen`). `on-drag`, not `interactive`: the bar cannot follow the finger, and hung over a
 * hole until it let go. **Never in a browser**: `react-native-web` answers `on-drag` on every scroll,
 * the browser's own to the field just focused included, and so took the focus out of it.
 */
export function FormPage({ scheme, top, children, notice, footer, footerStyle, scrollStyle, contentStyle, walk }: FormPageProps) {
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const end = (
    <>
      {notice}
      {footer != null && (
        <View
          style={[
            styles.formFooter,
            footerStyle,
            keyboardShown ? styles.formFooterInPage : { paddingBottom: liftedBottomInset(insets.bottom, 24, false) },
          ]}
        >
          {footer}
        </View>
      )}
    </>
  );
  const page = (
    // `padding` on iOS and `height` on Android is React Native's own pairing: Android's window
    // resizes by itself, and `padding` would count the keyboard twice.
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {top}
      {/* `handled`: a tap on a control lands on it, not on the keyboard (React Native's default
          spends the first tap closing it). */}
      <RevealingScrollView
        style={scrollStyle}
        contentContainerStyle={contentStyle}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
      >
        {children}
        {keyboardShown && end}
      </RevealingScrollView>
      {!keyboardShown && end}
      <KeyboardBar shown={keyboardShown} scheme={scheme} />
    </KeyboardAvoidingView>
  );
  if (walk === undefined) return page;
  return (
    <FocusChainProvider order={walk.order} focus={walk.focus}>
      {page}
    </FocusChainProvider>
  );
}
