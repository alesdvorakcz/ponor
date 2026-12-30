import type { OutsideLink, outsideLink as NativeOutsideLink } from './outsideLink';

/** What a browser may be sent to from a row. The second lock: `openWebsite.ts` and `openContact.ts` have
 * refused everything else before a row is a link. */
const LEADS_OUT = /^(?:https?|mailto|tel):/i;
const PAGE = /^https?:/i;

/**
 * **In a browser a row that leads out of the app is a real link** (#15), an `<a>` with its address, and
 * nothing else opens it. react-native-web leaves Enter on a `link` to the browser, and a browser opens
 * only a real one, so a row that merely said it was a link took the focus and then did nothing. A real one
 * can also be copied, or opened with the middle button.
 *
 * **A page gets a tab of its own.** In the app's, what stood there would be gone, a half-filled form
 * included: Back starts the app again. With `noopener` the new page has no way back into this one. A mail
 * or a call opens no page, so it gets no tab.
 */
export function outsideLink(url: string | null, _open: (url: string) => unknown): OutsideLink {
  if (url === null || !LEADS_OUT.test(url.trim())) return { accessibilityRole: 'link' };
  const href = url.trim();
  return PAGE.test(href)
    ? { accessibilityRole: 'link', href, hrefAttrs: { target: '_blank', rel: 'noopener' } }
    : { accessibilityRole: 'link', href };
}

type Assert<T extends true> = T;

/** Type-level proof that this stands in for the phone's, as `notify.web.ts`'s does. */
export type WebOutsideLinkMatchesNative = Assert<typeof outsideLink extends typeof NativeOutsideLink ? true : false>;
