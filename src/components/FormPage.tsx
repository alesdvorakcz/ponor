import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { useWindowLayout } from '../hooks/useWideLayout';
import { liftedBottomInset, makeStyles, screenTopInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { FocusChainProvider } from './FocusChain';
import { RevealingScrollView } from './FormReveal';
import { KeyboardBar } from './KeyboardBar';
import { PagePickerProvider, PickerWindow, usePagePickerHost } from './PagePicker';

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
  /** The page's fields by name, top to bottom, and the page's own way into one where it has one. Left
   * out by a page with a single field. */
  walk?: { order: readonly string[]; focus?: (name: string) => void };
}

/** How far a finger may move and still have pressed rather than dragged. */
const TAP_SLOP = 10;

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
 *
 * **A date's or a time's picker stands where the keys do** (#155, `PagePicker`): on a phone at the foot
 * of the page, under the same bar and with the footer at the page's end, so the picker and the keyboard
 * take each other's place. In a window with the rail it floats from its row and the page stays as it is.
 * It goes as soon as the diver turns to anything else: a press anywhere on the page but its own row, or
 * another field entered by an arrow, which with a hardware keyboard brings no keys to say so. **A drag
 * leaves it** (the owner's pick 2 A), though it closes the keyboard: the form scrolls on above it.
 */
export function FormPage({ scheme, top, children, notice, footer, footerStyle, scrollStyle, contentStyle, walk }: FormPageProps) {
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const phone = useWindowLayout().rail === 'none';
  const { api, shown, resting, leave } = usePagePickerHost();
  const { at, close } = api;
  // Opened from a text field, the picker waits for the keyboard to leave and takes its place in one move.
  const picker = keyboardShown ? null : shown;
  const docked = phone && picker !== null;
  const atFoot = keyboardShown || docked;
  // Drawn unseen while the keyboard is in its place, and for a moment after it has been left, so that a
  // wheel still turning is never taken off before it has said where it stopped. The one left comes first,
  // and each has its key, so another picker opened meanwhile moves neither (`WHEEL_RESTS_MS`).
  const drawn = [resting, shown].filter((one) => one !== null);
  useEffect(() => {
    if (keyboardShown) close();
  }, [keyboardShown, close]);
  const done = () => close(shown?.name);
  // How many times the page has scrolled, while a window floats over it and has to follow its row.
  const [moved, setMoved] = useState(0);
  // Where a finger came down, and whose picker was up then: a press on another date has opened that
  // one's by the time the finger is up, and it is not the one to put away.
  const finger = useRef<{ x: number; y: number; at: string } | null>(null);
  const down = ({ nativeEvent }: GestureResponderEvent) => {
    finger.current = at === null ? null : { x: nativeEvent.pageX, y: nativeEvent.pageY, at };
  };
  const up = ({ nativeEvent }: GestureResponderEvent) => {
    const from = finger.current;
    finger.current = null;
    if (from !== null && Math.hypot(nativeEvent.pageX - from.x, nativeEvent.pageY - from.y) < TAP_SLOP) leave(from.at);
  };
  const entered = (name: string) => {
    if (at !== null && at !== name) leave(at);
  };
  const end = (
    <>
      {notice}
      {footer != null && (
        <View
          style={[
            styles.formFooter,
            footerStyle,
            atFoot ? styles.formFooterInPage : { paddingBottom: liftedBottomInset(insets.bottom, 24, false) },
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
      <View style={styles.formPageBody} onTouchStart={down} onTouchEnd={up}>
        {top}
        {/* `handled`: a tap on a control lands on it, not on the keyboard (React Native's default
            spends the first tap closing it). */}
        <RevealingScrollView
          style={scrollStyle}
          contentContainerStyle={contentStyle}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
          onScroll={shown !== null && !phone ? () => setMoved((was) => was + 1) : undefined}
        >
          {children}
          {atFoot && end}
        </RevealingScrollView>
        {!atFoot && end}
      </View>
      <KeyboardBar shown={atFoot} scheme={scheme} onDone={docked ? done : undefined} />
      {drawn.map((one) => {
        const seen = one === picker;
        return phone ? (
          <View
            key={one.name}
            collapsable={false}
            style={[styles.pagePickerPanel, { paddingBottom: insets.bottom }, !seen && styles.pagePickerResting]}
            pointerEvents={seen ? 'auto' : 'none'}
            accessibilityElementsHidden={!seen}
          >
            {one.picker}
          </View>
        ) : (
          <PickerWindow key={one.name} shown={one} resting={!seen} scheme={scheme} onClose={done} moved={moved} />
        );
      })}
    </KeyboardAvoidingView>
  );
  return (
    <PagePickerProvider value={api}>
      {walk === undefined ? (
        page
      ) : (
        <FocusChainProvider order={walk.order} focus={walk.focus} onEnter={entered}>
          {page}
        </FocusChainProvider>
      )}
    </PagePickerProvider>
  );
}
