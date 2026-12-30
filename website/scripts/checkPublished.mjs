// Asks ponor.app for the website's pages, right after they were published there (#181).
// Usage: node scripts/checkPublished.mjs https://ponor.app
//
// ponor.app is shared: the website's routes (wrangler.jsonc) stand before the browser app, which answers
// everything else. Whether a route is there shows only here, and so does what Cloudflare's settings for
// the domain do to a page on its way: they can put a script into it, and by default they rewrite every
// mail address, which would leave the contact page without one. A preview has another domain and none of it.
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

/** What is wrong, one line each. A deploy takes some seconds to be everywhere, so each is asked `tries` times. */
export async function problems({ pages, mail, ask, tries, pause }) {
  const files = new Set();
  const until = async (address, problemOf) => {
    for (let left = tries; ; left -= 1) {
      const answer = await ask(address);
      const problem = problemOf(answer);
      if (problem === null || left <= 1) return { answer, problem };
      await wait(pause);
    }
  };

  const said = await Promise.all([
    ...pages.map(async (path) => {
      const { answer, problem } = await until(path, ({ status, headers, body }) => {
        if (status !== 200 || !body.includes(`<link rel="canonical" href="https://ponor.app${path}"/>`)) return `${path} is not the website’s page (${status})`;
        if (/noindex/i.test(headers['x-robots-tag'] ?? '')) return `${path} is kept from search engines`;
        if (/cdn-cgi\/|cloudflareinsights/.test(body)) return `${path} came changed: Cloudflare’s settings for the domain wrote into it`;
        if (mail.includes(path) && !body.includes('href="mailto:')) return `${path} has no address to write to`;
        return null;
      });
      for (const [, file] of answer.body.matchAll(/(?:src|href)="(\/assets\/[^"]*)"/g)) files.add(file);
      return problem;
    }),
    until('/app/', ({ status, headers }) => (status === 200 && headers['cross-origin-opener-policy'] === 'same-origin' ? null : `/app/ is not the app (${status})`)).then(
      ({ problem }) => problem,
    ),
  ]);
  const ofFiles = await Promise.all(
    [...files].map(async (file) => {
      const isFile = ({ status, headers }) => status === 200 && !(headers['content-type'] ?? 'text/html').startsWith('text/html');
      return (await until(file, (answer) => (isFile(answer) ? null : `${file} is not the file (${answer.status})`))).problem;
    }),
  );
  return [...said, ...ofFiles].filter((problem) => problem !== null);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { textPages } = await import('../app/textPages.ts');
  const { about, contact, privacy } = textPages;
  const mail = [contact.en, contact.cs, privacy.en, privacy.cs].map((page) => page.path);
  const ask = async (address) => {
    const answer = await fetch(new URL(address, process.argv[2]), { redirect: 'manual' });
    return { status: answer.status, headers: Object.fromEntries(answer.headers), body: await answer.text() };
  };
  const said = await problems({ pages: [about.path, ...mail], mail, ask, tries: 6, pause: 5000 });
  for (const problem of said) console.error(`::error::${problem}`);
  if (said.length > 0) process.exit(1);
  console.log('The website’s pages and files are on ponor.app as they were made, and so is the app.');
}
