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
  // The rail's two lines, on the pixel either side of each, with what is left for the page.
  it.each([
    [899, { wide: false, rail: 'none', pane: 899 }],
    [900, { wide: true, rail: 'narrow', pane: 828 }],
    [1099, { wide: true, rail: 'narrow', pane: 1027 }],
    [1100, { wide: true, rail: 'full', pane: 880 }],
    [1920, { wide: true, rail: 'full', pane: 1700 }],
  ] as const)('in a browser %i wide', (width, layout) => {
    expect(windowLayout(width, 800, true)).toEqual(layout);
    // A browser window decides by its width alone, however tall it stands.
    expect(windowLayout(width, 2000, true)).toEqual(layout);
  });

  // The owner's call: an iPad held sideways has the rail, upright it keeps the system's bar.
  it.each([
    ['an iPhone', 393, 852, { wide: false, rail: 'none', pane: 393 }],
    ['an 11-inch iPad sideways', 1210, 834, { wide: true, rail: 'full', pane: 990 }],
    ['an 11-inch iPad upright', 834, 1210, { wide: false, rail: 'none', pane: 834 }],
    ['an iPad mini sideways', 1133, 744, { wide: true, rail: 'full', pane: 913 }],
    ['the smallest iPad sideways', 1080, 810, { wide: true, rail: 'narrow', pane: 1008 }],
    // Wide, because the list fits beside the dive, and still upright, so the bar stays.
    ['a 13-inch iPad upright', 1032, 1376, { wide: true, rail: 'none', pane: 1032 }],
    ['a square window beside another app', 950, 950, { wide: true, rail: 'none', pane: 950 }],
  ] as const)('on %s', (_name, width, height, layout) => {
    expect(windowLayout(width, height, false)).toEqual(layout);
  });

  /** Every browser width at which `fits` answers differently than one pixel before. */
  const turns = (fits: (width: number) => boolean): number[] =>
    Array.from({ length: 2600 - 320 }, (_, i) => i + 321).filter((width) => fits(width) !== fits(width - 1));

  // The owner's call (#143): folded by hand, the rail is the narrow one and the page has its room.
  it('folded by hand gives the page the difference, where there was one to give', () => {
    expect(windowLayout(1210, 834, false, true)).toEqual({ wide: true, rail: 'narrow', pane: 1138 });
    expect(windowLayout(1280, 800, true, true)).toEqual({ wide: true, rail: 'narrow', pane: 1208 });
    expect(windowLayout(1000, 800, true, true)).toEqual(windowLayout(1000, 800, true));
    expect(windowLayout(834, 1210, false, true)).toEqual(windowLayout(834, 1210, false));
    // Beside the list the second column comes 148 sooner.
    expect(turns((width) => fitsTwoColumns(windowLayout(width, 800, true, true), true))).toEqual([1324]);
  });

  // Where there is a choice at all: the full rail has to fit.
  it('offers the fold only where the full rail fits', () => {
    expect([1099, 1100].map((width) => canFoldRail(windowLayout(width, 800, true), width))).toEqual([false, true]);
    expect(canFoldRail(windowLayout(1280, 800, true, true), 1280)).toBe(true);
    expect(canFoldRail(windowLayout(1032, 1376, false), 1032)).toBe(false);
  });

  // The rail grows by 148 at 1,100 and the page shrinks by as much: with a higher line the second
  // column came at 996, went at 1,100 and came back at 1,144. One turn means it comes and stays.
  it('gives a page its second column once, and never takes it back', () => {
    expect(turns((width) => fitsTwoColumns(windowLayout(width, 800, true)))).toEqual([952]);
    expect(turns((width) => fitsTwoColumns(windowLayout(width, 800, true), true))).toEqual([1472]);
  });

  // 880–899 has the room and no rail, and is still the phone's layout.
  it('keeps one column under 900, whatever the room', () => {
    expect(fitsTwoColumns(windowLayout(890, 800, true))).toBe(false);
  });
});
