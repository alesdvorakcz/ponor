import config from '../../app.config';

/**
 * **What iOS shows when Ponor first asks for the location** — `expo-location`'s
 * `locationWhenInUsePermission`, built into Info.plist. Since #30 the picker's map can ask too, so
 * the sentence says *find* places near you, which covers the list and the map alike.
 */
it('says what the location is asked for, list and map alike', () => {
  const plugin = (config.plugins ?? []).find((entry) => Array.isArray(entry) && entry[0] === 'expo-location');
  expect(Array.isArray(plugin) ? (plugin[1] as { locationWhenInUsePermission: string }).locationWhenInUsePermission : null).toBe(
    'Ponor uses your location only when you ask: to pin a new dive site or centre where you are, or to find places near you.',
  );
});
