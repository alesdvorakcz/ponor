import type { Config } from '@react-router/dev/config';

export default {
  ssr: true,
  // Every route is told to the browser with the page, which saves it a question per page.
  routeDiscovery: { mode: 'initial' },
} satisfies Config;
