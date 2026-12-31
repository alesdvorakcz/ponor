/**
 * A file of the website's own, asked for once in a visit, and again after it did not come. `anew` lets go of one
 * that hangs, for everybody who waits for it.
 */
export function fileInBrowser<T>(path: string, read: (value: unknown) => T): (anew?: boolean) => Promise<T> {
  let asked: { answer: Promise<T>; stop: () => void } | null = null;
  return (anew = false) => {
    if (anew) {
      asked?.stop();
      asked = null;
    }
    if (asked === null) {
      const hung = new AbortController();
      const answer = fetch(path, { signal: hung.signal }).then(async (its) => {
        if (!its.ok) throw new Error(`${path} answered ${its.status}`);
        return read(await its.json());
      });
      const mine = { answer, stop: () => hung.abort() };
      asked = mine;
      answer.catch(() => {
        if (asked === mine) asked = null;
      });
    }
    return asked.answer;
  };
}
