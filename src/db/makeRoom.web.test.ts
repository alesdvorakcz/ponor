// The browser's file by its full name: Jest resolves `./makeRoom` to the phone's, as Metro does for a
// phone. The phone's call waits for nothing and has nothing here to test.
import { makeRoom, roomBeingMade } from './makeRoom.web';

const mockExecAsync = jest.fn<Promise<void>, [string]>();
let mockOpened: Promise<{ execAsync: typeof mockExecAsync }>;
let open: () => void;

jest.mock('./client.web', () => ({ databaseWhenOpen: () => mockOpened }));

beforeEach(() => {
  mockExecAsync.mockReset().mockResolvedValue(undefined);
  mockOpened = new Promise((resolve) => {
    open = () => resolve({ execAsync: mockExecAsync });
  });
});

describe('room for the writes that follow, in the browser (#151)', () => {
  it('makes one asynchronous call to the database, once it is open', async () => {
    const asked = makeRoom();
    await Promise.resolve();
    expect(mockExecAsync).not.toHaveBeenCalled();

    open();
    await asked;
    expect(mockExecAsync).toHaveBeenCalledTimes(1);
  });

  it('never fails the write it comes before: a call that fails is only room not asked for', async () => {
    mockExecAsync.mockRejectedValue(new Error('the worker is gone'));
    open();
    await expect(makeRoom()).resolves.toBeUndefined();
  });

  // The review of PR #164: while the worker is taking room it needs the main thread, so a synchronous
  // read posted then would wait on it. `readAll` waits on this before it reads.
  it('says room is being made from the call until its answer, and not after', async () => {
    expect(roomBeingMade()).toBeNull();
    const asked = makeRoom();
    const making = roomBeingMade();
    expect(making).not.toBeNull();

    let done = false;
    void making?.then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);

    open();
    await asked;
    await making;
    expect(done).toBe(true);
    expect(roomBeingMade()).toBeNull();
  });

  it('says so until every call that is out has answered', async () => {
    let answer: () => void = () => {};
    mockExecAsync.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)));
    open();
    const first = makeRoom();
    const second = makeRoom();
    await second;
    expect(roomBeingMade()).not.toBeNull();

    answer();
    await first;
    expect(roomBeingMade()).toBeNull();
  });

  it('stops saying so after a call that failed', async () => {
    mockExecAsync.mockRejectedValue(new Error('the worker is gone'));
    open();
    await makeRoom();
    expect(roomBeingMade()).toBeNull();
  });
});
