import { canFoldRail, fitsTwoColumns, isWide, windowLayout } from './useWideLayout';

// DESIGN.md §3: "list + detail side by side" on wide screens. The three widths are real
// devices, not arbitrary points, and are chosen to prove more than "some tablet is wide":
// a phone in portrait, an iPad mini in PORTRAIT (the narrowest tablet — still one column,
// so this isn't just "any tablet counts"), and an iPad in LANDSCAPE (the first case
// DESIGN.md actually calls for side by side).
it('is narrow on a phone and wide on a tablet', () => {
  expect(isWide(390)).toBe(false); // iPhone 17 Pro
  expect(isWide(744)).toBe(false); // iPad mini portrait — still one column
  expect(isWide(1024)).toBe(true); // iPad landscape
});

// The three widths above all sit comfortably away from wherever the threshold actually
// falls (744 -> 1024 is a 280px gap) — none of them would catch the boundary drifting by
// even 100px in either direction. This milestone's own reports name that exact shape
// ("a test at 320 and 1400 proves nothing about where the boundary actually sits") as the
// recurring gap, so it is pinned here separately, on the pixel either side of 900: 899 is
// still narrow, 900 itself already reads as wide.
it('draws the line at exactly 900px, wide inclusive', () => {
  expect(isWide(899)).toBe(false);
  expect(isWide(900)).toBe(true);
});

describe('the window (#143)', () => {
  // Each line on the pixel either side of it, with what is left for the page.
  it.each([
    [599, { wide: false, rail: 'none', pane: 599 }],
    [600, { wide: false, rail: 'narrow', pane: 528 }],
    [899, { wide: false, rail: 'narrow', pane: 827 }],
    [900, { wide: true, rail: 'narrow', pane: 828 }],
    [1099, { wide: true, rail: 'narrow', pane: 1027 }],
    [1100, { wide: true, rail: 'full', pane: 880 }],
    [1920, { wide: true, rail: 'full', pane: 1700 }],
  ] as const)('%i wide', (width, layout) => {
    expect(windowLayout(width)).toEqual(layout);
  });

  // The owner's call: an iPad has the rail whichever way it is held, so the system's bar, which it
  // would draw along the TOP of one, is a phone's alone.
  it.each([
    ['an iPhone', 393, 'none'],
    ['the widest iPhone', 440, 'none'],
    ['an iPad mini upright', 744, 'narrow'],
    ['an 11-inch iPad upright', 834, 'narrow'],
    ['a 13-inch iPad upright', 1032, 'narrow'],
    ['half of a 13-inch iPad sideways', 678, 'narrow'],
    ['the smallest iPad sideways', 1080, 'narrow'],
    ['an 11-inch iPad sideways', 1210, 'full'],
  ] as const)('on %s', (_name, width, rail) => {
    expect(windowLayout(width).rail).toBe(rail);
  });

  /** Every browser width at which `fits` answers differently than one pixel before. */
  const turns = (fits: (width: number) => boolean): number[] =>
    Array.from({ length: 2600 - 320 }, (_, i) => i + 321).filter((width) => fits(width) !== fits(width - 1));

  // The owner's call (#143): folded by hand, the rail is the narrow one and the page has its room.
  it('folded by hand gives the page the difference, where there was one to give', () => {
    expect(windowLayout(1210, true)).toEqual({ wide: true, rail: 'narrow', pane: 1138 });
    expect(windowLayout(1280, true)).toEqual({ wide: true, rail: 'narrow', pane: 1208 });
    for (const width of [393, 834, 1000]) expect(windowLayout(width, true)).toEqual(windowLayout(width));
    // Beside the list the second column comes 148 sooner.
    expect(turns((width) => fitsTwoColumns(windowLayout(width, true), true))).toEqual([1324]);
  });

  // Where there is a choice at all: the full rail has to fit.
  it('offers the fold only where the full rail fits', () => {
    expect([393, 834, 1099, 1100].map(canFoldRail)).toEqual([false, false, false, true]);
  });

  // The rail grows by 148 at 1,100 and the page shrinks by as much: with a higher line the second
  // column came at 996, went at 1,100 and came back at 1,144. One turn means it comes and stays.
  it('gives a page its second column once, and never takes it back', () => {
    expect(turns((width) => fitsTwoColumns(windowLayout(width)))).toEqual([952]);
    expect(turns((width) => fitsTwoColumns(windowLayout(width), true))).toEqual([1472]);
  });

  // Folding and the rail's own growth both stay clear of it: under 900 a page is one column.
  it('keeps one column under 900, whatever the room', () => {
    expect(fitsTwoColumns(windowLayout(890))).toBe(false);
  });
});
