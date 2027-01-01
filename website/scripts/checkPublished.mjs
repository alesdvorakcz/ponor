// Asks ponor.app for the website's pages, right after they were published there (#181), a list and a place found
// through it among them, or with `--app` for the app, which is to stay at /app.
// Usage, after the build that was published: node scripts/checkPublished.mjs https://ponor.app [--app]
//
// ponor.app is shared: the website has the root, and two routes keep /app for the browser app
// (scripts/keepApp.mjs). Which of them answers an address shows only here, and so does what Cloudflare's
// settings for the domain do to a page on its way: they can put a script into it, and by default they rewrite
// every mail address, which would leave the contact page without one. A preview has another domain and none of it.
//
// With `--app` it ends with 3 when the website answers for the app, which is the one reason to give the root
// back, and with 1 when the app is not right for another.
import { existsSync, readdirSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const filesOf = (body, folder) => [...body.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((match) => match[1]).filter((file) => file.startsWith(folder));
const isFile = ({ status, headers }) => status === 200 && !(headers['content-type'] ?? 'text/html').startsWith('text/html');

/**
 * Asks for an address until it is right. A deploy takes some seconds to be everywhere, and until then the
 * version before it may answer, so each is asked `tries` times, a connection that failed included.
 */
const asker = ({ ask, tries, pause }) =>
  async function until(address, problemOf) {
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
const said = (answers) => answers.map(({ problem }) => problem).filter((problem) => problem !== null);
const leadsTo = (until, from, to) => until(from, ({ status, headers }) => (status >= 300 && status < 400 && headers.location === to ? null : `${from} does not lead to ${to} (${status})`));
const file = (until, address) => until(address, (answer) => (isFile(answer) ? null : `${address} is not the file (${answer.status})`));
const isWebsites = (path, body) => body.includes(`<link rel="canonical" href="https://ponor.app${path}"/>`);

/** How a line begins that says the website answers where the app should. */
export const TAKEN = 'The website answers for the app: ';

/** What is wrong with the app at `/app`, once the website has the root. `nothing` is what the website says at an address nobody has. */
export async function appProblems({ nothing, ...asking }) {
  const until = asker(asking);
  // Before that the app answers whether its addresses were kept for it or not.
  await until('/', ({ body }) => (isWebsites('/', body) ? null : 'not yet'));
  const page = (path) =>
    until(path, ({ status, headers, body }) => {
      // It says that nothing is there, or leads on as from an address outside the app's (app/routes/toApp.ts).
      if (body.includes(nothing) || headers.location?.startsWith('/app/app/')) return `${TAKEN}${path}`;
      return status === 200 && headers['cross-origin-opener-policy'] === 'same-origin' && filesOf(body, '/app/').some((one) => one.endsWith('.js')) ? null : `${path} is not the app (${status})`;
    });
  const [door, ...others] = await Promise.all([page('/app/'), page('/app/settings'), leadsTo(until, '/app', '/app/'), leadsTo(until, '/app?x=1', '/app/?x=1')]);
  const script = door.problem === null ? [await file(until, filesOf(door.answer.body, '/app/').find((one) => one.endsWith('.js')))] : [];
  return said([door, ...others, ...script]);
}

/** What the script ends with. */
export const codeOf = (wrong) => (wrong.length === 0 ? 0 : wrong.some((problem) => problem.startsWith(TAKEN)) ? 3 : 1);

/** What is wrong with the website, one line each. */
export async function problems({ pages, trails, files: loose, nothing, isBuilt, ...asking }) {
  const until = asker(asking);

  const page = ({ path, title = '', mail = false, hidden = false }) =>
    until(path, ({ status, headers, body }) => {
      // One kept from search engines has no address to tell them.
      const ours = hidden ? body.includes('<meta name="robots"') || body.includes('rel="canonical"') : isWebsites(path, body);
      if (status !== 200 || !ours) return `${path} is not the website’s page (${status})`;
      if (/noindex/i.test(headers['x-robots-tag'] ?? '')) return `${path} is kept from search engines`;
      if (body.includes('<meta name="robots" content="noindex"/>') !== hidden) return `${path} is ${hidden ? 'offered to' : 'kept from'} search engines`;
      if (/cdn-cgi\/|cloudflareinsights/.test(body)) return `${path} came changed: Cloudflare’s settings for the domain wrote into it`;
      const strange = filesOf(body, '/assets/').find((one) => !isBuilt(one));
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

  const nobody = until('/nobody-has-this', ({ status, body }) => (status === 404 && body.includes(nothing) ? null : `/nobody-has-this is not the website’s own 404 (${status})`));
  const robots = until('/robots.txt', ({ body }) => (body.includes('Sitemap: https://ponor.app/sitemap.xml') ? null : '/robots.txt does not name the sitemap'));
  const places = until('/places.json', (answer) => (isFile(answer) ? null : `/places.json is not the file (${answer.status})`));
  const centres = file(until, '/centres.json');
  // Both are made of the same list, so one with fewer sites was cut short.
  const sitemap = places.then(({ answer, problem }) =>
    until('/sitemap.xml', ({ status, body }) => {
      if (status !== 200) return `/sitemap.xml is not there (${status})`;
      const [listed, all] = [body.split('<loc>https://ponor.app/site/').length - 1, problem === null ? JSON.parse(answer.body).sites.length : null];
      return all === null || listed === all ? null : `/sitemap.xml has ${listed} sites, and /places.json ${all}`;
    }),
  );

  const [trailed, told] = await Promise.all([Promise.all(trails.map(({ from, links }) => follow(from, links))), Promise.all(pages.map(page))]);
  const found = [...told, ...trailed.flat()];
  // A page that is not right has said so already.
  const files = new Set([...loose, ...found.flatMap(({ answer, problem }) => (problem === null ? filesOf(answer.body, '/assets/') : []))]);
  const others = await Promise.all([nobody, robots, places, centres, sitemap, leadsTo(until, '/mail/icon.png', '/app/mail/icon.png'), ...[...files].map((one) => file(until, one))]);
  return said([...found, ...others]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { textPages } = await import('../app/textPages.ts');
  const { text } = await import('../app/text.ts');
  const { about, contact, privacy } = textPages;
  const withMail = [contact.en, contact.cs, privacy.en, privacy.cs];
  const pages = [
    { path: '/', title: 'dive sites in' },
    ...[about, ...withMail].map((page) => ({ path: page.path, title: page.title, mail: withMail.includes(page) })),
    { path: '/countries', title: 'countries' },
    { path: '/map', title: 'on a map' },
    { path: '/search?q=reef', title: 'dive sites', hidden: true },
  ];
  const trails = [
    { from: { path: '/regions', title: 'regions' }, links: ['/region/', '/site/'] },
    { from: { path: '/country/egypt/centres', title: 'Egypt' }, links: ['/centre/'] },
  ];
  const built = new URL('../build/client/', import.meta.url);
  const isBuilt = (file) => existsSync(fileURLToPath(new URL(`.${file}`, built)));
  // One of the sites' own (scripts/drawPictures.mjs). Without any this asks for a picture nobody has, and says so.
  const pictures = new URL('pictures/', built);
  const [picture] = existsSync(fileURLToPath(pictures)) ? readdirSync(fileURLToPath(pictures)) : [];
  const ask = async (address) => {
    const answer = await fetch(new URL(address, process.argv[2]), { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    return { status: answer.status, headers: Object.fromEntries(answer.headers), body: await answer.text() };
  };
  const asking = { nothing: text.unknown.title, ask, tries: 6, pause: 5000 };
  const ofApp = process.argv.includes('--app');
  const wrong = await (ofApp ? appProblems(asking) : problems({ pages, trails, files: ['/app/mail/icon.png', `/pictures/${picture}`], isBuilt, ...asking }));
  for (const problem of wrong) console.error(`::error::${problem}`);
  if (wrong.length > 0) process.exit(codeOf(wrong));
  console.log(ofApp ? 'The app is at ponor.app/app as it was.' : 'The website’s pages and files are on ponor.app as they were made.');
}
