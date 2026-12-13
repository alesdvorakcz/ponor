/**
 * **Room for the writes that follow, asked for while it can still be given** (#151). A phone has
 * nothing to ask for: SQLite there writes its own file, which grows as it likes. The browser's
 * sibling (`makeRoom.web.ts`) says what Safari needs and why.
 *
 * Awaited before every batch of writes that may grow the database: each batch of a pull or a push
 * (`inBatches`) and each dive of an import (`importFiles`).
 */
export function makeRoom(): Promise<void> {
  return Promise.resolve();
}

/**
 * Whether room is being made right now (#151), which a read in the browser waits on (`readAll.web.ts`).
 * Never on a phone.
 */
export function roomBeingMade(): Promise<void> | null {
  return null;
}
