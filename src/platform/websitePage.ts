/**
 * **A page of the website to go back to after signing in** (#181). The website at the root of `ponor.app`
 * has no form of its own: its *Sign in* opens the app's with the page somebody was on (`?from=`), and the
 * app returns there. Only a browser has the two beside each other (`websitePage.web.ts`), so on a phone
 * there is none, whatever a link says.
 */
export function pageOfWebsite(_from: unknown): string | null {
  return null;
}

/** Opens it in place of the app. */
export function openWebsitePage(_page: string): void {}
