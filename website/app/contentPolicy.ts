/** The map's tiles, names and signs come from here, and nothing else on the website from anywhere but us. */
const MAP = 'https://tiles.openfreemap.org';

async function fingerprint(script: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script)));
  return `'sha256-${btoa(String.fromCharCode(...digest))}'`;
}

/**
 * **Only our own scripts run** (#181). A finished page is kept and handed to everybody, so it cannot
 * carry a one-time mark: a mark everybody can read lets anybody's script in. The page is written with a
 * random mark on React's and React Router's scripts instead; here each of those is told by the
 * fingerprint of its text, and the mark is taken out.
 *
 * A script without the mark is not ours. It gets no fingerprint, so the browser refuses it.
 *
 * `dives` is where a signed-in diver's own dives are: their browser asks for them itself, so that they pass
 * through nothing of ours.
 */
export async function policyFor(html: string, mark: string, dives: string): Promise<{ html: string; policy: string }> {
  const marked = ` nonce="${mark}"`;
  const inline = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].flatMap(([, attributes = '', script = '']) =>
    attributes.includes(marked) && !/\ssrc=/.test(attributes) && script !== '' ? [script] : [],
  );
  const ours = await Promise.all(inline.map(fingerprint));
  return {
    html: html.replaceAll(marked, ''),
    policy: [
      `default-src 'none'`,
      ['script-src', `'self'`, ...ours].join(' '),
      `style-src 'self'`,
      `img-src 'self' data: blob: ${MAP}`,
      `font-src 'self'`,
      `connect-src 'self' ${MAP} ${new URL(dives).origin}`,
      `worker-src 'self'`,
      `manifest-src 'self'`,
      `base-uri 'none'`,
      `form-action 'self'`,
      `frame-ancestors 'none'`,
      `object-src 'none'`,
    ].join('; '),
  };
}
