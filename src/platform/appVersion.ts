import Constants from 'expo-constants';

/**
 * **Which Ponor this is, as a bug report should name it** (#23): the version, and the build in brackets,
 * `0.1.0 (18)`. Several builds share a version (DESIGN.md §9), so the version alone does not tell them apart.
 *
 * - On an iPhone the build is the binary's own number, which EAS counts up with every production build.
 *   Its other builds (`eas.json`) carry the number the last production build had.
 * - In a browser it is the commit the site was published from (`.github/workflows/web.yml`). An export made
 *   by hand has none.
 * - On Android `expo-constants` does not know it; `expo-application` does, for when there is an Android build.
 */
export function appVersion(): string {
  const version = Constants.expoConfig?.version ?? '';
  const build = Constants.platform?.ios?.buildNumber ?? process.env.EXPO_PUBLIC_BUILD?.slice(0, 7);
  return build ? `${version} (${build})` : version;
}
