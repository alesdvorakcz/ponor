import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isAdmin, type AdminRefusal } from '../cloud/admin';
import { useAuthSession } from '../cloud/useAuthSession';
import { AdminLine } from '../components/admin/AdminLine';
import { AdminRail } from '../components/admin/AdminRail';
import { adminParams, parseAdminParams, type AdminItemRef, type AdminView } from '../domain/adminRoute';
import { AdminGateContext } from '../hooks/adminGate';
import { useAdminQuery } from '../hooks/useAdminQuery';
import { useWideLayout } from '../hooks/useWideLayout';
import { t, useT } from '../i18n';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { makeStyles, screenTopInset } from '../theme/styles';

/**
 * What the screen hands the list and the item pane it mounts: where the URL says the area is,
 * how to move it, and how a list reports the number the rail shows beside its row.
 */
export interface AdminSlotContext {
  view: AdminView;
  item: AdminItemRef | null;
  /** Opens an item in the current view (or closes it with `null`): writes the address. */
  open(item: AdminItemRef | null): void;
  /** Tells the rail the number to show beside a view's row. */
  setCount(view: AdminView, count: number | undefined): void;
}

/** The list column and the item pane. Each list and pane arrives as its own task mounts it. */
export interface AdminSlots {
  renderList?: (context: AdminSlotContext) => ReactNode;
  renderItem?: (context: AdminSlotContext) => ReactNode;
}

const goToLogbook = () => router.replace('/');

/**
 * **The admin area's page** (#56), web only — `src/app/admin.web.tsx` renders it, and a phone's
 * `admin.tsx` redirects away. It decides who may see the area and then lays it out: the rail
 * (220), the list (the app's 360 column) and the item in the rest, driven by the address
 * (`view`, `item`).
 *
 * **The gate**, in order: a narrow window gets one sentence (and no question is asked of the
 * server); nobody signed in gets *Sign in*; a signed-in diver is asked `caller_is_admin()` once;
 * not the admin gets the not-the-admin page; a server that cannot be reached gets *Try again*.
 * And the gate is not only at the door: any read or act the server turns away as `notAdmin` or
 * `signedOut` (the session ended or changed in another tab) drops the screen back to the gate
 * (`AdminGateContext`), never leaving a pane that looks live.
 */
export default function AdminScreen({ renderList, renderItem }: AdminSlots = {}) {
  useT();
  const wide = useWideLayout();
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const insets = useSafeAreaInsets();
  const { session, resolved } = useAuthSession();
  const root = [styles.screen, { paddingTop: screenTopInset(insets.top) }];

  if (!wide) {
    return (
      <View style={root}>
        <GatePage title={t('admin.gate.narrow')} />
      </View>
    );
  }
  if (!resolved) {
    return (
      <View style={root}>
        <GatePage title={t('admin.gate.checking')} />
      </View>
    );
  }
  if (session === null) {
    return (
      <View style={root}>
        <SignInPage />
      </View>
    );
  }
  // Keyed by the signed-in account: a different session starts the question again.
  return <Checked key={session.user.id} userId={session.user.id} renderList={renderList} renderItem={renderItem} />;
}

function Checked({ userId, renderList, renderItem }: AdminSlots & { userId: string }) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const insets = useSafeAreaInsets();
  const [dropped, setDropped] = useState<AdminRefusal | null>(null);
  const query = useAdminQuery((client) => isAdmin(client), [userId]);
  const root = [styles.screen, { paddingTop: screenTopInset(insets.top) }];

  const refusal = dropped ?? query.refusal;
  if (refusal === 'signedOut') {
    return (
      <View style={root}>
        <SignInPage />
      </View>
    );
  }
  if (refusal === 'notAdmin' || (query.state === 'ready' && query.data !== true)) {
    return (
      <View style={root}>
        <NotAdminPage />
      </View>
    );
  }
  if (query.state === 'failed') {
    return (
      <View style={root}>
        <View style={styles.adminGate}>
          <AdminLine text={t('admin.refusal.unreachable')} onRetry={query.reload} />
        </View>
      </View>
    );
  }
  if (query.state === 'loading' || query.data !== true) {
    return (
      <View style={root}>
        <GatePage title={t('admin.gate.checking')} />
      </View>
    );
  }
  return (
    <AdminGateContext.Provider value={setDropped}>
      <Area renderList={renderList} renderItem={renderItem} />
    </AdminGateContext.Provider>
  );
}

function Area({ renderList, renderItem }: AdminSlots) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ view?: string; item?: string }>();
  const { view, item } = parseAdminParams(params);
  const [counts, setCounts] = useState<Partial<Record<AdminView, number>>>({});

  const select = useCallback((next: AdminView) => router.setParams(adminParams(next, null)), []);
  const context = useMemo<AdminSlotContext>(
    () => ({
      view,
      item,
      open: (next) => router.setParams(adminParams(view, next)),
      setCount: (which, count) =>
        setCounts((before) => (before[which] === count ? before : { ...before, [which]: count })),
    }),
    [view, item],
  );

  return (
    <View style={[styles.adminScreen, { paddingTop: screenTopInset(insets.top) }]}>
      <AdminRail view={view} onSelect={select} onBack={goToLogbook} counts={counts} />
      <View style={styles.adminList}>{renderList?.(context)}</View>
      <View style={styles.adminItem}>{renderItem?.(context)}</View>
    </View>
  );
}

function GatePage({ title, children }: { title: string; children?: ReactNode }) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <View style={styles.adminGate}>
      <Text style={styles.adminGateTitle}>{title}</Text>
      {children}
    </View>
  );
}

function SignInPage() {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <GatePage title={t('admin.gate.signedOut')}>
      <Pressable
        style={pressedStyle(styles, 'pill', styles.action)}
        onPress={() => router.push('/account')}
        accessibilityRole="button"
        accessibilityLabel={t('admin.gate.signIn')}
      >
        <Text style={styles.actionLabel}>{t('admin.gate.signIn')}</Text>
      </Pressable>
    </GatePage>
  );
}

function NotAdminPage() {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  return (
    <GatePage title={t('admin.gate.notAdmin')}>
      <Text style={styles.messageText}>{t('admin.gate.notAdminText')}</Text>
      <Pressable
        style={pressedStyle(styles, 'pill', styles.secondaryAction)}
        onPress={goToLogbook}
        accessibilityRole="button"
        accessibilityLabel={t('admin.gate.back')}
      >
        <Text style={styles.secondaryActionLabel}>{t('admin.gate.back')}</Text>
      </Pressable>
    </GatePage>
  );
}
