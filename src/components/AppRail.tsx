import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef } from 'react';
import { Animated, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHasDives } from '../db/useHasDives';
import { useRailFold } from '../hooks/railFoldContext';
import { RAIL_NARROW_WIDTH, RAIL_WIDTH, type Rail } from '../hooks/useWideLayout';
import { t, useT } from '../i18n';
import { onAdmin, openTab, railOffersNewDive, railTab, useRootPages, type TabName } from '../navigation/rail';
import { jsTabItems } from '../navigation/tabs';
import { pressedStyle } from '../theme/pressed';
import { themeFor } from '../theme/resolve';
import { makeStyles, screenTopInset } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { RailFoldGlyph } from './RailFoldGlyph';
import { symbolName } from './symbolName';
import { TabBarGlyph } from './TabBarGlyph';
import { useRailMotion } from './useRailMotion';

/** Exported so `symbolName.test.tsx` can pin its Android and web names. */
export const NEW_DIVE_GLYPH = { ios: 'plus', android: 'add' } as const;
/** The bar's own glyph size, so a tab looks the same on either side of 900. */
const GLYPH = 22;

export interface AppRailProps {
  scheme: ColorScheme;
  rail: Exclude<Rail, 'none'>;
  /** Whether the window has room for the whole rail, so that folding it is a choice (`canFoldRail`). */
  foldable: boolean;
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
 */
export function AppRail({ scheme, rail, foldable }: AppRailProps) {
  useT();
  const styles = makeStyles(scheme);
  const theme = themeFor(scheme);
  // Ponor can be one of several windows on an iPad, and then the window's own three buttons stand in
  // this corner: the adapted inset is the one that knows.
  const insets = useSafeAreaInsets({ cornerAdaptation: 'vertical' });
  const pages = useRootPages();
  const hasDives = useHasDives();
  const { folded, toggle } = useRailFold();
  const { open, moving } = useRailMotion(rail, folded);
  // `router.push` is not idempotent, and the button goes only once the form is on the stack: until the
  // pages have moved, a second press is the same press. **Cleared when they move, and not told by
  // comparing them with the ones pressed on**: a browser's Back hands the router its saved state, so
  // the pages after it are the very array they were before, and the button stayed dead.
  const pushed = useRef(false);
  useEffect(() => {
    pushed.current = false;
  }, [pages]);
  if (onAdmin(pages)) return null;

  // On its way between the two the rail is the whole one, squeezed: its words are there to fade.
  const narrow = rail === 'narrow' && !moving;
  /** A word while the rail is moving: on one line, so no row grows for want of room, and gone by the time there is none. */
  const passing = moving && { numberOfLines: 1, ellipsizeMode: 'clip' as const };
  const fade = moving && { opacity: open.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, 1] }) };
  const marked = railTab(pages);
  const newDive = () => {
    if (pushed.current) return;
    pushed.current = true;
    router.push('/dive/new');
  };

  return (
    <Animated.View
      testID="app-rail"
      style={[
        styles.rail,
        narrow && styles.railNarrow,
        moving && { width: open.interpolate({ inputRange: [0, 1], outputRange: [RAIL_NARROW_WIDTH, RAIL_WIDTH] }) },
        { paddingTop: screenTopInset(insets.top), paddingBottom: Math.max(24, insets.bottom) },
      ]}
    >
      {(!narrow || foldable) && (
        <View style={[styles.railBrand, (narrow || moving) && styles.railBrandNarrow]}>
          {/* Not cut to its first letter beside the glyphs alone: a *P* says nothing (the owner's call). */}
          {!narrow && (
            <Animated.Text style={[styles.railTitle, moving && styles.railTitleMoving, fade]} {...passing}>
              {t('start.mark')}
            </Animated.Text>
          )}
          {foldable && (
            <Pressable
              style={pressedStyle(styles, 'dim', styles.railFold)}
              onPress={toggle}
              accessibilityRole="button"
              accessibilityLabel={t(folded ? 'rail.unfold' : 'rail.fold')}
            >
              <RailFoldGlyph folded={folded} color={theme.fgMuted} />
            </Pressable>
          )}
        </View>
      )}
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
              onPress={() => openTab(name as TabName, pages)}
              accessibilityRole="tab"
              accessibilityLabel={title}
              // Not `accessibilityState`, which react-native-web does not draw: a device reads this one into
              // it, and a browser's screen reader hears it as it did from the bar.
              aria-selected={selected}
            >
              <TabBarGlyph icon={icon} color={selected ? theme.fg : theme.fgMuted} size={GLYPH} />
              {!narrow && (
                <Animated.Text style={[selected ? styles.railRowLabelSelected : styles.railRowLabel, fade]} {...passing}>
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
            <Animated.Text style={[styles.actionLabel, fade]} {...passing}>
              {t('form.headingNewDive')}
            </Animated.Text>
          )}
          {(narrow || moving) && (
            <Animated.View style={moving && [styles.railNewDivePlus, { opacity: open.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: 'clamp' }) }]}>
              <SymbolView name={symbolName(NEW_DIVE_GLYPH)} size={GLYPH} tintColor={theme.actionFg} />
            </Animated.View>
          )}
        </Pressable>
      )}
    </Animated.View>
  );
}
