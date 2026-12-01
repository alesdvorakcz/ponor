import type { Notice, notify as NativeNotify } from './notify';

/**
 * The browser's notice. Web only; Metro picks this file over `notify.ts` for `--platform web`,
 * and Jest's platforms are iOS-only, so nothing here reaches a device build or a test run.
 *
 * It exists for `confirmDestructive.web.ts`'s reason: `react-native-web`'s `Alert` is an empty
 * function, so a refusal raised through it would say nothing at all. The browser's own dialogs
 * are the chrome here, as the OS alert is on a device.
 *
 * **One button or two.** `window.alert` has only *OK*, which is all a notice without an action
 * needs. A notice with an action becomes `window.confirm`, whose *OK* runs the action and whose
 * *Cancel* dismisses it — the browser draws its own labels, so `okLabel` and the action's label
 * are not shown (the same delegation `confirmDestructive.web.ts` makes). A browser that
 * suppresses dialogs answers `false`, and then the action does not run: it only ever navigates,
 * so failing closed costs nothing.
 */
export function notify({ title, body, action }: Notice): void {
  const message = `${title}\n\n${body}`;
  if (action === undefined) {
    window.alert(message);
    return;
  }
  if (window.confirm(message)) action.onPress();
}

type Assert<T extends true> = T;

/**
 * Type-level proof that the browser's notice is still substitutable for the native one — the
 * device `WebConfirmDestructiveMatchesNative` (confirmDestructive.web.ts) uses, with the same
 * blind spot it records: a field *added* to `Notice` type-checks in both files, and this one
 * would simply ignore it.
 */
export type WebNotifyMatchesNative = Assert<typeof notify extends typeof NativeNotify ? true : false>;
