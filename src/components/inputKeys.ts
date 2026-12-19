import { Platform, type KeyboardTypeOptions } from 'react-native';

/** iOS's pads: keys with no return key, and on an iPad no keyboard at all (below). */
const PADS: readonly KeyboardTypeOptions[] = ['decimal-pad', 'number-pad', 'phone-pad'];

/** A figure: no word to correct or to offer another for, which an iPad's keyboard otherwise does. */
export const isPad = (keys: KeyboardTypeOptions | undefined): keys is KeyboardTypeOptions => keys !== undefined && PADS.includes(keys);
const onIPad = () => Platform.OS === 'ios' && Platform.isPad;

/**
 * **What keys an input asks for** (#155). iPadOS 27 draws a pad as a small card floating by the field
 * and tells the app nothing of it: no bar with the arrows stood over it, the press that closed it did
 * nothing else, and a field the form had to scroll to was covered by its own pad, which stays where
 * the field was. So an iPad is asked for its keyboard on the digits' side, which stands at the foot
 * of the screen like any other.
 */
export function keysOn(keys: KeyboardTypeOptions | undefined): KeyboardTypeOptions {
  return isPad(keys) && onIPad() ? 'numbers-and-punctuation' : (keys ?? 'default');
}

/**
 * **Only what the pad would have typed.** The iPad's keyboard has letters a press away, and a figure
 * with one in it reads as no figure at all when the dive is saved (`diveFormSchema.ts`), so a slip
 * would quietly empty the field. A phone number keeps everything, as it does in a paste.
 *
 * **A figure that can be below zero keeps its minus** (`signed`: the two temperatures). The pad has no
 * such key, but a dive can come with one, and taking it off turned a corrected -3 into +3.5.
 */
export function typedOn(keys: KeyboardTypeOptions | undefined, text: string, signed = false): string {
  if (!onIPad()) return text;
  if (keys === 'decimal-pad') return (signed && text.trimStart().startsWith('-') ? '-' : '') + text.replace(/[^\d.,]/g, '');
  if (keys === 'number-pad') return text.replace(/\D/g, '');
  return text;
}

/**
 * **What an input asks its return key to be** (#154). On the iPhone a pad has no such key, and since
 * iOS 26 one that is asked for floats over the keys on a button of its own, where the bar with the
 * arrows now stands (`KeyboardBar`). So a pad there asks for none. An iPad's keys have it (`keysOn`),
 * and Android's pads have the key and no bar, and keep it.
 */
export function returnKeyOn<Key extends string>(keys: KeyboardTypeOptions | undefined, key: Key | undefined): Key | undefined {
  return Platform.OS === 'ios' && isPad(keys) && !onIPad() ? undefined : key;
}
