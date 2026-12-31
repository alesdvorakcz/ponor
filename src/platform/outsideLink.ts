/** What makes a row a link out of the app, spread over its `Pressable`. */
export interface OutsideLink {
  readonly accessibilityRole: 'link';
  readonly onPress?: () => void;
  /** A browser's alone (`outsideLink.web.ts`): on a phone a row has no address of its own. */
  readonly href?: string;
  readonly hrefAttrs?: { readonly target: '_blank'; readonly rel: 'noopener' };
}

/**
 * **A row that leads out of Ponor** (#15): the page about privacy, a site's source, a centre's address,
 * phone, email and website. The one way a row is called a link, because in a browser it has to be a real
 * one (`outsideLink.web.ts`); on a phone it is a press that hands the address to `open`.
 *
 * `open` is given the very address a browser would follow, so the two cannot differ. Whether an address
 * may be opened at all is asked before a row is a link (`openWebsite.ts`, `openContact.ts`). `null` is a
 * link that leads nowhere for now, while its screen is busy.
 */
export function outsideLink(url: string | null, open: (url: string) => unknown): OutsideLink {
  return {
    accessibilityRole: 'link',
    onPress: () => {
      if (url !== null) open(url);
    },
  };
}
