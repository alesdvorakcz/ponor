// robots.txt rules for the page reader. We honour more than the strict standard asks for: the
// wildcard group, our own agent and every Claude agent group, plus Content-Signal ai-input=no,
// because an AI researcher reading a site is exactly what that signal speaks to. Other vendors'
// groups (GPTBot, CCBot, ...) are about their crawlers, not about us.

export const HONOURED_AGENTS = [
  '*',
  'ponorsiteresearch',
  'claudebot',
  'claude-user',
  'claude-searchbot',
  'anthropic-ai',
];

// "ClaudeBot/1.0" in a group line names the same agent as "claudebot".
function agentToken(value) {
  return value.split('/')[0].trim().toLowerCase();
}

function signalsOf(value) {
  return value
    .split(',')
    .map((pair) => pair.replace(/\s+/g, '').toLowerCase())
    .filter((pair) => pair.includes('='));
}

export function parseRobots(txt) {
  const groups = [];
  const signals = [];
  let current = null;
  let collectingAgents = false;
  for (const raw of String(txt).split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      // Consecutive User-agent lines share one group; one after a rule opens the next group.
      if (!collectingAgents || !current) {
        current = { agents: [], rules: [], signals: [] };
        groups.push(current);
      }
      current.agents.push(agentToken(value));
      collectingAgents = true;
    } else if (field === 'allow' || field === 'disallow') {
      collectingAgents = false;
      if (current) current.rules.push({ allow: field === 'allow', path: value });
    } else if (field === 'content-signal') {
      collectingAgents = false;
      (current ? current.signals : signals).push(...signalsOf(value));
    }
  }
  return { groups, signals };
}

// RFC 9309 compares in canonical percent-encoded form: non-ASCII becomes UTF-8 octets and escape
// hex is upper-case, so a raw "/články/" rule meets the "/%C4%8D..." path a URL carries. Existing
// escapes (even %2F) stay encoded, and "*" and "$" are plain ASCII so rules keep their meaning.
function canonicalPath(value) {
  return value
    .replace(/[^\x00-\x7f]/gu, (ch) => {
      try {
        return encodeURIComponent(ch);
      } catch {
        return ch; // a lone surrogate has no UTF-8 form
      }
    })
    .replace(/%[0-9a-f]{2}/gi, (esc) => esc.toUpperCase());
}

// A glob matcher, not a RegExp: both the pattern (robots.txt) and the path (a redirect target) are
// site-controlled, and "*" as ".*" backtracks exponentially. Literal segments are found in order
// with indexOf, so the work stays linear in the path.
function patternMatches(path, rawPattern) {
  const pattern = canonicalPath(rawPattern);
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  const first = parts[0];
  if (!path.startsWith(first)) return false;
  if (parts.length === 1) return !anchored || path === first;
  let pos = first.length;
  for (const part of parts.slice(1, -1)) {
    const at = path.indexOf(part, pos);
    if (at < 0) return false;
    pos = at + part.length;
  }
  const last = parts[parts.length - 1];
  if (anchored) return path.length - last.length >= pos && path.endsWith(last);
  return path.indexOf(last, pos) >= 0;
}

// The longest matching rule decides; on a tie, allow wins. An empty path never matches.
function refusingRule(rules, path) {
  let best = null;
  for (const rule of rules) {
    if (!rule.path || !patternMatches(canonicalPath(path), rule.path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) {
      best = rule;
    }
  }
  return best && !best.allow ? best : null;
}

export function robotsVerdict(parsed, pathWithQuery) {
  for (const agent of HONOURED_AGENTS) {
    // Several groups naming one agent count as one (RFC 9309 merges them).
    const mine = parsed.groups.filter((g) => g.agents.includes(agent));
    if (mine.length === 0) continue;
    const rule = refusingRule(mine.flatMap((g) => g.rules), pathWithQuery);
    if (rule) return { allowed: false, why: `robots: ${agent} disallows ${rule.path}` };
  }
  const honoured = parsed.groups.filter((g) => g.agents.some((a) => HONOURED_AGENTS.includes(a)));
  const all = [...parsed.signals, ...honoured.flatMap((g) => g.signals)];
  if (all.includes('ai-input=no')) return { allowed: false, why: 'robots: content-signal ai-input=no' };
  return { allowed: true };
}
