import { act, render, screen } from '@testing-library/react-native';

import { markSuggestionSent } from '../../domain/suggestion';
import { setActiveLanguage } from '../../i18n';
import { SuggestionSentLine } from './SuggestionSentLine';

// Focus and blur by hand: the effect is captured, and the test plays the screen's focus and blur.
const mockFocus: { effect: (() => void | (() => void)) | null } = { effect: null };
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockFocus.effect = callback;
  },
}));

const SENT = 'Suggestion sent. Thank you — you see your change now, everyone else once we accept it.';
const SAVED_SITE = 'Saved for you. Everyone else still sees the site as it was.';
const SAVED_CENTRE = 'Saved for you. Everyone else still sees the centre as it was.';

/** The page comes into view: the line takes the mark, if there is one for it. */
async function focus(): Promise<void | (() => void)> {
  let blur: void | (() => void) = undefined;
  await act(async () => {
    blur = mockFocus.effect?.();
  });
  return blur;
}

it('shows the line once focused after a send, and hides it when the diver leaves', async () => {
  markSuggestionSent('s1', 'sent');
  await render(<SuggestionSentLine scheme="light" kind="site" placeId="s1" />);
  expect(screen.queryByText(SENT)).toBeNull();

  const blur = await focus();
  expect(screen.getByText(SENT)).toBeTruthy();

  await act(async () => {
    if (typeof blur === 'function') blur();
  });
  expect(screen.queryByText(SENT)).toBeNull();

  // Back in view later with no new send: nothing to say.
  await focus();
  expect(screen.queryByText(SENT)).toBeNull();
});

it('the sent line says sent or saved (#55), in the place’s own noun', async () => {
  markSuggestionSent('c1', 'sent');
  await render(<SuggestionSentLine scheme="light" kind="center" placeId="c1" />);
  const blur = await focus();
  // One sentence for both kinds: it names no place.
  expect(screen.getByText(SENT)).toBeTruthy();
  await act(async () => {
    if (typeof blur === 'function') blur();
  });

  markSuggestionSent('c1', 'saved');
  await focus();
  expect(screen.getByText(SAVED_CENTRE)).toBeTruthy();
  expect(screen.queryByText(SENT)).toBeNull();
});

it('says saved for a site', async () => {
  markSuggestionSent('s1', 'saved');
  await render(<SuggestionSentLine scheme="light" kind="site" placeId="s1" />);
  await focus();
  expect(screen.getByText(SAVED_SITE)).toBeTruthy();
});

it('says Report sent after a report (#57), in both languages', async () => {
  markSuggestionSent('s1', 'reported');
  await render(<SuggestionSentLine scheme="light" kind="site" placeId="s1" />);
  const blur = await focus();
  expect(screen.getByText('Report sent. Thank you — we’ll look at it.')).toBeTruthy();
  await act(async () => {
    if (typeof blur === 'function') blur();
  });

  setActiveLanguage('cs');
  try {
    markSuggestionSent('s1', 'reported');
    await focus();
    expect(screen.getByText('Hlášení odesláno. Děkujeme — podíváme se na to.')).toBeTruthy();
  } finally {
    setActiveLanguage('en');
  }
});

it('says both in Czech', async () => {
  setActiveLanguage('cs');
  try {
    markSuggestionSent('s1', 'saved');
    await render(<SuggestionSentLine scheme="light" kind="site" placeId="s1" />);
    const blur = await focus();
    expect(screen.getByText('Uloženo pro vás. Ostatní lokalitu vidí dál tak, jak byla.')).toBeTruthy();
    await act(async () => {
      if (typeof blur === 'function') blur();
    });
    markSuggestionSent('s1', 'sent');
    await focus();
    expect(screen.getByText('Návrh odeslán. Děkujeme — změnu vidíte hned, ostatní ji uvidí, až ji přijmeme.')).toBeTruthy();
  } finally {
    setActiveLanguage('en');
  }
});
