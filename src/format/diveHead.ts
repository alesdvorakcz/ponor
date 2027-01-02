/**
 * How wide the letters of a dive's head are at the ordinary text size, in points (`detailHeroSite`, `depthValueHero`,
 * `depthUnitHero`): the widest of each kind, so that a name said to fit does. Checked against the font itself over the
 * 12,000 words in the catalogue's names: none breaks.
 */
const letter = (one: string) => (/[fijlrt]/.test(one) ? 10 : /[mwMWÆŒ]/.test(one) ? 26 : one !== one.toLowerCase() ? 21 : 16.5);
const DIGIT = 30;
const UNIT = 10.2;
/** Between the name and the depth, and the page's air on both sides (`detailHero`). */
const AROUND = 16 + 2 * 16;

/**
 * **Whether a dive's depth stands under its place's name, and not beside it** (#267). At 54 points the depth leaves the
 * name what is left of the line, and a word that does not fit there would break in the middle: *Canterb-ury*. At a large
 * text size the two are under each other for every dive, and the sheet does it (`theme/largeText.ts`).
 */
export function depthUnderName({ name, depth, width, fontScale }: { name: string; depth: { value: string; unit: string } | null; width: number; fontScale: number }): boolean {
  if (depth === null) return false;
  const room = width - AROUND - (depth.value.length * DIGIT + (depth.unit.length + 1) * UNIT) * fontScale;
  const longest = Math.max(...name.split(/[\s-]+/).map((word) => [...word].reduce((sum, one) => sum + letter(one), 0)));
  return longest * fontScale > room;
}
