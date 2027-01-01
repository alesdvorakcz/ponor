import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHasDives } from '../db/useHasDives';
import { useRailFold } from '../hooks/railFoldContext';
import { useDismiss } from '../hooks/useDismiss';
import { RAIL_HIGH_FROM, RAIL_NARROW_WIDTH, RAIL_WIDTH, type Rail } from '../hooks/useWideLayout';
import { t, useT } from '../i18n';
import { onAdmin, openTab, railOffersNewDive, railTab, useRootPages, type TabName } from '../navigation/rail';
import { jsTabItems } from '../navigation/tabs';
import { pressedStyle } from '../theme/pressed';
import { themeFor } from '../theme/resolve';
import { screenTopInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { RailFoldGlyph } from './RailFoldGlyph';
import { symbolName } from './symbolName';
import { TabBarGlyph } from './TabBarGlyph';
import { useRailMotion } from './useRailMotion';

/** Exported so `symbolName.test.tsx` can pin its Android and web names. */
export const NEW_DIVE_GLYPH = { ios: 'plus', android: 'add' } as const;
/** The bar's own glyph size, so a tab looks the same with the rail and without it. */
const GLYPH = 22;

export interface AppRailProps {
  scheme: ColorScheme;
  rail: Exclude<Rail, 'none'>;
  /**
   * Whether the window has room for the whole rail beside a page (`canFoldRail`). There, folding it
   * is the diver's lasting choice; without the room the whole rail is a drawer over the page.
   */
  foldable: boolean;
  /** Whether the rail lies over the pages now: they are the window's to take out of reach (`AppWindow`). */
  onCover: (covered: boolean) => void;
}

/**
 * **The four tabs down the left of every window that is not a phone's** (#143, DESIGN.md §0.6), in a
 * browser and on an iPad either way up, where the system's own bar steps aside for it. It stands in
 * the root layout, beside the root `Stack`, so no page covers it: a form or a site opened over the
 * tabs keeps the way to the rest, which the bar at the bottom never could.
 *
 * What it marks, when it offers *New dive* and where a press goes are `navigation/rail.ts`'s. The
 * words and glyphs are the tab bar's (`navigation/tabs.ts`), and the button says the form's own
 * title, so the rail has no words of its own to read; the fold (the owner's call) is a glyph that
 * says its own to a screen reader.
 *
 * **The fold is two things, by the room there is** (the owner's calls). From 1,100 it gives the words'
 * room to the page or takes it back, and the device remembers which. Under that, where an iPad held
 * upright is, the whole rail is a *drawer*: it opens over the page, which does not move, and folds
 * itself once a row or *New dive* is pressed, or on any way out a sheet has.
 */
export function AppRail({ scheme, rail, foldable, onCover }: AppRailProps) {
  useT();
  const styles = useStyles(scheme);
  const theme = themeFor(scheme);
  // Ponor can be one of several windows on an iPad, and then the window's own three buttons stand in
  // this corner: the adapted inset is the one that knows.
  const insets = useSafeAreaInsets({ cornerAdaptation: 'vertical' });
  // By its own height once it has been laid out. The window's is the guess until then: in a browser that
  // one is what an on-screen keyboard leaves, and the rail jumped at every field on an iPad.
  const windowHeight = useWindowDimensions().height;
  const [height, setHeight] = useState<number | null>(null);
  const low = (height ?? windowHeight) < RAIL_HIGH_FROM;
  const pages = useRootPages();
  const hasDives = useHasDives();
  const { toggle } = useRailFold();
  const over = !foldable;
  const [drawer, setDrawer] = useState(false);
  // A window that got the room has no drawer, and does not find one open when it loses it again.
  if (drawer && !over) setDrawer(false);
  const putAway = useCallback(() => setDrawer(false), []);
  useDismiss(drawer, putAway);
  const whole = over ? drawer : rail === 'full';
  const { open, moving } = useRailMotion(whole, over);
  const width = useAnimatedStyle(() => ({ width: interpolate(open.get(), [0, 1], [RAIL_NARROW_WIDTH, RAIL_WIDTH]) }));
  // The words go before their room does, and the plus is gone before they are back.
  const words = useAnimatedStyle(() => ({ opacity: interpolate(open.get(), [0, 0.35, 1], [0, 0, 1]) }));
  const plus = useAnimatedStyle(() => ({ opacity: interpolate(open.get(), [0, 0.5, 1], [1, 0, 0]) }));
  const scrim = useAnimatedStyle(() => ({ opacity: open.get() }));
  // `router.push` is not idempotent, and the button goes only once the form is on the stack: until the
  // pages have moved, a second press is the same press. **Cleared when they move, and not told by
  // comparing them with the ones pressed on**: a browser's Back hands the router its saved state, so
  // the pages after it are the very array they were before, and the button stayed dead.
  const pushed = useRef(false);
  useEffect(() => {
    pushed.current = false;
  }, [pages]);
  // Said as no the moment the rail is not drawn at all, or a page would stay out of reach with nothing on
  // screen to fold: a browser's Back can bring the admin area, and a window can become a phone's.
  const admin = onAdmin(pages);
  const covers = drawer && !admin;
  useEffect(() => {
    onCover(covers);
    return () => onCover(false);
  }, [covers, onCover]);
  if (admin) return null;

  // On its way between the two the rail is the whole one, squeezed: its words are there to fade.
  const narrow = !whole && !moving;
  /** A word while the rail is moving: on one line, so no row grows for want of room, and gone by the time there is none. */
  const passing = moving && { numberOfLines: 1, ellipsizeMode: 'clip' as const };
  const marked = railTab(pages);
  const newDive = () => {
    if (pushed.current) return;
    pushed.current = true;
    router.push('/dive/new');
    putAway();
  };

  return (
    <>
      {/* The glyphs' own width, kept for the page: the rail itself lies over it when it opens. */}
      {over && <View key="place" testID="app-rail-place" style={styles.railPlace} />}
      <Animated.View
        key="rail"
        testID="app-rail"
        accessibilityViewIsModal={drawer}
        onAccessibilityEscape={drawer ? putAway : undefined}
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
        style={[
          styles.rail,
          narrow && styles.railNarrow,
          over && styles.railOver,
          width,
          low
            ? { paddingTop: Math.max(8, insets.top), paddingBottom: Math.max(8, insets.bottom) }
            : { paddingTop: screenTopInset(insets.top), paddingBottom: Math.max(24, insets.bottom) },
        ]}
      >
        <View style={[styles.railBrand, (narrow || moving) && styles.railBrandNarrow, low && styles.railBrandLow]}>
          {/* Not cut to its first letter beside the glyphs alone: a *P* says nothing (the owner's call). */}
          {!narrow && (
            <Animated.Text style={[styles.railTitle, moving && styles.railTitleMoving, words]} {...passing}>
              {t('start.mark')}
            </Animated.Text>
          )}
          <Pressable
            style={pressedStyle(styles, 'dim', styles.railFold)}
            onPress={over ? () => setDrawer(!drawer) : toggle}
            accessibilityRole="button"
            accessibilityLabel={t(whole ? 'rail.fold' : 'rail.unfold')}
          >
            <RailFoldGlyph folded={!whole} color={theme.fgMuted} />
          </Pressable>
        </View>
        <ScrollView
          style={styles.railScroll}
          contentContainerStyle={styles.railRows}
          accessibilityRole="tablist"
          // A press with the keyboard up is a press on the tab, not on the keyboard.
          keyboardShouldPersistTaps="handled"
        >
          {jsTabItems().map(({ name, title, icon }) => {
            const selected = name === marked;
            return (
              <Pressable
                key={name}
                style={pressedStyle(styles, 'row', [styles.railRow, narrow && styles.railRowNarrow, selected && styles.railRowSelected])}
                onPress={() => {
                  openTab(name as TabName, pages);
                  putAway();
                }}
                accessibilityRole="tab"
                accessibilityLabel={title}
                // Not `accessibilityState`, which react-native-web does not draw: a device reads this one into
                // it, and a browser's screen reader hears it as it did from the bar.
                aria-selected={selected}
              >
                <TabBarGlyph icon={icon} color={selected ? theme.fg : theme.fgMuted} size={GLYPH} />
                {!narrow && (
                  <Animated.Text style={[selected ? styles.railRowLabelSelected : styles.railRowLabel, words]} {...passing}>
                    {title}
                  </Animated.Text>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
        {hasDives === true && railOffersNewDive(pages) && (
          <Pressable
            style={pressedStyle(styles, 'dim', [styles.action, (narrow || moving) && styles.railNewDiveNarrow])}
            onPress={newDive}
            accessibilityRole="button"
            accessibilityLabel={t('form.headingNewDive')}
          >
            {!narrow && (
              <Animated.Text style={[styles.actionLabel, words]} {...passing}>
                {t('form.headingNewDive')}
              </Animated.Text>
            )}
            {(narrow || moving) && (
              <Animated.View style={[moving && styles.railNewDivePlus, plus]}>
                <SymbolView name={symbolName(NEW_DIVE_GLYPH)} size={GLYPH} tintColor={theme.actionFg} />
              </Animated.View>
            )}
          </Pressable>
        )}
      </Animated.View>
      {over && (whole || moving) && (
        <Animated.View key="scrim" style={[styles.railScrim, scrim]}>
          <Pressable
            // pressable-parity: scrim
            style={styles.railScrimPress}
            onPress={putAway}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
          />
        </Animated.View>
      )}
    </>
  );
}
