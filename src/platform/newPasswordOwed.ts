/**
 * **Whether a diver came from a reset mail and has not saved a new password yet** (#173).
 *
 * Only a browser needs this kept outside the app's memory (`newPasswordOwed.web.ts`): a page can be
 * reloaded under the form, and the mail's link can open beside a tab that already has the app. A
 * phone runs one copy of the app, whose link state (`cloud/authLinkState.ts`) says it all, so here
 * nothing is kept, and the answer says so rather than that nothing is owed.
 */

/** `owed`: asked for and not saved. `saved`: saved since, in this tab or another. `none`: neither, for
 * this account. `notKept`: this platform keeps no record. */
export type NewPasswordOwed = 'owed' | 'saved' | 'none' | 'notKept';

/** A reset link has signed this account in. */
export function oweNewPassword(_userId: string): void {}

/** This account's new password is saved. */
export function newPasswordSaved(_userId: string): void {}

/** Nobody is asked for a new password any more, or the one account named is not: the diver signed in
 * with one, or signed out, or was turned away. Answers whether one was still owed. */
export function forgetNewPassword(_userId?: string): boolean {
  return false;
}

/** A new password is being typed, and may not be taken away however long it takes. */
export function holdNewPassword(_holding: boolean): void {}

/** The live answer for the account signed in. */
export function useNewPasswordOwed(_userId: string | null): NewPasswordOwed {
  return 'notKept';
}
