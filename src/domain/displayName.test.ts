import { NAME_MAX, nameProblem, tidyName } from './displayName';

describe('tidyName (#147)', () => {
  it.each([
    ['  Jana   Nováková ', 'Jana Nováková'],
    ['Jana\nNováková', 'Jana Nováková'],
    ['   ', ''],
    ['Петр', 'Петр'],
  ])('tidies %j to %j', (raw, tidied) => {
    expect(tidyName(raw)).toBe(tidied);
  });
});

describe('nameProblem (#147)', () => {
  it.each([
    ['Jana Nováková', null],
    ['Petr D.', null],
    ['李小龙', null],
    ['🐙 Jana', null],
    ['7', null],
    ['', null],
    ['jana@example.com', 'invalid'],
    ['...', 'invalid'],
    ['🐙', 'invalid'],
  ])('%j is %j', (name, problem) => {
    expect(nameProblem(name)).toBe(problem);
  });

  it('takes thirty characters, as the server does', () => {
    expect(NAME_MAX).toBe(30);
    expect(nameProblem('č'.repeat(NAME_MAX))).toBeNull();
    expect(nameProblem('č'.repeat(NAME_MAX + 1))).toBe('invalid');
  });
});
