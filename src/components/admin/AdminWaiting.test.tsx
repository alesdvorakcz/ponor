import { render, screen } from '@testing-library/react-native';

import { AdminWaiting } from './AdminWaiting';

describe('AdminWaiting', () => {
  it('shows the words and the ring, and says the words to a screen reader', async () => {
    await render(<AdminWaiting text="Loading the suggestion…" />);
    expect(screen.getByText('Loading the suggestion…')).toBeTruthy();
    expect(screen.getByTestId('busy-ring')).toBeTruthy();
    expect(screen.getByLabelText('Loading the suggestion…')).toBeTruthy();
  });
});
