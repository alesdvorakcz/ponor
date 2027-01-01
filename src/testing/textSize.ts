import { Dimensions } from 'react-native';

/** Sets the diver's text size for what a test renders next: 1 is the ordinary one, 3.571 iOS's largest. */
export function setTextSize(fontScale: number): void {
  Dimensions.set({
    window: { ...Dimensions.get('window'), fontScale },
    screen: { ...Dimensions.get('screen'), fontScale },
  });
}
