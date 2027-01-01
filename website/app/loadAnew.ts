import { anotherChance } from './untilItComes';

const KEY = 'ponor-loaded-anew';
/** Trouble within this long of the last time is the same trouble, and the page would load itself for ever. */
const SAME_TROUBLE_MS = 60_000;

/** Remembers that the page is loaded anew now. Not when it has just been, nor where nothing can be remembered. */
function firstTime(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? -Infinity);
    if (Date.now() - last < SAME_TROUBLE_MS) return false;
    window.sessionStorage.setItem(KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

/** Whether there is a page to load. A browser without one would put its own in the place of what somebody reads. */
const isThere = () =>
  fetch(window.location.href, { cache: 'no-store' }).then(
    (page) => page.ok,
    () => false,
  );

/**
 * Loads the page anew for a script that did not come, once. `failed` is called when that did not help, and
 * while there is no page to load: then it waits for the connection, or the visitor, to come back.
 */
export async function loadAnew({ signal, failed }: { signal: AbortSignal; failed: () => void }): Promise<void> {
  while (!(await isThere())) {
    if (signal.aborted) return;
    failed();
    await anotherChance(signal);
  }
  if (signal.aborted) return;
  if (firstTime()) window.location.reload();
  else failed();
}

/** A file that was just put up is everywhere some seconds later. */
const MOMENT_MS = 3_000;
/** So long after the page was opened its first scripts are heard. Shorter than `SAME_TROUBLE_MS` with the moment added, or a script that fails late would have the page load itself for ever. */
const FIRST_MS = 20_000;

/**
 * The same for the page's own first scripts, in its head, because nothing of ours has started without them. While a
 * deploy goes out, a new page can name a file that one of Cloudflare's places has not got yet (seen on 2027-01-01: a
 * 404 for `ClosingBand-….js`, and the map never came). An import that fails is an `error` on the script that asks for
 * it, which is written in the page and has no address, and a style sheet has one of its own; the one that starts the rest is asked for from inside a script, and is a
 * promise nobody holds.
 *
 * Only for files of ours, and only while the page is new. A browser's extension may put scripts of its own in, and
 * somebody who is writing in the page would lose it for one of them.
 */
export const loadsAnew = `{const ours=location.origin+"/assets/";const anew=()=>{if(performance.now()>${FIRST_MS})return;setTimeout(async()=>{try{if(Date.now()-Number(sessionStorage.getItem("${KEY}")??-Infinity)<${SAME_TROUBLE_MS}||!(await fetch(location.href,{cache:"no-store"})).ok)return;sessionStorage.setItem("${KEY}",String(Date.now()));location.reload()}catch{}},${MOMENT_MS})};addEventListener("error",({target})=>{if(target instanceof HTMLScriptElement&&(target.src.startsWith(ours)||target.src===""&&target.text.includes('"/assets/'))||target instanceof HTMLLinkElement&&target.rel==="stylesheet"&&target.href.startsWith(ours))anew()},true);addEventListener("unhandledrejection",({reason})=>{const said=String(reason?.message);if(said.includes("dynamically imported module: "+ours)||said==="Importing a module script failed.")anew()})}`;
