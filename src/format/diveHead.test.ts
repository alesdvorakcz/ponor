import { depthUnderName } from './diveHead';

const at = (name: string, over: Partial<Parameters<typeof depthUnderName>[0]> = {}) => depthUnderName({ name, depth: { value: '32.4', unit: 'm' }, width: 393, fontScale: 1, ...over });

// Each of these was measured with the font itself (#267): what is said to fit does.
it.each([
  ['a name of short words, however many', 'SS Yongala, the bow and the stern', {}, false],
  ['a word of ten letters on an ordinary phone', 'Ambassador', {}, false],
  ['the same at the largest ordinary text size', 'Ambassador', { fontScale: 1.353 }, true],
  ['the same on a phone 320 wide', 'Ambassador', { width: 320 }, true],
  ['a word of fourteen', 'Hohenwarte Eichenwäldchen', {}, true],
  ['one that a hyphen parts', 'Hohenwarte-Stausee', {}, false],
  ['ten letters with two wide ones', 'Hammerhead', {}, false],
  ['the same in capitals, which are wider', 'HAMMERHEAD', {}, true],
  ['a long word and no depth beside it', 'Hohenwarte Eichenwäldchen', { depth: null }, false],
] as const)('%s', (_case, name, over, under) => {
  expect(at(name, over)).toBe(under);
});
