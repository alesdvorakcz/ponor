import { render, type RenderResult } from '@testing-library/react-native';
import { View } from 'react-native';

import { EmphasisText } from './EmphasisText';

const PLAIN = { color: 'plain' };
const EMPHASIS = { color: 'emphasis' };

const renderText = (text: string) =>
  render(
    <View>
      <EmphasisText text={text} style={PLAIN} emphasisStyle={EMPHASIS} />
    </View>,
  );

/** Each Text node's own string children, with the style it was given, outermost first. */
function runs(t: RenderResult): { text: string; style: unknown }[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : []).map((n) => ({
    text: n.children.filter((c): c is string => typeof c === 'string').join(''),
    style: n.props.style,
  }));
}

it('renders plain text as one run in the plain style', async () => {
  const t = await renderText('Stamped on the neck of the cylinder.');
  expect(runs(t)).toEqual([{ text: 'Stamped on the neck of the cylinder.', style: PLAIN }]);
});

it('renders an <i> run nested, in the emphasis style', async () => {
  const t = await renderText('put them in <i>Visibility distance</i> too.');
  expect(runs(t)).toEqual([
    { text: 'put them in  too.', style: PLAIN },
    { text: 'Visibility distance', style: EMPHASIS },
  ]);
});

it('renders two emphasised runs', async () => {
  const t = await renderText('<i>A</i> and <i>B</i>');
  expect(runs(t).map((r) => [r.text, r.style])).toEqual([
    [' and ', PLAIN],
    ['A', EMPHASIS],
    ['B', EMPHASIS],
  ]);
});

it('prints an unmatched <i> as text rather than dropping it', async () => {
  const t = await renderText('a <i>b');
  expect(runs(t)).toEqual([{ text: 'a <i>b', style: PLAIN }]);
});

it('treats no other tag as markup', async () => {
  const t = await renderText('<b>x</b>');
  expect(runs(t)).toEqual([{ text: '<b>x</b>', style: PLAIN }]);
});
