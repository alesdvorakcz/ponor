import { act, render } from '@testing-library/react-native';
import * as Linking from 'expo-linking';

import { passLinkToOtherTab } from '../platform/tabLinks';
import { OpenElsewhere } from './OpenElsewhere';

jest.mock('expo-linking', () => ({ getInitialURL: jest.fn() }));
jest.mock('../platform/tabLinks', () => ({ passLinkToOtherTab: jest.fn() }));

const getInitialURL = Linking.getInitialURL as jest.Mock;
const pass = passLinkToOtherTab as jest.Mock;
const stopWaiting = jest.fn();

const WAITING = 'Ponor is open in another tab. Close it, and your logbook opens here.';
const PASSED = 'Ponor is open in another tab, and the link was passed to it. Go back to that tab — you can close this one.';

async function show(url: string | null) {
  getInitialURL.mockResolvedValue(url);
  const t = await render(<OpenElsewhere scheme="dark" />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return t;
}

beforeEach(() => {
  getInitialURL.mockReset();
  pass.mockReset();
  pass.mockReturnValue(stopWaiting);
  stopWaiting.mockReset();
});

describe('OpenElsewhere (#26)', () => {
  it('says the logbook is open in another tab, and hands nothing on, when the tab was opened plainly', async () => {
    const t = await show('https://ponor.app/');
    expect(t.getByText(WAITING)).toBeTruthy();
    expect(pass).not.toHaveBeenCalled();
  });

  it('hands a mail link to the tab that holds the logbook, and says so once that tab answers', async () => {
    const t = await show('https://ponor.app/?code=abc');
    expect(pass).toHaveBeenCalledWith('https://ponor.app/?code=abc', expect.any(Function));
    expect(t.getByText(WAITING)).toBeTruthy();
    const answered = pass.mock.calls[0]?.[1] as () => void;
    await act(async () => answered());
    expect(t.getByText(PASSED)).toBeTruthy();
  });

  it('keeps the waiting sentence while no tab has said it took the link, and stops waiting when it goes', async () => {
    const t = await show('https://ponor.app/?code=abc');
    expect(t.getByText(WAITING)).toBeTruthy();
    await t.unmount();
    expect(stopWaiting).toHaveBeenCalled();
  });
});
