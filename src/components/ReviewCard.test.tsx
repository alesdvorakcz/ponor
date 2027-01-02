import { cleanup, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { depthColorOrNull } from '../theme/depth';
import { aReview } from './admin/adminFixtures';
import { ReviewCard } from './ReviewCard';

afterEach(async () => {
  await cleanup();
});

describe('ReviewCard', () => {
  it('has who, the rating with the day, the words and the facts, and only the depth is coloured', async () => {
    await render(<ReviewCard review={aReview()} scheme="dark" units="metric" />);
    expect(screen.getByText('Ana M.')).toBeTruthy();
    expect(screen.getByText('@ana.m')).toBeTruthy();
    expect(screen.getByLabelText('4 / 5, 20 May 2026')).toBeTruthy();
    expect(screen.getByText('A fine wall, with a current on the outer side.')).toBeTruthy();
    expect(screen.getByText('33.8 m · 19 °C · visibility high · medium current')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText('33.8 m').props.style).color).toBe(depthColorOrNull(33.8, 'dark'));
  });

  it('draws no empty line for a review with neither words nor facts', async () => {
    const bare = aReview({ words: null, maxDepthM: null, waterTempC: null, visibility: null, current: null, username: null, name: null });
    await render(<ReviewCard review={bare} scheme="light" units="metric" />);
    expect(screen.getByText('A diver')).toBeTruthy();
    expect(screen.queryAllByText(/ · /u)).toEqual([]);
    expect(screen.queryByText('')).toBeNull();
  });

  it('puts updates under it, each with its day and what the page adds to it', async () => {
    const update = { id: 'u1', day: '2026-06-01', words: 'The buoy is back.', rating: 5, standing: null };
    await render(
      <ReviewCard review={aReview({ updates: [update] })} scheme="dark" units="metric" underUpdate={(one) => <Text>{`under ${one.id}`}</Text>} />,
    );
    expect(screen.getByText('Update · 1 Jun 2026')).toBeTruthy();
    expect(screen.getByLabelText('5 / 5, Update · 1 Jun 2026')).toBeTruthy();
    expect(screen.getByText('The buoy is back.')).toBeTruthy();
    expect(screen.getByText('under u1')).toBeTruthy();
  });
});
