const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
export const decoded = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity] ?? entity);

/** A page without its scripts: all that a visitor without JavaScript, and a search engine, is given. */
export async function readPage(address: string) {
  const answer = await fetch(address);
  const html = await answer.text();
  const body = html.slice(html.indexOf('<body')).replace(/<script[\s\S]*?<\/script>/g, '');
  return {
    status: answer.status,
    html,
    body,
    words: decoded(body.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '\n')).replace(/[ \n]+/g, ' '),
    links: [...body.matchAll(/<a [^>]*href="([^"]*)"/g)].map((match) => decoded(match[1] ?? '')),
  };
}
