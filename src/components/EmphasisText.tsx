import { Text, type StyleProp, type TextStyle } from 'react-native';

/**
 * A sentence whose `<i>…</i>` runs are drawn in `emphasisStyle` (issue #46): an explanation names
 * another field inside its running text — *Visibility distance*, *Not specified* — and the board
 * set the name in italics. The app's i18n strings carry no other markup, so this recognises
 * exactly one tag and nothing else: `<b>` or a stray, unclosed `<i>` is printed as the text it is
 * rather than swallowed, because a word the diver cannot see is worse than a tag they can.
 */
export function EmphasisText({
  text,
  style,
  emphasisStyle,
}: {
  text: string;
  style: StyleProp<TextStyle>;
  emphasisStyle: StyleProp<TextStyle>;
}) {
  const parts = text.split(/(<i>.*?<\/i>)/);
  return (
    <Text style={style}>
      {parts.map((part, index) => {
        const emphasised = /^<i>(.*)<\/i>$/.exec(part);
        if (emphasised === null) return part;
        return (
          <Text key={index} style={emphasisStyle}>
            {emphasised[1]}
          </Text>
        );
      })}
    </Text>
  );
}
