import { router, Stack } from 'expo-router';
import { act, renderRouter, screen } from 'expo-router/testing-library';
import { useEffect, useState } from 'react';
import { Alert, Text } from 'react-native';

import { setActiveLanguage } from '../i18n';
import { leaveTo } from '../navigation/leaveScreen';
import { rootRouter, useRootPages, type RootPage } from '../navigation/rail';
import { useDiscardGuard } from './useDiscardGuard';

/**
 * **The real router** (`openTab.test.tsx`'s reason): what is held back, what a confirmed question
 * repeats and what happens when two pages both have something to lose are the router's answers, and
 * a mocked `usePreventRemove` would agree with any of them.
 */
let pages: readonly RootPage[] = [];
const typed = { dive: true, site: true };
const decided = { site: false };
const asked = jest.fn();
let release: () => void = () => {};

function DiveForm() {
  useDiscardGuard({ dirty: typed.dive, subject: 'dive' });
  return <Text>dive form</Text>;
}
function SiteForm() {
  const lift = useDiscardGuard({ dirty: typed.site, subject: 'site', onAsk: asked, decided: () => decided.site });
  useEffect(() => {
    release = lift;
  });
  return <Text>site form</Text>;
}
function EditForm() {
  useDiscardGuard({ dirty: true, subject: 'center', editing: true });
  return <Text>edit</Text>;
}
function Root() {
  const now = useRootPages();
  useEffect(() => {
    pages = now;
  });
  return <Stack screenOptions={{ headerShown: false }} UNSTABLE_router={rootRouter} />;
}
const APP = { _layout: Root, index: () => <Text>dives</Text>, 'dive/new': DiveForm, 'site/new': SiteForm, 'center/edit': EditForm };

const names = () => pages.map(({ name }) => name);
const go = (path: string) => act(async () => router.push(path as never));
const back = () => act(async () => router.back());
let alert: jest.SpyInstance;
const questions = () => alert.mock.calls.map(([title]) => title);
/** Answers the last question, as the platform's dialog would. */
const answer = (label: string) =>
  act(async () => {
    const [, , buttons] = alert.mock.calls.at(-1)!;
    buttons.find((button: { text: string }) => button.text === label).onPress?.();
  });

beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  Object.assign(typed, { dive: true, site: true });
  decided.site = false;
  asked.mockClear();
});
afterEach(() => {
  jest.restoreAllMocks();
  setActiveLanguage('en');
});

describe('a page with something typed on it (#143)', () => {
  it('asks before it is left, and stays when the answer is no', async () => {
    await renderRouter(APP, { initialUrl: '/' });
    await go('/site/new');
    await back();
    expect(questions()).toEqual(['Discard this site?']);
    expect(alert.mock.calls[0]![1]).toBe("What you've filled in won't be saved.");
    await answer('Keep editing');
    expect(names()).toEqual(['index', 'site/new']);
    // The page hears of the question, not of the answer: a save still waiting is taken back for it.
    expect(asked).toHaveBeenCalledTimes(1);
    // And asks again the next time.
    await back();
    expect(questions()).toHaveLength(2);
  });

  it('goes where it was going once the answer is yes', async () => {
    await renderRouter(APP, { initialUrl: '/' });
    await go('/site/new');
    await back();
    await answer('Discard');
    expect(names()).toEqual(['index']);
    expect(questions()).toHaveLength(1);
  });

  it('says nothing when there is nothing to lose', async () => {
    typed.site = false;
    await renderRouter(APP, { initialUrl: '/' });
    await go('/site/new');
    await back();
    expect(questions()).toEqual([]);
    expect(names()).toEqual(['index']);
  });

  it('speaks of the changes when the thing exists already, in Czech too', async () => {
    setActiveLanguage('cs');
    await renderRouter(APP, { initialUrl: '/' });
    await go('/center/edit');
    await back();
    expect(alert.mock.calls[0]!.slice(0, 2)).toEqual(['Zahodit změny?', 'Centrum zůstane tak, jak bylo.']);
  });
});

it('lets a save leave without a word', async () => {
  await renderRouter(APP, { initialUrl: '/' });
  await go('/site/new');
  await act(async () => {
    release();
    router.back();
  });
  expect(questions()).toEqual([]);
  expect(names()).toEqual(['index']);
});

// Reloaded in the browser, a page has nothing under it: the way out replaces it (#177).
describe('a page with nothing under it', () => {
  it('asks all the same, and goes once the answer is yes', async () => {
    await renderRouter(APP, { initialUrl: '/site/new' });
    expect(names()).toEqual(['site/new']);
    await act(async () => leaveTo('/'));
    expect(questions()).toEqual(['Discard this site?']);
    await answer('Keep editing');
    expect(names()).toEqual(['site/new']);
    await act(async () => leaveTo('/'));
    await answer('Discard');
    expect(names()).toEqual(['index']);
  });

  it('lets a save leave without a word', async () => {
    await renderRouter(APP, { initialUrl: '/site/new' });
    await act(async () => {
      release();
      leaveTo('/');
    });
    expect(questions()).toEqual([]);
    expect(names()).toEqual(['index']);
  });
});

// *Use this site* on a near-match's page closes the half-written new site under it: the diver has
// just decided, and the site they chose instead is the answer.
it('does not ask about what has been decided already', async () => {
  await renderRouter(APP, { initialUrl: '/' });
  await go('/site/new');
  decided.site = true;
  await back();
  expect(questions()).toEqual([]);
  expect(asked).not.toHaveBeenCalled();
  expect(names()).toEqual(['index']);
});

describe('two of them, one over the other', () => {
  const both = async () => {
    await renderRouter(APP, { initialUrl: '/' });
    await go('/dive/new');
    await go('/site/new');
    await act(async () => router.dismissTo('/'));
  };

  it('each asks for itself', async () => {
    await both();
    expect(questions()).toEqual(['Discard this site?']);
    await answer('Discard');
    expect(questions()).toEqual(['Discard this site?', 'Discard this dive?']);
    await answer('Discard');
    expect(names()).toEqual(['index']);
  });

  // A browser's dialog answers before it returns, so the yes to the first went round the router again
  // while it was still telling the second page about the first time, and that one was asked twice
  // (found in Chrome).
  it('the second is asked once where the answer comes at once', async () => {
    const answers = ['Discard', 'Keep editing'];
    alert.mockImplementation((_title, _body, buttons) => {
      const label = answers.shift();
      buttons.find((button: { text: string }) => button.text === label)?.onPress?.();
    });
    await both();
    expect(questions()).toEqual(['Discard this site?', 'Discard this dive?']);
    expect(names()).toEqual(['index', 'dive/new', 'site/new']);
  });

  // The way out is one act, so a no to the second question keeps both pages, and the first must not
  // be left standing without its guard.
  it('a no to the second keeps both, and both still ask at once', async () => {
    await both();
    await answer('Discard');
    await answer('Keep editing');
    expect(names()).toEqual(['index', 'dive/new', 'site/new']);
    alert.mockClear();
    await back();
    expect(questions()).toEqual(['Discard this site?']);
    expect(names()).toEqual(['index', 'dive/new', 'site/new']);
  });

  // A person thinks before they answer, and the first page took its guard back meanwhile: each yes
  // brought the other question again, and there was no way out (review of PR #172).
  it('goes after two answers, however long each takes', async () => {
    jest.useFakeTimers();
    try {
      await both();
      await act(async () => jest.advanceTimersByTime(20_000));
      await answer('Discard');
      await act(async () => jest.advanceTimersByTime(20_000));
      await answer('Discard');
      expect(questions()).toEqual(['Discard this site?', 'Discard this dive?']);
      expect(names()).toEqual(['index']);
    } finally {
      jest.useRealTimers();
    }
  });

  // What lies under the page that has been decided still has to be asked about.
  it('asks about the lower one when the upper one is decided already', async () => {
    decided.site = true;
    await both();
    expect(questions()).toEqual(['Discard this dive?']);
    await answer('Keep editing');
    expect(names()).toEqual(['index', 'dive/new', 'site/new']);
    await act(async () => router.dismissTo('/'));
    await answer('Discard');
    expect(names()).toEqual(['index']);
  });

  it('a way out that takes only the upper one asks nothing of the lower', async () => {
    await renderRouter(APP, { initialUrl: '/' });
    await go('/dive/new');
    await go('/site/new');
    await back();
    await answer('Discard');
    expect(questions()).toEqual(['Discard this site?']);
    expect(names()).toEqual(['index', 'dive/new']);
  });
});

// The swipe is switched off on the PAGE, which can outlive the form on it: a place that is gone while
// it is being edited leaves *not found* standing there, with nothing to lose (review of PR #172).
it('gives the swipe back when the form goes and its page stays', async () => {
  let gone: (gone: boolean) => void = () => {};
  function Place() {
    const [missing, setMissing] = useState(false);
    useEffect(() => {
      gone = setMissing;
    }, []);
    return missing ? <Text>not found</Text> : <EditForm />;
  }
  await renderRouter({ ...APP, 'site/edit': Place }, { initialUrl: '/' });
  await go('/site/edit');
  /** The top screen's own switch, as the native stack is handed it. */
  const swipe = () => screen.container.queryAll((n) => n.props?.gestureEnabled !== undefined && typeof n.type === 'string').at(-1)?.props.gestureEnabled;
  expect(swipe()).toBe(false);
  await act(async () => gone(true));
  expect(swipe()).toBe(true);
});

// iOS keeps its dialog up over whatever comes next: a save that lands behind it closes the page, and
// a *Discard* pressed then would take the page under it.
it('a late yes does not close the page under it', async () => {
  await renderRouter(APP, { initialUrl: '/' });
  await go('/dive/new');
  await go('/site/new');
  await back();
  await act(async () => {
    release();
    router.back();
  });
  expect(names()).toEqual(['index', 'dive/new']);
  await answer('Discard');
  expect(names()).toEqual(['index', 'dive/new']);
  expect(questions()).toEqual(['Discard this site?']);
});
