import { route, type RouteConfig } from '@react-router/dev/routes';

export default [route('site/:place', 'routes/site.tsx'), route('*', 'routes/unknown.tsx')] satisfies RouteConfig;
