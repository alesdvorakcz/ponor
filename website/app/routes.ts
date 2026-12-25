import { index, route, type RouteConfig } from '@react-router/dev/routes';

export default [
  // The front page has its own plan. Without a route of its own `/` is an empty page that says 200.
  index('routes/unknown.tsx', { id: 'front' }),
  route('site/:place', 'routes/site.tsx'),
  route('*', 'routes/unknown.tsx'),
] satisfies RouteConfig;
