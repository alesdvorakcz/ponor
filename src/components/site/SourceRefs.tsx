import { Text, View, type StyleProp, type TextStyle } from 'react-native';

import { t } from '../../i18n';
import { type Styles } from '../../theme/styles';

/** What a screen reader says for a text's source numbers — *sources 1, 2, 3*. */
export function sourceRefsLabel(numbers: readonly number[]): string {
  return t('site.sourceRefs', { list: numbers.join(', ') });
}

/**
 * **A text's raised source numbers** (#93, strip 2) — `1,2,3`, mono 9.5 muted, after the text's
 * last word. Drawn only for numbers the page's *Sources* list holds: the caller passes
 * `knownSources(…)`, so with no list there are none and nothing is drawn.
 *
 * **How it is raised:** a nested `Text` cannot be offset reliably on iOS (its baseline is the
 * line's), so the numbers ride in an inline `View` inside the paragraph, lifted by `sourceRef`'s
 * transform — which moves the drawing and leaves the line's height alone. Not a control: a 48 pt
 * target inside a sentence would part it (§0.5), and the list at the foot is where a source opens.
 */
export function SourceRefs({ numbers, styles }: { numbers: readonly number[]; styles: Styles }) {
  if (numbers.length === 0) return null;
  return (
    <View style={styles.sourceRef}>
      <Text style={styles.sourceRefText}>{numbers.join(',')}</Text>
    </View>
  );
}

/**
 * A researched text and its raised numbers as one paragraph, read to a screen reader as the text
 * and then *sources 1, 2, 3* — an inline view's own words are not part of the paragraph's.
 */
export function SourcedText({
  text,
  numbers,
  style,
  styles,
}: {
  text: string;
  numbers: readonly number[];
  style: StyleProp<TextStyle>;
  styles: Styles;
}) {
  return (
    <Text style={style} accessibilityLabel={numbers.length === 0 ? undefined : `${text} ${sourceRefsLabel(numbers)}`}>
      {text}
      <SourceRefs numbers={numbers} styles={styles} />
    </Text>
  );
}
