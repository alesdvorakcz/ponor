import { typeUsername, USERNAME_MAX, usernameProblem } from './username';

describe('typeUsername (#147)', () => {
  it.each([
    ['Aleš.Dvořák', 'ales.dvorak'],
    ['JANA_D', 'jana_d'],
    ['Žluťoučký', 'zlutoucky'],
    ['jana pod vodou', 'jana pod vodou'],
    ['', ''],
  ])('makes %j %j as it is typed', (typed, kept) => {
    expect(typeUsername(typed)).toBe(kept);
  });
});

describe('usernameProblem (#147)', () => {
  it.each([
    ['jana.d', null],
    ['jana_pod_vodou', null],
    ['abc', null],
    ['diver48213', null],
    ['a'.repeat(USERNAME_MAX), null],
    ['ab', 'short'],
    ['', 'short'],
    ['jana d', 'invalid'],
    ['jána', 'invalid'],
    ['jana@example', 'invalid'],
    ['Jana', 'invalid'],
    ['a'.repeat(USERNAME_MAX + 1), 'invalid'],
    ['jana..d', 'dots'],
    ['jana._d', 'dots'],
    ['.jana', 'dots'],
    ['jana_', 'dots'],
  ])('%j is %j', (value, problem) => {
    expect(usernameProblem(value)).toBe(problem);
  });

  it('allows twenty characters, as the server does', () => {
    expect(USERNAME_MAX).toBe(20);
  });
});
