import { outsideLink } from './outsideLink.web';

const open = jest.fn();

describe('a row that leads out of the app, in a browser (#15)', () => {
  // react-native-web leaves Enter on a `link` to the browser, and a browser opens only a real one: a
  // block that merely says it is a link took the focus and then did nothing.
  it('is a real link, and nothing else opens it', () => {
    expect(outsideLink('https://ponor.app/privacy', open)).toEqual({
      accessibilityRole: 'link',
      href: 'https://ponor.app/privacy',
      // In the app's own tab, what was typed on the page would be lost: a new account's address and password.
      hrefAttrs: { target: '_blank', rel: 'noopener' },
    });
    expect(open).not.toHaveBeenCalled();
  });

  // A mail or a call opens no page: a tab for it would be left empty.
  it.each(['mailto:info@ponorka.example', 'tel:+420123456789'])('hands over %s without a tab', (url) => {
    expect(outsideLink(url, open)).toEqual({ accessibilityRole: 'link', href: url });
  });

  // While the screen is busy there is nowhere to go. And the text is another diver's: `openWebsite` and
  // `openContact` refuse these before a row is a link at all, and this is the second lock.
  it.each([null, 'javascript:alert(1)', 'data:text/html,hi', 'ponor://dive/1', 'ponorka.example'])('leads nowhere for %p', (url) => {
    expect(outsideLink(url, open)).toEqual({ accessibilityRole: 'link' });
  });
});
