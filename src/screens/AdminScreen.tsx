import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isAdmin, type AdminRefusal } from '../cloud/admin';
import { useAuthSession } from '../cloud/useAuthSession';
import { AdminOverlayContext, AdminOverlayHost, createOverlayStore } from '../components/admin/AdminOverlay';
import { AdminLine } from '../components/admin/AdminLine';
import { AdminWaiting } from '../components/admin/AdminWaiting';
import { AdminRail } from '../components/admin/AdminRail';
import { adminParams, parseAdminParams, type AdminItemRef, type AdminView } from '../domain/adminRoute';
import { AdminGateContext } from '../hooks/adminGate';
import { useAdminQuery } from '../hooks/useAdminQuery';
import { useWideLayout } from '../hooks/useWideLayout';
import { t, useT } from '../i18n';
import { goToLogbook } from '../navigation/rail';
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
  /**
   * Goes to an item of another view (or this one) and leaves a history entry behind, so Back in the
   * browser returns to where the admin was — a diver's page opening one of the places they added.
   */
  goTo(view: AdminView, item: AdminItemRef): void;
  /** Tells the rail the number to show beside a view's row. */
  setCount(view: AdminView, count: number | undefined): void;
  /**
   * A counter the list reads (put it in its `useAdminQuery` deps) to refetch after a pane acted:
   * the pane calls `changed()` once its act went through, and `version` goes up by one.
   */
  version: number;
  changed(): void;
  /**
   * Goes up by one each time this screen is shown again after another admin screen (pushed by `goTo`)
   * was on top of it — Back to a diver's page. A pane that must not show what it read before the admin
   * acted elsewhere reads again when it changes.
   */
  returned: number;
}

/** The list column and the item pane. Each list and pane arrives as its own task mounts it. */
export interface AdminSlots {
  renderList?: (context: AdminSlotContext) => ReactNode;
  renderItem?: (context: AdminSlotContext) => ReactNode;
}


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
        <AdminWaiting text={t('admin.gate.checking')} />
      </View>
    );
  }
  if (session === null) {
    admitted.clear();
    return (
      <View style={root}>
        <SignInPage />
      </View>
    );
  }
  for (const other of [...admitted.keys()]) if (other !== session.user.id) admitted.delete(other);
  // Keyed by the signed-in account: a different session starts the question again.
  return <Checked key={session.user.id} userId={session.user.id} token={session.access_token} renderList={renderList} renderItem={renderItem} />;
}

/**
 * **The admin accounts an admin screen that passed the gate is open for**, with how many such screens
 * there are. `goTo` pushes a second admin screen over a live one; that one skips the gate's *One moment…*
 * for an account in here (the server is still asked in the background, and its refusal drops the screen
 * as ever). It lives only as long as an admin screen does: the last one to close empties it, an answer
 * of *no* or a refusal drops the entry, and the area drops it the moment the session ends or is another
 * account's.
 */
const admitted = new Map<string, number>();

const admit = (userId: string): void => void admitted.set(userId, (admitted.get(userId) ?? 0) + 1);
const release = (userId: string): void => {
  const left = (admitted.get(userId) ?? 0) - 1;
  if (left > 0) admitted.set(userId, left);
  else admitted.delete(userId);
};

/** For tests: nothing is admitted. */
export function forgetKnownAdmins(): void {
  admitted.clear();
}

function Checked({ userId, token, renderList, renderItem }: AdminSlots & { userId: string; token: string }) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const insets = useSafeAreaInsets();
  const [dropped, setDropped] = useState<AdminRefusal | null>(null);
  const query = useAdminQuery((client) => isAdmin(client), [userId]);
  const root = [styles.screen, { paddingTop: screenTopInset(insets.top) }];

  const refusal = dropped ?? query.refusal;
  // A refreshed session (same account, new token) after a signed-out refusal asks the gate again; while the
  // area works a refresh changes nothing.
  const lastToken = useRef(token);
  const signedOut = useRef(false);
  const { reload } = query;
  useEffect(() => {
    signedOut.current = refusal === 'signedOut';
  });
  useEffect(() => {
    if (lastToken.current === token) return;
    lastToken.current = token;
    if (!signedOut.current) return;
    setDropped(null);
    reload();
  }, [token, reload]);
  if (refusal === 'notAdmin' || refusal === 'signedOut' || query.data === false) admitted.delete(userId);
  const passed = query.data === true && refusal !== 'notAdmin' && refusal !== 'signedOut';
  const known = (admitted.get(userId) ?? 0) > 0;
  useEffect(() => {
    if (!passed) return undefined;
    admit(userId);
    return () => release(userId);
  }, [userId, passed]);
  if (refusal === 'signedOut') {
    // A session exists here, so a read sent with the old token may have come back refused after the refresh
    // (the token then never changes again): *Try again* asks the gate once more.
    return (
      <View style={root}>
        <SignInPage
          onTryAgain={() => {
            setDropped(null);
            reload();
          }}
        />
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
  if (query.state === 'failed' && !known) {
    return (
      <View style={root}>
        <View style={styles.adminGate}>
          <AdminLine text={t('admin.refusal.unreachable')} onRetry={query.reload} />
        </View>
      </View>
    );
  }
  if (!known && (query.state === 'loading' || query.data !== true)) {
    return (
      <View style={root}>
        <AdminWaiting text={t('admin.gate.checking')} />
      </View>
    );
  }
  return (
    <AdminGateContext.Provider value={setDropped}>
      <Area renderList={renderList} renderItem={renderItem} />
    </AdminGateContext.Provider>
  );
}

/** One push at a time from a screen that is showing: a second `goTo` before Back is ignored. */
function makePushGuard() {
  let pushed = false;
  let here = true;
  return {
    claim: () => {
      if (pushed || !here) return false;
      pushed = true;
      return true;
    },
    back: () => {
      pushed = false;
    },
    focus: (now: boolean) => {
      here = now;
    },
  };
}

function Area({ renderList, renderItem }: AdminSlots) {
  const styles = makeStyles(resolveScheme(useColorScheme()));
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ view?: string; item?: string }>();
  const rawView = Array.isArray(params.view) ? params.view[0] : params.view;
  const rawItem = Array.isArray(params.item) ? params.item[0] : params.item;
  // Parsed on the strings, so `item` is the same object until the address changes: a pane can put
  // it in a `useAdminQuery` deps list without refetching whenever the area re-renders.
  const { view, item } = useMemo(() => parseAdminParams({ view: rawView, item: rawItem }), [rawView, rawItem]);
  const itemKey = adminParams(view, item).item ?? 'none';
  const [counts, setCounts] = useState<Partial<Record<AdminView, number>>>({});
  const [version, setVersion] = useState(0);
  const [returned, setReturned] = useState(0);
  // Back from a screen `goTo` pushed on top: what this one shows was read before, so everything reads again.
  const focused = useIsFocused();
  const wasFocused = useRef(focused);
  // `router.push` is not idempotent: once a push is on its way, a second `goTo` is ignored until this screen is back.
  const [push] = useState(makePushGuard);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  });
  useEffect(() => {
    if (focused && !wasFocused.current) {
      push.back();
      setReturned((n) => n + 1);
      setVersion((n) => n + 1);
      // Only the list that is mounted tells its own count again; another view's would be as stale as the lists were.
      setCounts((before) => (before[viewRef.current] === undefined ? {} : { [viewRef.current]: before[viewRef.current] }));
    }
    wasFocused.current = focused;
    push.focus(focused);
  }, [focused, push]);
  const [overlay] = useState(createOverlayStore);

  const select = useCallback((next: AdminView) => router.setParams(adminParams(next, null)), []);
  const goTo = useCallback<AdminSlotContext['goTo']>((nextView, next) => {
    if (!push.claim()) return;
    router.push({ pathname: '/admin', params: adminParams(nextView, next) });
  }, [push]);
  const context = useMemo<AdminSlotContext>(
    () => ({
      view,
      item,
      open: (next) => router.setParams(adminParams(view, next)),
      goTo,
      setCount: (which, count) =>
        setCounts((before) => (before[which] === count ? before : { ...before, [which]: count })),
      version,
      changed: () => setVersion((n) => n + 1),
      returned,
    }),
    [view, item, version, returned, goTo],
  );

  return (
    <View style={[styles.adminScreen, { paddingTop: screenTopInset(insets.top) }]}>
      <AdminOverlayContext.Provider value={overlay}>
        <AdminRail view={view} onSelect={select} onBack={goToLogbook} counts={counts} />
        <View style={styles.adminList}>{renderList?.(context)}</View>
        {/* Keyed by the item, so a pane never carries one item's state (a half-typed note, an open
            dialog) over to the next. */}
        <View style={styles.adminItem} key={itemKey}>
          {renderItem?.(context)}
        </View>
        <AdminOverlayHost store={overlay} />
      </AdminOverlayContext.Provider>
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

function SignInPage({ onTryAgain }: { onTryAgain?: () => void }) {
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
      {onTryAgain !== undefined && (
        <Pressable
          style={pressedStyle(styles, 'pill', styles.secondaryAction)}
          onPress={onTryAgain}
          accessibilityRole="button"
          accessibilityLabel={t('admin.refusal.tryAgain')}
        >
          <Text style={styles.secondaryActionLabel}>{t('admin.refusal.tryAgain')}</Text>
        </Pressable>
      )}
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
