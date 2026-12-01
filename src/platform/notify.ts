import { Alert } from 'react-native';

export interface Notice {
  /** What happened, in the dialog's own title slot. */
  title: string;
  /** Why, and what to do about it, under the title. */
  body: string;
  /** The label on the button that dismisses it. */
  okLabel: string;
  /** One thing the diver can do from here instead of only dismissing it — *Show dive #47*. */
  action?: { label: string; onPress: () => void };
}

/**
 * **The one owner of "tell the diver something went nowhere, and why"** — a refusal that wrote
 * nothing (issue #25: a file that is not an export, one already on another dive). It is
 * `confirmDestructive.ts`'s sibling and for the same reason a module of its own: *where* the
 * dialog is drawn is a platform question, and no screen should have to know the answer
 * (`notify.web.ts` is the browser's).
 *
 * On a device it is the platform `Alert`, chrome the app does not draw, which keeps §0.1 intact
 * the way the destructive confirmation does. The optional action comes first and *OK* last as
 * the `cancel` style, so the platform places and weights them as it places any dialog's way out.
 */
export function notify({ title, body, okLabel, action }: Notice): void {
  Alert.alert(title, body, [
    ...(action === undefined ? [] : [{ text: action.label, onPress: action.onPress }]),
    { text: okLabel, style: 'cancel' as const },
  ]);
}
