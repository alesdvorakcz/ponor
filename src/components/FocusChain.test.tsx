import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { FocusChainProvider, nextInOrder, useFocusChainStep, useWalk, type FocusChainStep, type Walk } from './FocusChain';

// The order is the form's own declared field order, which names every field, chip rows included.
// Only the fields the diver can stand in register, and only while on screen, so the walk is over
// those.
const ORDER = ['date', 'siteName', 'centerName', 'maxDepthM', 'timeIn', 'buddy', 'notes'];

it('steps to the next field on screen, past the rows that are not one', () => {
  const mounted = new Set(['siteName', 'centerName', 'maxDepthM', 'buddy']);
  expect(nextInOrder(ORDER, mounted, 'siteName')).toBe('centerName');
  expect(nextInOrder(ORDER, mounted, 'maxDepthM')).toBe('buddy');
});

// A collapsed group's fields are not mounted, so the step goes to the next field the diver can
// see rather than into a field hidden behind a chevron.
it('steps over a field that is not on screen', () => {
  expect(nextInOrder(ORDER, new Set(['siteName', 'notes']), 'siteName')).toBe('notes');
});

it('has nowhere to go from the last field, or from a field it does not know', () => {
  const mounted = new Set(['siteName', 'notes']);
  expect(nextInOrder(ORDER, mounted, 'notes')).toBeNull();
  expect(nextInOrder(ORDER, mounted, 'somethingElse')).toBeNull();
});

/** One field's half of the chain, exposed so the test can press its return key. */
function Field({ name, steps, stepsOn = true }: { name: string; steps: Map<string, FocusChainStep | undefined>; stepsOn?: boolean }) {
  steps.set(name, useFocusChainStep(name, stepsOn));
  return <Text>{name}</Text>;
}

it('moves focus to the next field on screen when a field’s return key is pressed', async () => {
  const focus = jest.fn();
  const end = jest.fn();
  const steps = new Map<string, FocusChainStep | undefined>();
  await render(
    <FocusChainProvider order={ORDER} focus={focus} onEnd={end}>
      <Field name="siteName" steps={steps} />
      <Field name="maxDepthM" steps={steps} />
    </FocusChainProvider>,
  );
  const site = steps.get('siteName');
  expect(site?.returnKeyType).toBe('next');
  await act(() => site?.onSubmitEditing?.());
  expect(focus).toHaveBeenLastCalledWith('maxDepthM');

  // From the last field on screen there is nothing to step to, so the keyboard goes away.
  await act(() => steps.get('maxDepthM')?.onSubmitEditing?.());
  expect(end).toHaveBeenCalledTimes(1);
});

// Notes is a paragraph: its return key writes a new line, so it takes no step of its own —
// but it is still a field the step from the row above can land in.
it('lands on a field that takes no step of its own, without giving it a return key', async () => {
  const focus = jest.fn();
  const steps = new Map<string, FocusChainStep | undefined>();
  await render(
    <FocusChainProvider order={ORDER} focus={focus} onEnd={() => {}}>
      <Field name="buddy" steps={steps} />
      <Field name="notes" steps={steps} stepsOn={false} />
    </FocusChainProvider>,
  );
  expect(steps.get('notes')?.returnKeyType).toBeUndefined();
  expect(steps.get('notes')?.onSubmitEditing).toBeUndefined();
  await act(() => steps.get('buddy')?.onSubmitEditing?.());
  expect(focus).toHaveBeenLastCalledWith('notes');
});

it('forgets a field once it leaves the screen', async () => {
  const focus = jest.fn();
  const end = jest.fn();
  const steps = new Map<string, FocusChainStep | undefined>();
  const tree = (withDepth: boolean) => (
    <FocusChainProvider order={ORDER} focus={focus} onEnd={end}>
      <Field name="siteName" steps={steps} />
      {withDepth && <Field name="maxDepthM" steps={steps} />}
    </FocusChainProvider>
  );
  const t = await render(tree(true));
  await t.rerender(tree(false));
  await act(() => steps.get('siteName')?.onSubmitEditing?.());
  expect(focus).not.toHaveBeenCalled();
  expect(end).toHaveBeenCalledTimes(1);
});

// Outside a chain a field is exactly what it was: no return key of its own, no step.
it('offers no step outside a chain', async () => {
  const steps = new Map<string, FocusChainStep | undefined>();
  await render(<Field name="siteName" steps={steps} />);
  expect(steps.get('siteName')).toBeUndefined();
});

// #154: the bar over the keys walks both ways, so the chain has to know which field the diver is in.
describe('the walk the bar over the keys takes', () => {
  const seen = new Map<'walk', Walk>();
  const walk = () => {
    const now = seen.get('walk');
    if (!now) throw new Error('no bar rendered');
    return now;
  };
  function Bar() {
    seen.set('walk', useWalk());
    return null;
  }
  const form = (names: readonly string[], steps: Map<string, FocusChainStep | undefined>, focus?: (name: string) => void) => (
    <FocusChainProvider order={ORDER} focus={focus} onEnd={() => {}}>
      {names.map((name) => (
        <Field key={name} name={name} steps={steps} stepsOn={name !== 'notes'} />
      ))}
      <Bar />
    </FocusChainProvider>
  );

  it('steps to the neighbours of the field the diver is in', async () => {
    const focus = jest.fn();
    const steps = new Map<string, FocusChainStep | undefined>();
    await render(form(['siteName', 'maxDepthM', 'notes'], steps, focus));

    await act(() => steps.get('maxDepthM')?.onFocus());
    expect(walk()).toMatchObject({ canGoBack: true, canGoOn: true, alone: false });
    walk().goBack();
    expect(focus).toHaveBeenLastCalledWith('siteName');
    // Notes takes no return key, and is a field like any other to the bar.
    walk().goOn();
    expect(focus).toHaveBeenLastCalledWith('notes');

    await act(() => steps.get('siteName')?.onFocus());
    expect(walk()).toMatchObject({ canGoBack: false, canGoOn: true });
    await act(() => steps.get('notes')?.onFocus());
    expect(walk()).toMatchObject({ canGoBack: true, canGoOn: false });
    focus.mockClear();
    walk().goOn();
    expect(focus).not.toHaveBeenCalled();
  });

  it('follows a group that opens or closes while the diver is in a field', async () => {
    const steps = new Map<string, FocusChainStep | undefined>();
    const t = await render(form(['siteName', 'maxDepthM'], steps));
    await act(() => steps.get('maxDepthM')?.onFocus());
    expect(walk().canGoOn).toBe(false);
    await t.rerender(form(['siteName', 'maxDepthM', 'buddy'], steps));
    expect(walk().canGoOn).toBe(true);
    await t.rerender(form(['maxDepthM'], steps));
    expect(walk()).toMatchObject({ canGoBack: false, canGoOn: false, alone: true });
  });

  // The pages that hold their fields themselves hand the chain each field's own focus.
  it('moves into a field through the field itself where the page names no way', async () => {
    const enter = jest.fn();
    const steps = new Map<string, FocusChainStep | undefined>();
    function Own() {
      steps.set('buddy', useFocusChainStep('buddy', true, enter));
      return null;
    }
    await render(
      <FocusChainProvider order={ORDER}>
        <Field name="siteName" steps={steps} />
        <Own />
        <Bar />
      </FocusChainProvider>,
    );
    await act(() => steps.get('siteName')?.onFocus());
    walk().goOn();
    expect(enter).toHaveBeenCalledTimes(1);
  });

  // #155: a date or a time is not react-hook-form's to focus, on a page that focuses the rest by it.
  it('opens a field by the field’s own way where it has one, whatever the page’s', async () => {
    const focus = jest.fn();
    const open = jest.fn();
    const steps = new Map<string, FocusChainStep | undefined>();
    function Picker() {
      steps.set('timeIn', useFocusChainStep('timeIn', false, open));
      return null;
    }
    await render(
      <FocusChainProvider order={ORDER} focus={focus}>
        <Field name="maxDepthM" steps={steps} />
        <Picker />
        <Field name="buddy" steps={steps} />
        <Bar />
      </FocusChainProvider>,
    );
    await act(() => steps.get('maxDepthM')?.onFocus());
    walk().goOn();
    expect(open).toHaveBeenCalledTimes(1);
    expect(focus).not.toHaveBeenCalled();
    await act(() => steps.get('timeIn')?.onFocus());
    walk().goOn();
    expect(focus).toHaveBeenLastCalledWith('buddy');
  });

  // #155: what a picker was given on the way in goes again on the way out.
  it('tells a field the walk has led on from it, and only the walk', async () => {
    const passed = jest.fn();
    const steps = new Map<string, FocusChainStep | undefined>();
    function Picker() {
      steps.set('timeIn', useFocusChainStep('timeIn', false, () => {}, passed));
      return null;
    }
    await render(
      <FocusChainProvider order={ORDER} focus={() => {}}>
        <Field name="maxDepthM" steps={steps} />
        <Picker />
        <Field name="buddy" steps={steps} />
        <Bar />
      </FocusChainProvider>,
    );
    await act(() => steps.get('timeIn')?.onFocus());
    await act(() => steps.get('buddy')?.onFocus());
    expect(passed).not.toHaveBeenCalled();
    await act(() => steps.get('timeIn')?.onFocus());
    walk().goBack();
    expect(passed).toHaveBeenCalledTimes(1);
  });

  // Android's dialog is not a place to stand in: the walk steps over it.
  it('steps over a field that gives no name', async () => {
    const steps = new Map<string, FocusChainStep | undefined>();
    function Dialog() {
      steps.set('timeIn', useFocusChainStep(null, false, () => {}));
      return null;
    }
    await render(
      <FocusChainProvider order={ORDER}>
        <Field name="maxDepthM" steps={steps} />
        <Dialog />
        <Bar />
      </FocusChainProvider>,
    );
    await act(() => steps.get('maxDepthM')?.onFocus());
    expect(steps.get('timeIn')).toBeUndefined();
    expect(walk()).toMatchObject({ canGoOn: false, alone: true });
  });

  it('has nowhere to go outside a chain', async () => {
    await render(<Bar />);
    expect(walk()).toMatchObject({ canGoBack: false, canGoOn: false, alone: true });
  });
});
