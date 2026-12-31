// Asks ponor.app for the website's pages, right after they were published there (#181), a list and a place found
// through it among them.
// Usage, after the build that was published: node scripts/checkPublished.mjs https://ponor.app
//
// ponor.app is shared: the website's routes (wrangler.jsonc) stand before the browser app, which answers
// everything else. Whether a route is there shows only here, and so does what Cloudflare's settings for
// the domain do to a page on its way: they can put a script into it, and by default they rewrite every
// mail address, which would leave the contact page without one. A preview has another domain and none of it.
import { existsSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const filesOf = (body, folder) => [...body.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((match) => match[1]).filter((file) => file.startsWith(folder));
const isFile = ({ status, headers }) => status === 200 && !(headers['content-type'] ?? 'text/html').startsWith('text/html');

/**
 * What is wrong, one line each. A deploy takes some seconds to be everywhere, and until then the version
 * before it may answer, so each is asked `tries` times, a connection that failed included.
 */
export async function problems({ pages, trail, files: loose, isBuilt, ask, tries, pause }) {
  const until = async (address, problemOf) => {
    for (let left = tries; ; left -= 1) {
      let answer = null;
      let problem;
      try {
        answer = await ask(address);
        problem = problemOf(answer);
      } catch (error) {
        problem = `${address} did not answer: ${error.message}`;
      }
      if (problem === null || left <= 1) return { answer, problem };
      await wait(pause);
    }
  };

  const page = ({ path, title = '', mail = false, hidden = false }) =>
    until(path, ({ status, headers, body }) => {
      // One kept from search engines has no address to tell them.
      const ours = hidden ? body.includes('<meta name="robots"') || body.includes('rel="canonical"') : body.includes(`<link rel="canonical" href="https://ponor.app${path}"/>`);
      if (status !== 200 || !ours) return `${path} is not the website’s page (${status})`;
      if (/noindex/i.test(headers['x-robots-tag'] ?? '')) return `${path} is kept from search engines`;
      if (body.includes('<meta name="robots" content="noindex"/>') !== hidden) return `${path} is ${hidden ? 'offered to' : 'kept from'} search engines`;
      if (/cdn-cgi\/|cloudflareinsights/.test(body)) return `${path} came changed: Cloudflare’s settings for the domain wrote into it`;
      const strange = filesOf(body, '/assets/').find((file) => !isBuilt(file));
      if (strange !== undefined) return `${path} is another version’s: it asks for ${strange}`;
      if (!(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(body)?.[1] ?? '').includes(title)) return `${path} does not say ${title}`;
      if (mail && !body.includes('href="mailto:')) return `${path} has no address to write to`;
      return null;
    });
  // Real places come and go, so the way to one is found as a visitor finds it.
  const follow = async (from, [link, ...others]) => {
    const answered = await page(from);
    if (link === undefined || answered.problem !== null) return [answered];
    const next = new RegExp(`<a [^>]*href="(${link}[^"]*)"`).exec(answered.answer.body)?.[1];
    return [answered, ...(next === undefined ? [{ answer: null, problem: `${from.path} leads to no ${link}` }] : await follow({ path: next }, others))];
  };

  const [app, door, trailed, ...told] = await Promise.all([
    until('/app/', ({ status, headers, body }) =>
      status === 200 && headers['cross-origin-opener-policy'] === 'same-origin' && filesOf(body, '/app/').some((file) => file.endsWith('.js')) ? null : `/app/ is not the app (${status})`,
    ),
    until('/', ({ status, headers }) => (status === 302 && headers.location === '/app/' ? null : `/ does not lead to the app (${status})`)),
    follow(trail.from, trail.links),
    ...pages.map(page),
  ]);
  const said = [...told, ...trailed];

  // A page that is not right has said so already.
  const files = new Set(loose);
  for (const file of said.flatMap(({ answer, problem }) => (problem === null ? filesOf(answer.body, '/assets/') : []))) files.add(file);
  if (app.problem === null) files.add(filesOf(app.answer.body, '/app/').find((file) => file.endsWith('.js')));
  const ofFiles = await Promise.all([...files].map((file) => until(file, (answer) => (isFile(answer) ? null : `${file} is not the file (${answer.status})`))));
  return [app, door, ...said, ...ofFiles].map(({ problem }) => problem).filter((problem) => problem !== null);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { textPages } = await import('../app/textPages.ts');
  const { about, contact, privacy } = textPages;
  const withMail = [contact.en, contact.cs, privacy.en, privacy.cs];
  const pages = [
    ...[about, ...withMail].map((page) => ({ path: page.path, title: page.title, mail: withMail.includes(page) })),
    { path: '/countries', title: 'countries' },
    { path: '/map', title: 'on a map' },
    { path: '/search?q=reef', title: 'dive sites', hidden: true },
  ];
  const trail = { from: { path: '/regions', title: 'regions' }, links: ['/region/', '/site/'] };
  const built = new URL('../build/client/', import.meta.url);
  const isBuilt = (file) => existsSync(fileURLToPath(new URL(`.${file}`, built)));
  const ask = async (address) => {
    const answer = await fetch(new URL(address, process.argv[2]), { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    return { status: answer.status, headers: Object.fromEntries(answer.headers), body: await answer.text() };
  };
  const said = await problems({ pages, trail, files: ['/places.json'], isBuilt, ask, tries: 6, pause: 5000 });
  for (const problem of said) console.error(`::error::${problem}`);
  if (said.length > 0) process.exit(1);
  console.log('The website’s pages and files are on ponor.app as they were made, and so is the app.');
}
