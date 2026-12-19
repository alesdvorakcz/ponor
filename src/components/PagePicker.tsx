import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Pressable, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../i18n';
import { makeStyles } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { WalkBar } from './KeyboardBar';

/**
 * **The date or time picker a form page has up** (#155, §0.6). The wheel and the calendar used to open
 * under their row and stay there, with nothing on the screen that closed them, and stay there still
 * when the diver moved on to another field. So the page has one at a time, and it stands where the page
 * can put it away: in the keyboard's place on a phone, and on a tablet in a window that floats from the
 * row (`FormPage` draws both).
 *
 * **The picker itself stays its field's** (`DateTimeField`), which hands it up here on every render
 * while it is open: its value moves with every turn of the wheel, and the page does not render when a
 * field's value does.
 */
export interface ShownPicker {
  name: string;
  picker: ReactElement;
  /** It is a wheel, which turns on after the finger has left it. */
  spins: boolean;
  /** The field's row, which the window floats from. */
  row: ViewInstance | null;
}

export interface PagePicker {
  /** The field whose picker is up. */
  at: string | null;
  open(name: string): void;
  /** Puts it away; given a name, only while it is still that field's. */
  close(name?: string): void;
  /** Takes nothing more from a wheel that has been put away. */
  forget(name: string): void;
  show(shown: ShownPicker): void;
}

export interface PagePickerHost {
  api: PagePicker;
  /** What to draw; a picker just opened has nothing to draw until its field has handed it up. */
  shown: ShownPicker | null;
  /** A wheel just put away, which the page keeps out of sight until it has come to rest. */
  resting: ShownPicker | null;
  /** The diver has turned from this field to something else: its picker goes, once the keyboard has had
   * the time to come and take its place. */
  leave(name: string): void;
}

const PagePickerContext = createContext<PagePicker | null>(null);
export const PagePickerProvider = PagePickerContext.Provider;

export function usePagePicker(): PagePicker {
  const page = useContext(PagePickerContext);
  if (page === null) throw new Error('A date or a time needs a FormPage above it');
  return page;
}

interface State {
  at: string | null;
  shown: ShownPicker | null;
  resting: ShownPicker | null;
}
const CLOSED: State = { at: null, shown: null, resting: null };

/**
 * How long a wheel that has been put away stays, unseen. iOS says where a wheel stands only once it has
 * stopped, so *Done* right after a flick left the row on the old time, though the wheel showed the new
 * one. A hard flick turned on for three seconds after it (measured on the simulator).
 *
 * **The native control must not notice**, or it stops without a word (both seen on the simulator). It
 * keeps its parent: React Native hangs a view's children on one further up until its style asks for a
 * layer, so the views round it have theirs from the start (`collapsable={false}`). And it keeps its
 * place and its width: it is only made transparent (`pagePickerUnseen`, `pagePickerResting`).
 */
export const WHEEL_RESTS_MS = 5000;

/** A wheel may still be turning as it is left, for another picker or for none. A calendar never is. */
const toRest = (left: ShownPicker | null) => (left?.spins === true ? left : null);

/**
 * How long a picker that has been left waits for the keyboard. iOS says the keys are coming a frame or
 * two after the press on a text field; closed at once, the page fell back to its foot for those frames
 * and *Save* flashed where the keys then came. No keys come for a press on anything else, or with a
 * hardware keyboard, so it waits no longer than this.
 */
export const KEYS_COMING_MS = 100;

/** The page's side of it: which field's picker is up, and that picker. */
export function usePagePickerHost(): PagePickerHost {
  const [{ at, shown, resting }, setState] = useState<State>(CLOSED);
  // The field left last, while its picker waits for the keyboard.
  const leaving = useRef<{ name: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const stay = useCallback(() => {
    if (leaving.current !== null) clearTimeout(leaving.current.timer);
    leaving.current = null;
  }, []);
  const open = useCallback((name: string) => {
    stay();
    // The last picker stays drawn until this field has handed its own up, before the screen is drawn.
    setState((was) => {
      if (was.at === name) return was;
      // Pressed for again while it rests, a wheel comes back as it is.
      if (was.resting?.name === name) return { at: name, shown: was.resting, resting: toRest(was.shown) };
      return { ...was, at: name };
    });
  }, [stay]);
  const close = useCallback(
    (name?: string) =>
      setState((was) => {
        if (was.at === null || (name !== undefined && was.at !== name)) return was;
        return { ...CLOSED, resting: toRest(was.shown) ?? was.resting };
      }),
    [],
  );
  const forget = useCallback((name: string) => setState((was) => (was.resting?.name === name ? { ...was, resting: null } : was)), []);
  useEffect(() => {
    if (resting === null) return undefined;
    const timer = setTimeout(() => forget(resting.name), WHEEL_RESTS_MS);
    return () => clearTimeout(timer);
  }, [resting, forget]);
  const show = useCallback(
    (next: ShownPicker) =>
      setState((was) => {
        if (was.at !== next.name) return was;
        const left = was.shown?.name === next.name ? null : toRest(was.shown);
        return { ...was, shown: next, resting: left ?? was.resting };
      }),
    [],
  );
  const leave = useCallback(
    (name: string) => {
      // Already on its way: the next field entered does not put it off.
      if (leaving.current?.name === name) return;
      stay();
      const timer = setTimeout(() => {
        leaving.current = null;
        close(name);
      }, KEYS_COMING_MS);
      leaving.current = { name, timer };
    },
    [close, stay],
  );
  useEffect(() => stay, [stay]);
  const api = useMemo(() => ({ at, open, close, forget, show }), [at, open, close, forget, show]);
  return { api, shown, resting, leave };
}

/** Between the row and the window. */
export const PICKER_WINDOW_GAP = 6;
/** The least the window keeps from the page's edges. */
export const PICKER_WINDOW_EDGE = 16;

/**
 * **Under its row, or over it where there is no room under it.** Where neither side has the room (a
 * calendar from the middle of a low window) it stands as low as the page lets it and covers its row
 * rather than run off the page.
 */
export function windowTop(row: { top: number; bottom: number }, height: number, room: { top: number; bottom: number }): number {
  const last = room.bottom - PICKER_WINDOW_EDGE - height;
  const under = row.bottom + PICKER_WINDOW_GAP;
  if (under <= last) return under;
  const first = room.top + PICKER_WINDOW_EDGE;
  const over = row.top - PICKER_WINDOW_GAP - height;
  return over >= first ? over : Math.max(first, last);
}

/** Its trailing edge on the row's, where the value it changes stands. */
export function windowLeft(row: { x: number; width: number }, width: number): number {
  return Math.max(PICKER_WINDOW_EDGE, row.x + row.width - width);
}

/**
 * **The picker in a window of its own, on a tablet** (the owner's pick C2 on board b155): what stands
 * at the bottom of a phone is a card in any window with the rail (#143), the bar on it included.
 *
 * A layer over the page and not a `Modal`, as the place picker's card is (`PlaceCardOverlay`): an arrow
 * on the bar can lead to a text field, which a `Modal` over the page would keep from the keyboard. The
 * layer takes every touch beside the window, a drag included, and the touch closes it.
 *
 * The form scrolls the row into view as the window opens, so the window is placed again whenever
 * `moved` says the page has, and when the page itself takes another size, its width alone included (a
 * window dragged wider on the iPad, the rail folded). It is not seen before it has a place, nor once it
 * has been put away (`resting`): the page may scroll without it then, so it looks again as it comes back.
 */
export function PickerWindow({
  shown,
  resting = false,
  scheme,
  onClose,
  moved,
}: {
  shown: ShownPicker;
  resting?: boolean;
  scheme: ColorScheme;
  onClose: () => void;
  moved: number;
}) {
  const styles = makeStyles(scheme);
  const insets = useSafeAreaInsets();
  const layer = useRef<ViewInstance | null>(null);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [row, setRow] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const { row: node } = shown;
  useLayoutEffect(() => {
    node?.measureInWindow((x, y, width, height) => {
      layer.current?.measureInWindow((left, top) => setRow({ x: x - left, y: y - top, width, height }));
    });
  }, [node, moved, room, resting]);
  const place =
    room === null || size === null || row === null
      ? styles.pagePickerUnseen
      : {
          top: windowTop({ top: row.y, bottom: row.y + row.height }, size.height, { top: insets.top, bottom: room.height - insets.bottom }),
          left: windowLeft(row, size.width),
        };
  return (
    <View
      ref={layer}
      collapsable={false}
      style={[styles.pagePickerLayer, resting && styles.pagePickerUnseen]}
      pointerEvents={resting ? 'none' : 'auto'}
      accessibilityElementsHidden={resting}
      accessibilityViewIsModal={!resting}
      onLayout={({ nativeEvent: { layout } }) => setRoom({ width: layout.width, height: layout.height })}
    >
      <Pressable
        // pressable-parity: scrim
        style={styles.pagePickerLayer}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
      />
      <View
        collapsable={false}
        style={[styles.pagePickerWindow, place]}
        onLayout={(event) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
        onAccessibilityEscape={onClose}
      >
        <WalkBar scheme={scheme} onDone={onClose} style={styles.pagePickerWindowBar} />
        {shown.picker}
      </View>
    </View>
  );
}
