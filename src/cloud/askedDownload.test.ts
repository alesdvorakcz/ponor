import { act, renderHook } from '@testing-library/react-native';

import { beginAsking, forgetAsking, useAskedDownload } from './askedDownload';
import { noteDownload } from './catalogueDownload';

beforeEach(() => {
  noteDownload(false);
  forgetAsking();
});

const now = async () => (await renderHook(() => useAskedDownload())).result;

it('is one for the app: whoever looks sees the try, and then how it ended', async () => {
  const [here, there] = [await now(), await now()];
  expect(here.current).toEqual({ running: false, answer: null });
  let end: ReturnType<typeof beginAsking> = null;
  await act(async () => { end = beginAsking(); });
  expect([here.current.running, there.current.running]).toEqual([true, true]);
  await act(async () => end?.({ kind: 'failed' }));
  expect(there.current).toEqual({ running: false, answer: { kind: 'failed' } });
  // A card that is drawn only now, on another page or for another letter, says the same.
  expect((await now()).current).toEqual({ running: false, answer: { kind: 'failed' } });
});

it('takes one try at a time', async () => {
  await act(async () => { expect(beginAsking()).not.toBeNull(); });
  await act(async () => { expect(beginAsking()).toBeNull(); });
});

it('keeps the last answer while the next try is out', async () => {
  const seen = await now();
  await act(async () => beginAsking()?.({ kind: 'failed' }));
  await act(async () => { beginAsking(); });
  expect(seen.current).toEqual({ running: true, answer: { kind: 'failed' } });
});

// The answer is about one failure. Once the download has moved, or failed anew, it says nothing of it.
it('forgets the answer when the download moves, and not that a try is out', async () => {
  const seen = await now();
  await act(async () => noteDownload(true));
  await act(async () => beginAsking()?.({ kind: 'failed' }));
  await act(async () => { beginAsking(); });
  await act(async () => noteDownload(false));
  expect(seen.current).toEqual({ running: true, answer: null });
});

// A page lands, and then the same try fails: the engine says both before the try has ended.
it('says so of a try that brought a part and then failed', async () => {
  const seen = await now();
  await act(async () => noteDownload(true));
  let end: ReturnType<typeof beginAsking> = null;
  await act(async () => { end = beginAsking(); });
  await act(async () => noteDownload(false));
  await act(async () => noteDownload(true));
  await act(async () => end?.({ kind: 'failed' }));
  expect(seen.current).toEqual({ running: false, answer: { kind: 'failed' } });
});

it('hears nothing more of a try that was forgotten', async () => {
  const seen = await now();
  let end: ReturnType<typeof beginAsking> = null;
  await act(async () => { end = beginAsking(); });
  await act(async () => forgetAsking());
  await act(async () => end?.({ kind: 'failed' }));
  expect(seen.current).toEqual({ running: false, answer: null });
});
