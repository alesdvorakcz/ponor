import { Platform, type KeyboardTypeOptions } from 'react-native';

/** The iPhone's pads: keyboards with no return key. */
const PADS: readonly KeyboardTypeOptions[] = ['decimal-pad', 'number-pad', 'phone-pad'];

/**
 * **What an input asks its return key to be** (#154). On the iPhone a pad has no such key, and since
 * iOS 26 one that is asked for floats over the keys on a button of its own, where the bar with the
 * arrows now stands (`KeyboardBar`). So a pad there asks for none. Android's pads have the key and no
 * bar, and keep it.
 */
export function returnKeyOn<Key extends string>(keyboardType: KeyboardTypeOptions | undefined, key: Key | undefined): Key | undefined {
  return Platform.OS === 'ios' && keyboardType !== undefined && PADS.includes(keyboardType) ? undefined : key;
}
