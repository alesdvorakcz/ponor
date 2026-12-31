import { index, route, type RouteConfig } from '@react-router/dev/routes';

export default [
  // The front page has its own plan. Without a route of its own `/` is an empty page that says 200.
  index('routes/unknown.tsx', { id: 'front' }),
  route('site/:place', 'routes/site.tsx'),
  route('regions', 'routes/regions.tsx'),
  route('region/:region', 'routes/region.tsx'),
  route('countries', 'routes/countries.tsx'),
  route('country/:country', 'routes/country.tsx'),
  route('map', 'routes/map.tsx'),
  route('search', 'routes/search.tsx'),
  route('places.json', 'routes/places[.]json.ts'),
  route('about', 'routes/about.tsx'),
  route('support', 'routes/contact.tsx'),
  route('privacy', 'routes/privacy.tsx'),
  route('cs/support', 'routes/contact.cs.tsx'),
  route('cs/privacy', 'routes/privacy.cs.tsx'),
  route('*', 'routes/unknown.tsx'),
] satisfies RouteConfig;
