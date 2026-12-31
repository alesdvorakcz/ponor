import { outsideLink } from './outsideLink';

describe('a row that leads out of the app, on a phone (#15)', () => {
  it('is announced as a link, and a press opens the address it was given', () => {
    const open = jest.fn();
    const link = outsideLink('https://ponor.app/privacy', open);
    expect(link.accessibilityRole).toBe('link');
    // A phone has no use for an address on the row itself.
    expect(link).not.toHaveProperty('href');
    link.onPress?.();
    expect(open.mock.calls).toEqual([['https://ponor.app/privacy']]);
  });

  it('opens nothing where there is nowhere to go', () => {
    const open = jest.fn();
    outsideLink(null, open).onPress?.();
    expect(open).not.toHaveBeenCalled();
  });
});
