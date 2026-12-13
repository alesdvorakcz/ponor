import { fireEvent, waitFor, type RenderResult } from '@testing-library/react-native';
import { TextInput } from 'react-native';

/** The one spy every input shares in the test renderer; its last context is the input it was called on. */
const focusSpy = () => (TextInput as unknown as { prototype: { focus: { mock: { calls: unknown[]; contexts: unknown[] } } } }).prototype.focus;

const inputs = (t: RenderResult) => t.container.queryAll((n) => n.type === 'TextInput');
const labelOf = (input: { props: Record<string, unknown> } | undefined) => String(input?.props.accessibilityLabel);

/** The text fields on the page, by label, in the order they are drawn. */
export const drawnFields = (t: RenderResult) => inputs(t).map(labelOf);

/**
 * The text fields the arrows over the keys visit (#154), by label, from `from` until there is nowhere
 * to go. The page must be rendered with the keyboard up, or it has no arrows.
 */
export async function walkedFields(t: RenderResult, way: 'Next field' | 'Previous field', from: number): Promise<string[]> {
  const focus = focusSpy();
  const step = way === 'Next field' ? 1 : -1;
  let at = from;
  const enter = async () => {
    const input = inputs(t)[at];
    if (!input) throw new Error(`no field ${at}`);
    await fireEvent(input, 'focus');
  };
  await enter();
  const seen = [labelOf(inputs(t)[at])];
  for (;;) {
    const arrow = t.container.queryAll((n) => n.props.accessibilityLabel === way && n.props.accessibilityRole === 'button')[0];
    if (!arrow) throw new Error(`no ${way} on the page`);
    if ((arrow.props.accessibilityState as { disabled?: boolean }).disabled === true) return seen;
    const before = focus.mock.calls.length;
    await fireEvent.press(arrow);
    // react-hook-form moves the focus a tick later.
    await waitFor(() => {
      if (focus.mock.calls.length !== before + 1) throw new Error(`${way} moved ${focus.mock.calls.length - before} fields from ${seen.at(-1)}`);
    });
    const label = labelOf(focus.mock.contexts.at(-1) as { props: Record<string, unknown> });
    // Two fields may share a label (a site's other names), so the one meant is the nearest that way.
    const labels = drawnFields(t);
    at += step;
    while (labels[at] !== undefined && labels[at] !== label) at += step;
    if (labels[at] === undefined) throw new Error(`${way} went to ${label}, which is the other way from ${seen.at(-1)}`);
    seen.push(label);
    await enter();
  }
}
