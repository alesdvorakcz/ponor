import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { policyFor } from './contentPolicy';

const MARK = '0f8e-mark';
const DIVES = 'https://dives.test';
const print = (script: string) => `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
const scripts = (policy: string) => /script-src ([^;]*)/.exec(policy)?.[1]?.split(' ');

describe('which scripts a page may run (#181)', () => {
  it('is our own files, and each script the page itself was written with, by its fingerprint', async () => {
    const { html, policy } = await policyFor(
      `<link rel="modulepreload" nonce="${MARK}" href="/a.js"/><script nonce="${MARK}">one("č")</script><script nonce="${MARK}" type="module" async="">two()\n</script><script nonce="${MARK}" src="/b.js"></script>`,
      MARK,
      DIVES,
    );
    expect(scripts(policy)).toEqual(["'self'", print('one("č")'), print('two()\n')]);
    expect(html).toBe(
      '<link rel="modulepreload" href="/a.js"/><script>one("č")</script><script type="module" async="">two()\n</script><script src="/b.js"></script>',
    );
  });

  it('is not a script without the mark: nobody of ours wrote it', async () => {
    const { policy } = await policyFor(`<p><script>alert(1)</script></p><script nonce="other">alert(2)</script>`, MARK, DIVES);
    expect(scripts(policy)).toEqual(["'self'"]);
  });

  it('lets in the map’s own server and the one with a diver’s own dives, and nobody else’s', async () => {
    const { policy } = await policyFor('', MARK, `${DIVES}/rest/v1/`);
    expect(policy).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https://tiles.openfreemap.org; font-src 'self'; connect-src 'self' https://tiles.openfreemap.org https://dives.test; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
    );
  });
});
