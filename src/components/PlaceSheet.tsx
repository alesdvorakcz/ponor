import { useRef, type ReactNode } from 'react';
import { Pressable, Text, View, type LayoutRectangle } from 'react-native';

import { t } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';

/**
 * **The sheet a mark on the Map opens, whichever mark it is** (issue #158, the owner's pick 4 A): the
 * place's name and the way out, then what there is to say about it, then the way to its page.
 *
 * Until #158 only the diver's own places had one, and a catalogue mark went straight to its page
 * (M3f), on the reasoning that a sheet over a catalogue row would be the page's facts in two places.
 * It is a look before leaving the map: one line, three lines of what the place is, and the page one
 * press further. The line is the same on every sheet (`formatSiteGlance`), so it cannot say something
 * else about a place once you have dived it.
 *
 *  · `figures`: the diver's dives there in one line; null for a place they have not dived. A muted mono
 *    line, and `line` takes its place and its face when there are none.
 *  · `text`: the start of the description. Not drawn beside a list of dives, which is what the diver
 *    opened that sheet for.
 *  · `children`: that list. It brings its own foot, so `footInset` is only for a sheet without one.
 *
 * It stands over the bottom of the map and never takes more than half of it (`mapSheet`); in a wide
 * window it is a card in the corner (`card`, #143). `onStand` is how the screen learns how much of the
 * map it covers: **once, when the sheet first stands** (review of PR #187). A window turned on its side or
 * a dive arriving by a sync lays it out again, and by then the map may be where the diver put it. Give it
 * a `key` of its place, or the next place's sheet would not report.
 */
export function PlaceSheet({
  scheme,
  card,
  name,
  figures,
  line,
  text,
  action,
  footInset,
  onClose,
  onStand,
  children,
}: {
  scheme: ColorScheme;
  card: boolean;
  name: string;
  figures: string | null;
  line: string | null;
  text: string | null;
  action: ReactNode;
  footInset: number;
  onClose: () => void;
  onStand: (layout: LayoutRectangle) => void;
  children?: ReactNode;
}) {
  const styles = useStyles(scheme);
  // A caller's `cond && <List />` hands in `false` for no list.
  const listed = Boolean(children);
  const stood = useRef(false);
  return (
    <View style={[styles.mapSheetPlace, card && styles.mapCardPlace]} pointerEvents="box-none">
      <View
        style={[styles.mapSheet, card && styles.mapCard, !listed && { paddingBottom: footInset }]}
        onLayout={(event) => {
          if (stood.current) return;
          stood.current = true;
          onStand(event.nativeEvent.layout);
        }}
      >
        <View style={styles.mapSheetHeader}>
          <Text style={styles.mapSheetTitle}>{name}</Text>
          {/* §0.6's one treatment for leaving, shared with the dive detail's back control and the form's
              `‹ Cancel` through `backControl` (theme/styles.ts). */}
          <Pressable
            style={pressedStyle(styles, 'dim', styles.mapSheetClose)}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('map.closeSheet', { name })}
          >
            <Text style={styles.mapSheetCloseLabel}>{t('common.close')}</Text>
          </Pressable>
        </View>
        {figures !== null && <Text style={styles.mapSheetSummary}>{figures}</Text>}
        {line !== null && <Text style={figures === null ? styles.mapSheetSummary : styles.mapSheetFacts}>{line}</Text>}
        {text !== null && (
          <Text style={styles.mapSheetText} numberOfLines={3}>
            {text}
          </Text>
        )}
        {action}
        {children}
      </View>
    </View>
  );
}
