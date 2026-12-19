import { fireEvent, waitFor, type RenderResult } from '@testing-library/react-native';
import { TextInput } from 'react-native';

import { makeStyles } from '../theme/styles';

/** The one spy every input shares in the test renderer; its last context is the input it was called on. */
const focusSpy = () => (TextInput as unknown as { prototype: { focus: { mock: { calls: unknown[]; contexts: unknown[] } } } }).prototype.focus;

type Drawn = { type: unknown; props: Record<string, unknown> };
const PICKER_VALUES: unknown[] = [makeStyles('light').formFieldPicker, makeStyles('dark').formFieldPicker];
/** A date's or a time's value (`DateTimeField`), the one button in its row. */
const isPicker = (n: Drawn) => n.props.accessibilityRole === 'button' && [n.props.style].flat(5).some((style) => PICKER_VALUES.includes(style));
const fieldsOf = (t: RenderResult) => t.container.queryAll((n) => n.type === 'TextInput' || isPicker(n));
/** What the field is called: a picker's button says `label: value`. */
const labelOf = (field: { props: Record<string, unknown> } | undefined) => String(field?.props.accessibilityLabel).replace(/: .*$/, '');

/** The fields the walk can stand in, text and pickers, by label, in the order they are drawn. */
export const drawnFields = (t: RenderResult) => fieldsOf(t).map(labelOf);

const openPicker = (t: RenderResult) => {
  const open = fieldsOf(t).find((n) => isPicker(n) && (n.props.accessibilityState as { expanded?: boolean }).expanded === true);
  return open === undefined ? null : labelOf(open);
};

/**
 * The fields the arrows over the keys visit (#154, and #155's dates and times), by label, from `from`
 * until there is nowhere to go. The page must be rendered with the keyboard up, or it has no arrows.
 */
export async function walkedFields(t: RenderResult, way: 'Next field' | 'Previous field', from: number): Promise<string[]> {
  const focus = focusSpy();
  const step = way === 'Next field' ? 1 : -1;
  let at = from;
  const enter = async () => {
    const field = fieldsOf(t)[at];
    if (!field) throw new Error(`no field ${at}`);
    // An arrow has opened a picker already; a press on an open one would close it.
    if (!isPicker(field)) {
      await fireEvent(field, 'focus');
      // A picker that has been left goes a moment later (#155).
      await waitFor(() => {
        if (openPicker(t) !== null) throw new Error(`${openPicker(t)} stayed open behind ${labelOf(field)}`);
      });
    }
    else if (openPicker(t) !== labelOf(field)) await fireEvent.press(field);
  };
  await enter();
  const seen = [labelOf(fieldsOf(t)[at])];
  for (;;) {
    const arrow = t.container.queryAll((n) => n.props.accessibilityLabel === way && n.props.accessibilityRole === 'button')[0];
    if (!arrow) throw new Error(`no ${way} on the page`);
    if ((arrow.props.accessibilityState as { disabled?: boolean }).disabled === true) return seen;
    const before = focus.mock.calls.length;
    const wasOpen = openPicker(t);
    await fireEvent.press(arrow);
    // react-hook-form moves the focus a tick later.
    await waitFor(() => {
      const moved = focus.mock.calls.length - before + (openPicker(t) !== null && openPicker(t) !== wasOpen ? 1 : 0);
      if (moved !== 1) throw new Error(`${way} moved ${moved} fields from ${seen.at(-1)}`);
    });
    const label =
      focus.mock.calls.length > before ? labelOf(focus.mock.contexts.at(-1) as { props: Record<string, unknown> }) : String(openPicker(t));
    // Two fields may share a label (a site's other names), so the one meant is the nearest that way.
    const labels = drawnFields(t);
    at += step;
    while (labels[at] !== undefined && labels[at] !== label) at += step;
    if (labels[at] === undefined) throw new Error(`${way} went to ${label}, which is the other way from ${seen.at(-1)}`);
    seen.push(label);
    await enter();
  }
}
