import { index, route, type RouteConfig } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('site/:place', 'routes/site.tsx'),
  route('centre/:place', 'routes/centre.tsx'),
  route('regions', 'routes/regions.tsx'),
  route('region/:region', 'routes/region.tsx'),
  route('countries', 'routes/countries.tsx'),
  route('country/:country', 'routes/country.tsx'),
  route('country/:country/centres', 'routes/centres.tsx'),
  route('map', 'routes/map.tsx'),
  route('search', 'routes/search.tsx'),
  route('places.json', 'routes/places[.]json.ts'),
  route('centres.json', 'routes/centres[.]json.ts'),
  route('about', 'routes/about.tsx'),
  route('support', 'routes/contact.tsx'),
  route('privacy', 'routes/privacy.tsx'),
  route('cs/support', 'routes/contact.cs.tsx'),
  route('cs/privacy', 'routes/privacy.cs.tsx'),
  route('sitemap.xml', 'routes/sitemap[.]xml.ts'),
  ...['app', 'mail/*', 'admin/*', 'favicon.ico'].map((path) => route(path, 'routes/toApp.ts', { id: `toApp ${path}` })),
  route('*', 'routes/unknown.tsx'),
] satisfies RouteConfig;
