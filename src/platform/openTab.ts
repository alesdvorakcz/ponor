import * as Linking from 'expo-linking';

/** Opens a page of the web outside the app: on a phone in its browser. `openWebsite.ts` decides what may be. */
export async function openTab(url: string): Promise<void> {
  await Linking.openURL(url);
}
