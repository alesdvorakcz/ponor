import { databaseWhenOpen } from './client.web';
import type { makeRoom as nativeMakeRoom } from './makeRoom';

/**
 * **The browser's room for the writes that follow** (#151).
 *
 * In the browser the database is wa-sqlite in a worker, kept in the browser's private file system
 * (OPFS), and every synchronous call holds the main thread in a busy wait until the worker answers
 * (`client.web.ts`). In Safari a file may only grow within the capacity WebKit has granted it, and
 * asking for more goes through the main thread while the worker waits. A synchronous write that has
 * to grow the file therefore waits on a main thread that is waiting on it, until expo-sqlite gives
 * up after 15 s: the tab takes no input for that long, the write is reported as failed, and the
 * worker makes it anyway a moment later. On a first launch that was a minute in all.
 *
 * WebKit keeps the capacity it grants for as long as the file is open. So expo-sqlite's worker is
 * patched (`patches/expo-sqlite+*.patch`) to ask for room — 4 MiB past each file's end — whenever it
 * answers an **asynchronous** call, which is when the main thread is free to pass the request on.
 * The database opens asynchronously, so it starts with room. This is the other half: one
 * asynchronous call, which does nothing else, before every batch of writes that may use the room up.
 * The patched worker asks again only when less than half of it is left, so most of these cost one
 * round trip to the worker and nothing more.
 *
 * Other browsers grant room from the worker itself, and there this is a round trip that changes
 * nothing.
 *
 * **It never fails.** It only asks ahead; a call that fails is room not asked for, and the write that
 * follows still runs and reports its own failure if it has one. Failing here would turn the one into
 * the other, and stop an import or a pull over a call that wrote nothing.
 */
export async function makeRoom(): Promise<void> {
  try {
    const database = await databaseWhenOpen();
    await database.execAsync('SELECT 1');
  } catch {
    // Room not asked for; see above.
  }
}

type Assert<T extends true> = T;

/** The browser's call is the phone's, as `WebReadAllMatchesNative` proves for `readAll`. */
export type WebMakeRoomMatchesNative = Assert<typeof makeRoom extends typeof nativeMakeRoom ? true : false>;
