import { render } from '@testing-library/react-native';

import { themeFor } from '../theme/resolve';
import { FILL_IN_GLYPH, MissingTag } from './MissingTag';

function flat(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

it('shows the sentence for what is missing', async () => {
  const t = await render(<MissingTag missing={['site', 'duration']} scheme="dark" />);
  const texts = t.root!.queryAll((n) => n.type === 'Text').flatMap((n) => n.children);
  expect(texts).toContain('Missing: site, duration');
});

it('keeps to ink and surface: colour is depth and nothing else', async () => {
  const theme = themeFor('dark');
  const t = await render(<MissingTag missing={['site']} scheme="dark" />);
  const text = t.root!.queryAll((n) => n.type === 'Text')[0]!;
  expect(flat(text.props.style).color).toBe(theme.fg);
  // The tag's own box is the root, which `queryAll` does not include.
  const boxes = [t.root!, ...t.root!.queryAll(() => true)];
  expect(boxes.some((n) => flat(n.props.style).backgroundColor === theme.surface)).toBe(true);
});

it('names its pencil for both platforms', () => {
  expect(FILL_IN_GLYPH).toEqual({ ios: 'pencil', android: 'edit' });
});
