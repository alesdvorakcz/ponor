import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HONOURED_AGENTS, parseRobots, robotsVerdict } from './robots.mjs';

test('a ClaudeBot group refuses even when * allows', () => {
  const r = parseRobots('User-agent: *\nAllow: /\n\nUser-agent: ClaudeBot\nDisallow: /');
  assert.deepEqual(robotsVerdict(r, '/article'), { allowed: false, why: 'robots: claudebot disallows /' });
});
test('GPTBot and CCBot groups are not ours', () => {
  const r = parseRobots('User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /');
  assert.deepEqual(robotsVerdict(r, '/x'), { allowed: true });
});
test('longest match wins, wildcards and anchors', () => {
  const r = parseRobots('User-agent: *\nDisallow: /dive\nAllow: /dive/sites/\nDisallow: /*.pdf$');
  assert.equal(robotsVerdict(r, '/dive/sites/liberty').allowed, true);
  assert.equal(robotsVerdict(r, '/dive/shop').allowed, false);
  assert.equal(robotsVerdict(r, '/brochure.pdf').allowed, false);
  assert.equal(robotsVerdict(r, '/brochure.pdf?x=1').allowed, true);
});
test('Content-Signal ai-input=no refuses', () => {
  const r = parseRobots('User-agent: *\nContent-Signal: search=yes, ai-input=no\nAllow: /');
  assert.deepEqual(robotsVerdict(r, '/'), { allowed: false, why: 'robots: content-signal ai-input=no' });
});
test('an empty file allows everything', () => {
  assert.deepEqual(robotsVerdict(parseRobots(''), '/x'), { allowed: true });
});

test('consecutive User-agent lines share a group; a later one starts a new group', () => {
  const r = parseRobots('User-agent: a\nUser-agent: b\nDisallow: /x\nUser-agent: c\nDisallow: /y');
  assert.deepEqual(r.groups.map((g) => g.agents), [['a', 'b'], ['c']]);
});
test('a Content-Signal before any group is top-level', () => {
  const r = parseRobots('Content-Signal: ai-input=no\nUser-agent: *\nAllow: /');
  assert.deepEqual(r.signals, ['ai-input=no']);
  assert.equal(robotsVerdict(r, '/').allowed, false);
});
test('Content-Signal in a group of another vendor is not ours', () => {
  const r = parseRobots('User-agent: GPTBot\nContent-Signal: ai-input=no');
  assert.deepEqual(robotsVerdict(r, '/'), { allowed: true });
});
test('ai-input=yes and other signals do not refuse', () => {
  const r = parseRobots('User-agent: *\nContent-Signal: ai-train=no , ai-input = yes\nAllow: /');
  assert.deepEqual(robotsVerdict(r, '/'), { allowed: true });
});
test('agent tokens match case-insensitively and ignore a version suffix', () => {
  const r = parseRobots('User-agent: CLAUDEBOT/1.0\nDisallow: /news/');
  assert.deepEqual(robotsVerdict(r, '/news/x'), { allowed: false, why: 'robots: claudebot disallows /news/' });
  assert.equal(robotsVerdict(r, '/other').allowed, true);
});
test('our own agent group refuses', () => {
  const r = parseRobots('User-agent: PonorSiteResearch\nDisallow: /private');
  assert.deepEqual(robotsVerdict(r, '/private/a'), {
    allowed: false,
    why: 'robots: ponorsiteresearch disallows /private',
  });
});
test('an empty Disallow allows everything', () => {
  const r = parseRobots('User-agent: *\nDisallow:');
  assert.deepEqual(robotsVerdict(r, '/x'), { allowed: true });
});
test('comments and CRLF endings are tolerated', () => {
  const r = parseRobots('# hi\r\nUser-agent: * # all\r\nDisallow: /a # no\r\n');
  assert.deepEqual(robotsVerdict(r, '/a'), { allowed: false, why: 'robots: * disallows /a' });
});
test('equal length allow beats disallow', () => {
  const r = parseRobots('User-agent: *\nDisallow: /a\nAllow: /a');
  assert.equal(robotsVerdict(r, '/a').allowed, true);
});
test('groups of the same agent are merged', () => {
  const r = parseRobots('User-agent: claudebot\nAllow: /\n\nUser-agent: claudebot\nDisallow: /z');
  assert.equal(robotsVerdict(r, '/z').allowed, false);
});
test('regex characters in a rule are literal', () => {
  const r = parseRobots('User-agent: *\nDisallow: /a.b+c');
  assert.equal(robotsVerdict(r, '/axb+c').allowed, true);
  assert.equal(robotsVerdict(r, '/a.b+c').allowed, false);
});
test('the honoured list is the agreed one', () => {
  assert.deepEqual(HONOURED_AGENTS, ['*', 'ponorsiteresearch', 'claudebot', 'claude-user', 'claude-searchbot', 'anthropic-ai']);
});

test('a raw UTF-8 rule refuses the percent-encoded request path', () => {
  const r = parseRobots('User-agent: *\nDisallow: /články/');
  assert.equal(robotsVerdict(r, '/%C4%8Dl%C3%A1nky/x').allowed, false);
});
test('a lower-case-hex rule refuses an upper-case-hex path', () => {
  const r = parseRobots('User-agent: *\nDisallow: /%c4%8dl');
  assert.equal(robotsVerdict(r, '/%C4%8Dlanky').allowed, false);
});
test('an encoded rule refuses a raw UTF-8 request path', () => {
  const r = parseRobots('User-agent: *\nDisallow: /%C4%8Dl%C3%A1nky/');
  assert.equal(robotsVerdict(r, '/články/x').allowed, false);
});
test('an encoded slash stays distinct from a slash, and wildcards survive normalisation', () => {
  const r = parseRobots('User-agent: *\nDisallow: /a%2Fb\nDisallow: /č*.pdf$');
  assert.equal(robotsVerdict(r, '/a/b').allowed, true);
  assert.equal(robotsVerdict(r, '/a%2fb').allowed, false);
  assert.equal(robotsVerdict(r, '/%C4%8Dx.pdf').allowed, false);
});

test('many wildcards do not backtrack, and still match when they should', () => {
  const stars = '/' + '*-'.repeat(20) + 'x';
  const r = parseRobots(`User-agent: *\nDisallow: ${stars}`);
  const start = process.hrtime.bigint();
  assert.equal(robotsVerdict(r, '/' + 'a-'.repeat(100)).allowed, true);
  assert.ok(Number(process.hrtime.bigint() - start) / 1e6 < 500, 'no match, quickly');
  assert.equal(robotsVerdict(r, '/' + 'a-'.repeat(30) + 'x').allowed, false);
  const anchored = parseRobots('User-agent: *\nDisallow: /a*b*c$');
  assert.equal(robotsVerdict(anchored, '/a1b2c').allowed, false);
  assert.equal(robotsVerdict(anchored, '/a1b2c3').allowed, true);
  assert.equal(robotsVerdict(anchored, '/a1c2b').allowed, true);
});
