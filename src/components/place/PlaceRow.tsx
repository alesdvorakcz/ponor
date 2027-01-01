import { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { pressedStyle } from '../../theme/pressed';
import { type Styles } from '../../theme/styles';

/**
 * **One place in a list of places**: its name, never truncated, a muted line under it, and at the end
 * whatever the list has to say about it — a figure, a distance, a check.
 *
 * One drawing for the picker's lists (§0.6, *Choose a site*) and for the sites on a centre's page (#196).
 * Where a press goes is the caller's, and so is what it says about it (`pressableParity.test.ts`).
 */
export function PlaceRow({
  name,
  meta,
  end,
  selected,
  styles,
  onPress,
}: {
  name: string;
  meta: ReactNode;
  end: ReactNode;
  /** Whether this is the place chosen, in a list that chooses one; left out anywhere else. */
  selected?: boolean;
  styles: Styles;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.pickerRow)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
    >
      <View style={styles.pickerRowBody}>
        <Text style={styles.pickerRowName}>{name}</Text>
        {meta !== null && <Text style={styles.pickerRowMeta}>{meta}</Text>}
      </View>
      {end}
    </Pressable>
  );
}
