import { forwardRef, useCallback, useRef } from 'react';
import { type TextInputInstance } from 'react-native';

import { useFocusChainStep } from './FocusChain';
import { FormField, type FormFieldProps } from './FormField';

/**
 * A `FormField` with a place in its page's walk (#154, `FocusChain`): the arrows over the keys and the
 * return key step through these in the page's order. `name` is its place there, not what it is
 * called. The dive form's own rows do the same through react-hook-form (`DiveFormTextField`).
 *
 * A return key of the field's own (sign-in's *go*) stays.
 */
export const WalkField = forwardRef<TextInputInstance, FormFieldProps & { name: string }>(function WalkField({ name, ...field }, ref) {
  const input = useRef<TextInputInstance | null>(null);
  const attach = useCallback(
    (node: TextInputInstance | null) => {
      input.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref !== null) ref.current = node;
    },
    [ref],
  );
  const step = useFocusChainStep(name, field.multiline !== true, () => input.current?.focus());
  return <FormField ref={attach} {...step} {...field} />;
});
