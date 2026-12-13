// What `harness.swift` injects into the page's main frame before anything else runs (#151). It only
// measures; it changes nothing the app does. It keeps `window.__probe`:
//   · gaps     — the main thread late by over 50 ms for a 50 ms timer, and when
//   · sync     — every synchronous expo-sqlite call (posted to the worker, answer decoded), by
//                statement; `lost` is a call that never answered (expo-sqlite throws after 15 s).
//                A call's own answer is the first text decoded within 15 s of the post: while it
//                waits the main thread runs nothing else, so nothing else can decode first. A call
//                still open at 15 s was given up, whatever is decoded after (a fetch body, say).
//   · rpc      — each call to the backend's RPCs and auth, when it left and when it was answered
//   · storage  — navigator.storage.estimate() every 2 s; WebKit counts granted capacity in it
//   · appText  — when the app's root first held text; errors — console errors and warnings
(() => {
  if (window.__probe) return;
  const now = () => performance.now();
  const P = (window.__probe = {
    href: location.href,
    isolated: typeof crossOriginIsolated === 'undefined' ? null : crossOriginIsolated,
    ua: navigator.userAgent,
    firstText: null,
    maxGap: 0,
    blocked: 0,
    gaps: [],
    sync: { count: 0, total: 0, alloc: 0, byKey: {}, long: [], lost: [] },
    errors: [],
    storage: [],
    rpc: [],
    marks: [],
  });
  P.mark = (name) => P.marks.push([name, Math.round(now())]);

  // Main-thread lag: a 50 ms interval that should fire every 50 ms.
  let last = now();
  setInterval(() => {
    const t = now();
    const gap = t - last - 50;
    if (gap > 50) {
      P.blocked += gap;
      P.gaps.push([Math.round(last), Math.round(gap)]);
    }
    if (gap > P.maxGap) P.maxGap = gap;
    last = t;
    const root = document.getElementById('root');
    if (P.appText === undefined && root && root.textContent.trim().length > 0) {
      P.appText = Math.round(t);
      P.appTextSample = root.textContent.trim().slice(0, 60);
    }
    if (P.firstText === null && document.body && document.body.textContent.trim().length > 0) {
      P.firstText = Math.round(t);
      P.firstTextSample = document.body.textContent.trim().slice(0, 60);
    }
  }, 50);

  // Every synchronous SQLite call: 1 MiB SharedArrayBuffer allocated, message posted, main thread
  // spins until the worker answers, then the answer is decoded. Time each stage.
  const statements = new Map();
  const keyOf = (sql) => {
    if (typeof sql !== 'string') return '?';
    const s = sql.replace(/\s+/g, ' ').trim();
    let m = s.match(/^(insert into|delete from|update) "?([\w]+)"?/i);
    if (m) return m[1].toLowerCase().split(' ')[0] + ' ' + m[2];
    m = s.match(/^select .*? from "?([\w]+)"?/i);
    if (m) return 'select ' + m[1] + (/ limit /i.test(s) ? ' (paged)' : '');
    return s.slice(0, 32);
  };
  const RealSAB = SharedArrayBuffer;
  let allocAt = null;
  function ProbeSAB(n) {
    if (n === 1048576) allocAt = now();
    return new RealSAB(n);
  }
  ProbeSAB.prototype = RealSAB.prototype;
  Object.defineProperty(ProbeSAB, Symbol.hasInstance, { value: (x) => x instanceof RealSAB });
  globalThis.SharedArrayBuffer = ProbeSAB;

  // expo-sqlite's SYNC_OPERATION_TIMEOUT_MS: a call not answered by then has thrown.
  const GIVEN_UP_MS = 15000;
  let pending = null;
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (msg, ...rest) {
    if (msg && msg.isSync) {
      if (pending) P.sync.lost.push([Math.round(pending.t), Math.round(now() - pending.t), pending.key]);
      const d = msg.data || {};
      let key = msg.type;
      if (msg.type === 'prepare') {
        statements.set(d.nativeStatementId, keyOf(d.source));
        key = 'prepare';
      } else if (d.nativeStatementId !== undefined) {
        key = msg.type + ' · ' + (statements.get(d.nativeStatementId) || '?');
      } else if (msg.type === 'exec') {
        key = 'exec · ' + keyOf(d.source);
      }
      pending = { key, t: now(), alloc: allocAt === null ? 0 : now() - allocAt };
      allocAt = null;
    }
    return post.call(this, msg, ...rest);
  };
  const decode = TextDecoder.prototype.decode;
  TextDecoder.prototype.decode = function (...args) {
    const out = decode.apply(this, args);
    if (pending && now() - pending.t >= GIVEN_UP_MS) {
      // Not this call's answer: it was given up at its deadline, and this decode is someone else's.
      P.sync.lost.push([Math.round(pending.t), Math.round(now() - pending.t), pending.key]);
      pending = null;
    }
    if (pending) {
      const d = now() - pending.t;
      const s = P.sync;
      s.count += 1;
      s.total += d;
      s.alloc += pending.alloc;
      const b = (s.byKey[pending.key] ||= { n: 0, ms: 0, max: 0 });
      b.n += 1;
      b.ms += d;
      if (d > b.max) b.max = d;
      if (d > 30) s.long.push([Math.round(pending.t), Math.round(d), pending.key]);
      pending = null;
    }
    return out;
  };

  const keep = (kind) => (...a) => {
    if (P.errors.length < 60) P.errors.push([Math.round(now()), kind, a.map((x) => String(x && x.message ? x.message : x)).join(' ').slice(0, 240)]);
  };
  for (const k of ['error', 'warn']) {
    const orig = console[k];
    console[k] = function (...a) { keep(k)(...a); return orig.apply(this, a); };
  }
  addEventListener('error', (e) => keep('onerror')(e.message));
  addEventListener('unhandledrejection', (e) => keep('rejection')(e.reason));
  document.addEventListener('visibilitychange', () => P.mark('visibility:' + document.visibilityState));
  setInterval(() => {
    const t = Math.round(now());
    navigator.storage && navigator.storage.estimate().then((e) => P.storage.push([t, e.usage]));
  }, 2000);

  // Each RPC call to the backend: when it went out, when its answer arrived.
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    const m = typeof url === 'string' && url.match(/\/rpc\/([\w]+)/);
    const auth = typeof url === 'string' && url.match(/\/auth\/v1\/([\w]+)/);
    if (!m && !auth) return realFetch.apply(this, arguments);
    const rec = { name: m ? m[1] : 'auth:' + auth[1], start: Math.round(now()) };
    P.rpc.push(rec);
    return realFetch.apply(this, arguments).then(
      (res) => {
        rec.answered = Math.round(now());
        rec.status = res.status;
        return res;
      },
      (err) => {
        rec.failed = Math.round(now());
        throw err;
      },
    );
  };
})();
