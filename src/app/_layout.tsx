import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AuthLinks } from '../cloud/AuthLinks';
import { useLinkPageHolding } from '../cloud/linkPage';
import { SyncTriggers } from '../cloud/syncTriggers';
import { AppWindow } from '../components/AppWindow';
import { OpenElsewhere } from '../components/OpenElsewhere';
import { SentencePage } from '../components/SentencePage';
import { StartPage } from '../components/StartPage';
import { useMigrations, useOpenElsewhere } from '../db/client';
import { OlderThanLogbook } from '../db/olderThanLogbook';
import { RailFoldProvider } from '../hooks/railFold';
import { t } from '../i18n';
import { LanguageSync } from '../i18n/LanguageSync';
import { rootRouter } from '../navigation/rail';
import { resolveScheme, themeFor } from '../theme/resolve';

export default function RootLayout() {
  const scheme = resolveScheme(useColorScheme());
  const theme = themeFor(scheme);

  const { success, error } = useMigrations();
  // A second browser tab waits for the first, which holds the logbook (db/client.web.ts, #26), and
  // says so rather than showing nothing, or does what a mail's link is for (#173). It stays for a
  // password being typed there even when the logbook has come to this tab. Never on a phone.
  const openElsewhere = useOpenElsewhere();
  const linkPageHolding = useLinkPageHolding();
  // An older page of the web app over a logbook a newer one has had (#142). Never on a phone.
  if (error instanceof OlderThanLogbook) return <SentencePage scheme={scheme} sentence={t('unreadable.newerVersion')} />;
  if (error) throw error;
  if (openElsewhere || linkPageHolding) return <OpenElsewhere scheme={scheme} />;
  // In a browser the logbook takes a second or two to open on a first visit, so the page says it is
  // opening rather than staying blank (#151). On a phone the native splash covers this moment.
  const opening = Platform.OS === 'web' ? <StartPage scheme={scheme} /> : null;
  if (!success) return opening;

  return (
    // The rail's stored fold (#143), read once the tables exist and before anything below is drawn:
    // the rail must not open wide and fold itself a moment later. **Around everything here and not
    // only around the pages**: a link in a mail can ask for a page as soon as `AuthLinks` mounts, and
    // the navigator has to be there by then. A window with no fold to offer, a phone's, waits for
    // nothing.
    <RailFoldProvider waiting={opening}>
      {/* **The app's one gesture root** (react-native-gesture-handler), and it is not optional:
         `GestureDetector` throws outright in a development build when nothing above it provides
         this context, so the dive detail's profile card — Ponor's first gesture — would take the
         screen down without it. The library's own installation guide asks for it "as close to the
         actual root of the app as possible", which under expo-router is this file.

         A nested root inside the same native view hierarchy is ignored in favour of this one, so
         adding one there buys nothing. The exception, if the app ever needs it, is a gesture
         inside React Native's `<Modal>`: that renders into a SEPARATE native hierarchy while
         staying in the same React context, so a root nested there degrades to a plain `View` and
         the gesture inside it never fires — which is precisely when a second root IS required.
         The app's one `Modal` today, the dive detail's record-actions sheet (issue #3), holds only
         `Pressable`s, which are React Native's own and need no root — so this is a note for
         whoever puts the first gesture in one rather than a rule anything here follows.

         No `style` prop, deliberately: with none it defaults to `flex: 1`, and the library warns
         that a custom style which forgets that renders an app of zero height. `SyncTriggers` and
         `LanguageSync` draw nothing and sit inside it rather than beside it, which keeps this
         component's tree a single element and the fragment unnecessary. */}
      <GestureHandlerRootView>
        {/* DESIGN.md §7.5's triggers (cloud/syncTriggers.tsx). It draws nothing and is mounted
            HERE, below the migration gate above, rather than as a hook in this component: the
            early return means a hook would arm a sync against a database whose tables have not
            been created yet. */}
        <SyncTriggers />
        {/* The links in the confirmation and reset mails (cloud/AuthLinks.tsx). Draws nothing;
            below the migration gate for `SyncTriggers`' reason — a link that signs in adopts
            this phone's dives, which needs the tables to exist. */}
        <AuthLinks />
        {/* §3's language setting, applied (src/i18n/LanguageSync.tsx). Below the migration gate
            for `SyncTriggers`' own reason: it reads the `settings` table, and the tables do not
            exist until the migrations above have run. */}
        <LanguageSync />
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        {/* The rail, in a window that has one, and every page beside it (`AppWindow`, #143). On a phone it
            is the pages alone. */}
        <AppWindow scheme={scheme}>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.bg },
            }}
            UNSTABLE_router={rootRouter}
          />
        </AppWindow>
      </GestureHandlerRootView>
    </RailFoldProvider>
  );
}
