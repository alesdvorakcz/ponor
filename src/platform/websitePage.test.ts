import { pageOfWebsite } from './websitePage';

it('a phone has no page of the website to go back to, whatever a link says (#181)', () => {
  expect(pageOfWebsite('/map')).toBeNull();
});
