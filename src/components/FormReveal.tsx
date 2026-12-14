import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, type ScrollViewInstance, type ScrollViewProps, type ViewInstance } from 'react-native';

/**
 * **What a focused field tells the form it sits in: "keep this node in view"** (2026-11-14,
 * found on a phone). The keyboard leaves roughly half the screen for the form, and nothing
 * scrolled a focused field's suggestion list into that half, so the fourth suggestion for "K" sat
 * behind what stood on the keys until the diver thought to scroll. The design canvas states the
 * rule the list broke: suggestions "must fit above [the keyboard], never scroll under".
 *
 * A field cannot scroll the form, and the form cannot know which field is focused or how tall
 * its list just grew, so the two meet here: the field hands over the node that holds it and its
 * list with `holding: true` on focus and on every layout change while focused, and the same
 * node with `holding: false` on blur. **Letting go names the node**, because moving from one
 * field to the next can deliver the old field's blur after the new field's focus — a bare "let
 * go" would drop the field the diver just moved into.
 *
 * **A block of text hands over its caret too** (issue #136): the node standing where the line being
 * typed stands, or `null` until the platform has said where that is. A note can be taller than the
 * half of the screen the keyboard leaves, and then what has to be in view is that line. Left out by
 * every other field.
 *
 * Without a provider the default does nothing, so a field outside a revealing scroll is exactly
 * what it was.
 */
export type KeepInView = (node: ViewInstance, holding: boolean, caret?: ViewInstance | null) => void;

export const FormRevealContext = createContext<KeepInView>(() => {});

export function useKeepInView(): KeepInView {
  return useContext(FormRevealContext);
}

const OpenListContext = createContext<(change: 1 | -1) => void>(() => {});

/**
 * **A field's suggestions are open** (#154), which the form has to know because a drag closes the
 * keyboard: the field then loses its focus and the list goes with it. On a small iPhone the last of
 * five names stand under the bar, and that drag is the way to them, so while a list is open a drag
 * only scrolls.
 */
export function useListOpen(open: boolean): void {
  const tell = useContext(OpenListContext);
  useEffect(() => {
    if (!open) return undefined;
    tell(1);
    return () => tell(-1);
  }, [open, tell]);
}

/** Clear space kept between a revealed field and the visible edge it was brought to — enough
 * that the card's rounded edge never sits flush against the save button or the screen top. */
export const REVEAL_MARGIN = 12;

/** One line of a text as the platform laid it out (`onTextLayout`). */
export interface LaidLine {
  text: string;
  y: number;
  height: number;
}

/** Ends the unseen copy of a block's text (`caretLine`), so an empty last line is a line and a press of
 * return counts at once. */
export const COPY_END = '\u200b';

/**
 * **Where the line the caret stands on is**, from the lines of an unseen copy of the block's text
 * (`COPY_END` after it). React Native tells only the caret's index. The platform's own lines are asked
 * rather than worked out: a word is not what decides them, since a Japanese paragraph or a pasted
 * address runs over many lines without a space.
 *
 * The lines arrive a moment after the text, so `null` while they are another text's: they do not add
 * up to this one.
 */
export function caretLine(lines: readonly LaidLine[], text: string, caret: number): { top: number; height: number } | null {
  let end = 0;
  let found: { top: number; height: number } | null = null;
  for (const line of lines) {
    end += line.text.length;
    if (found === null && caret < end) found = { top: line.y, height: line.height };
  }
  return end === text.length + COPY_END.length ? found : null;
}

/**
 * **Where to scroll so a field is in view, or `null` to stay put** — content coordinates
 * throughout: `field` is where the focused field (card and list together) sits in the form,
 * `view` is the scroll offset and the visible height, which shrinks while the keyboard is up.
 *
 * Three cases, in order. A field taller than the visible area cannot fit, so its TOP goes to the
 * top and its list runs down from there as far as it can — the field itself must never be the
 * part scrolled away. **Unless it is a block of text** (issue #136), which is too tall because of
 * what the diver wrote: there the caret's line is what has to be seen, so the two cases below are
 * asked about that line instead, and while its place is not known yet (`null`) nothing moves. A field
 * whose top has gone above the visible edge comes back down to it. A field whose bottom is below the
 * visible edge — a list growing under the keyboard — is lifted just far enough to clear it, not thrown
 * to the top: the diver's eye is on the field, and the smallest move keeps it nearest where it was.
 *
 * Never above the top of the form, and nothing at all before the view has a height — before
 * layout every field would look out of view, and scrolling on that would throw the form about
 * on its first render.
 */
export function revealOffset(
  field: { top: number; bottom: number },
  view: { offset: number; height: number },
  caret?: { top: number; bottom: number } | null,
): number | null {
  if (!(view.height > 0)) return null;
  const fits = field.bottom - field.top <= view.height - 2 * REVEAL_MARGIN;
  if (!fits && caret === null) return null;
  const shown = fits ? field : (caret ?? field);
  let target: number | null = null;
  if (!fits && caret === undefined) target = field.top - REVEAL_MARGIN;
  else if (shown.top < view.offset + REVEAL_MARGIN) target = shown.top - REVEAL_MARGIN;
  else if (shown.bottom > view.offset + view.height - REVEAL_MARGIN) target = shown.bottom - view.height + REVEAL_MARGIN;
  if (target === null) return null;
  const clamped = Math.max(0, target);
  return clamped === view.offset ? null : clamped;
}

/**
 * A `ScrollView` that keeps the field its children say is focused in view (see
 * `FormRevealContext` above). It re-checks at the two moments the answer can change: when a
 * field asks — on focus, and on every layout change of a focused field, which is how a growing
 * list arrives — and when the scroll itself is re-laid out, which is how the keyboard arrives:
 * the screen's `KeyboardAvoidingView` pads the keyboard's height in under this scroll, and the
 * scroll's new, shorter height is the visible area the field now has to fit in.
 *
 * **`scrollToOverflowEnabled` is what lets that second moment work** (issue #136). iOS slides the
 * scroll to its new height, and `scrollTo` cuts its target off at the content's end as the height of
 * that instant makes it, so a field near the end of a form was asked up by 130 pt and went 4. The
 * target is already worked out from the height the scroll is going to have, and every page here ends
 * further below its last field than `REVEAL_MARGIN`, so nothing is lost by not cutting it.
 *
 * The field is measured against the scroll's CONTENT view, so its position is the same number
 * whatever the scroll offset happens to be; the offset is tracked from the scroll's own events.
 * Every prop is passed through, and the two handlers it needs to see are called on to the
 * caller's own. `keyboardDismissMode` alone steps back while a list is open (`useListOpen`).
 */
export function RevealingScrollView({ children, onScroll, onLayout, keyboardDismissMode, ...rest }: ScrollViewProps & { children?: ReactNode }) {
  // Counted, not a yes or no: the old field's blur can arrive after the new field's focus.
  const [openLists, setOpenLists] = useState(0);
  const tellOpen = useCallback((change: 1 | -1) => setOpenLists((was) => was + change), []);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const held = useRef<ViewInstance | null>(null);
  const heldCaret = useRef<ViewInstance | null | undefined>(undefined);
  const offset = useRef(0);
  const height = useRef(0);

  const reveal = useCallback(() => {
    const node = held.current;
    const scroll = scrollRef.current;
    // The content view, not the scroll itself, so a measured position is the same number
    // whatever the scroll offset is. (`getInnerViewRef` needed a cast until React Native 0.88
    // made its generated types the public ones.)
    const content = scroll?.getInnerViewRef();
    if (node === null || scroll === null || content == null) return;
    const move = (field: { top: number; bottom: number }, caret?: { top: number; bottom: number } | null) => {
      const next = revealOffset(field, { offset: offset.current, height: height.current }, caret);
      if (next !== null) scroll.scrollTo({ y: next, animated: true });
    };
    // A node that cannot be measured — unmounted between the request and the answer — is
    // simply not revealed. There is nothing to recover and nothing worth saying.
    const gone = () => {};
    node.measureLayout(
      content,
      (_x, y, _width, fieldHeight) => {
        const field = { top: y, bottom: y + fieldHeight };
        const caret = heldCaret.current;
        if (caret == null) move(field, caret);
        else caret.measureLayout(content, (_cx, cy, _cw, line) => move(field, { top: cy, bottom: cy + line }), gone);
      },
      gone,
    );
  }, []);

  const keep = useCallback<KeepInView>(
    (node, holding, caret) => {
      if (holding) {
        held.current = node;
        heldCaret.current = caret;
        reveal();
      } else if (held.current === node) {
        held.current = null;
      }
    },
    [reveal],
  );

  return (
    <FormRevealContext.Provider value={keep}>
      <OpenListContext.Provider value={tellOpen}>
        <ScrollView
          ref={scrollRef}
          scrollEventThrottle={16}
          scrollToOverflowEnabled
          onScroll={(event) => {
            offset.current = event.nativeEvent.contentOffset.y;
            onScroll?.(event);
          }}
          onLayout={(event) => {
            height.current = event.nativeEvent.layout.height;
            reveal();
            onLayout?.(event);
          }}
          keyboardDismissMode={openLists > 0 ? 'none' : keyboardDismissMode}
          {...rest}
        >
          {children}
        </ScrollView>
      </OpenListContext.Provider>
    </FormRevealContext.Provider>
  );
}
