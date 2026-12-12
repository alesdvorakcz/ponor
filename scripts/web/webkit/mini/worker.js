// Grows one OPFS file through a sync access handle, a chunk per message, the way wa-sqlite's
// AccessHandlePoolVFS writes the database. Answers through a SharedArrayBuffer (sync mode, as
// expo-sqlite's bridge does) or a postMessage (async mode).
let handle = null;
let root = null;
const NAME = 'mini-probe.bin';
onmessage = async (e) => {
  const m = e.data;
  if (m.cmd === 'open') {
    root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(NAME, { create: true });
    handle = await fh.createSyncAccessHandle();
    if (!m.keep) { handle.truncate(0); handle.flush(); }
    const size = handle.getSize();
    if (m.reserve) { const t = performance.now(); handle.truncate(m.reserve); handle.truncate(size); handle.flush(); self.reserveMs = performance.now() - t; }
    postMessage({ ok: true, size, sizeAfter: handle.getSize(), reserveMs: self.reserveMs });
    return;
  }
  if (m.cmd === 'write') {
    const data = new Uint8Array(m.size);
    data.fill(7);
    const t0 = performance.now();
    handle.write(data, { at: m.offset });
    const t1 = performance.now();
    if (m.flush) handle.flush();
    const t2 = performance.now();
    const w = t1 - t0, f = t2 - t1;
    if (m.lock) {
      const L = new Int32Array(m.lock);
      L[1] = Math.round(w * 1000);
      L[2] = Math.round(f * 1000);
      Atomics.store(L, 0, 2);
    } else postMessage({ w, f });
    return;
  }
  if (m.cmd === 'close') {
    handle.close();
    if (!m.keep) await root.removeEntry(NAME);
    postMessage({ ok: true });
  }
};
