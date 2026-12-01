// ==========================================================
// ĐỒNG BỘ DỮ LIỆU DÙNG CHUNG QUA FIREBASE FIRESTORE (v2)
// - Kết nối tự động vào workspace chung của dự án (ID cố định 64-hex).
// - Hỗ trợ đăng nhập bằng Username + Mật khẩu (băm SHA-256 + salt).
// - Có cache offline: mất mạng vẫn kiểm kê, có mạng tự đồng bộ.
// ==========================================================
const V = '10.12.2';
const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
const { getAuth, signInAnonymously, onAuthStateChanged } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
const fs = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
const { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, getDoc, setDoc,
  onSnapshot, writeBatch, query, orderBy, limit, serverTimestamp } = fs;

const cfg = window.FIREBASE_CONFIG;
if (!cfg || !cfg.apiKey) {
  window.Cloud = { configured: false };
  window.dispatchEvent(new Event('cloud-loaded'));
} else {
  const app = initializeApp(cfg);
  const auth = getAuth(app);
  let db;
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }), ignoreUndefinedProperties: true }); }
  catch { db = initializeFirestore(app, { ignoreUndefinedProperties: true }); }

  const authReady = new Promise((resolve, reject) => {
    const off = onAuthStateChanged(auth, u => { if (u) { off(); resolve(u); } });
    signInAnonymously(auth).catch(e => { if (!navigator.onLine) return; reject(e); });
  });

  async function sha256(str) {
    const data = new TextEncoder().encode(String(str));
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const key = code => encodeURIComponent(String(code)).replace(/\./g, '%2E');
  const workspaceIdPromise = sha256('kiemke-workspace-v2::' + cfg.projectId);

  let unsubs = [];
  let sid = null;

  const Cloud = {
    configured: true,
    sha256,
    key,
    get sid() { return sid; },

    async getWorkspaceMeta() {
      await authReady;
      const id = await workspaceIdPromise;
      const snap = await getDoc(doc(db, 'sessions', id));
      return { id, exists: snap.exists(), data: snap.exists() ? snap.data() : null };
    },

    async initWorkspace(meta, ops) {
      await authReady;
      const id = await workspaceIdPromise;
      const ref = doc(db, 'sessions', id);
      await setDoc(ref, { ...meta, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      sid = id;
      if (ops && ops.length) await Cloud.commit(ops);
      return id;
    },

    // ops: [ ['set'|'del', sub, id, data] ], sub: 'assets'|'log'|'photos'|'' (session doc)
    async commit(ops) {
      if (!sid || !ops.length) return;
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach(([op, sub, id, data]) => {
          const ref = sub ? doc(db, 'sessions', sid, sub, id) : doc(db, 'sessions', sid);
          if (op === 'del') batch.delete(ref);
          else batch.set(ref, sub ? data : { ...data, updatedAt: serverTimestamp() }, sub ? {} : { merge: true });
        });
        batch.commit().catch(e => window.dispatchEvent(new CustomEvent('cloud-error', { detail: e })));
      }
    },

    async getPhoto(code) {
      if (!sid) return '';
      try { const s = await getDoc(doc(db, 'sessions', sid, 'photos', key(code))); return s.exists() ? s.data().data : ''; }
      catch { return ''; }
    },

    async listen(handlers) {
      await authReady;
      Cloud.stop();
      sid = await workspaceIdPromise;
      unsubs.push(onSnapshot(doc(db, 'sessions', sid), { includeMetadataChanges: false }, s => handlers.meta(s.exists() ? s.data() : null), handlers.error));
      unsubs.push(onSnapshot(collection(db, 'sessions', sid, 'assets'), { includeMetadataChanges: true }, s => {
        handlers.assets(s.docs.map(d => d.data()), s.metadata);
      }, handlers.error));
      unsubs.push(onSnapshot(query(collection(db, 'sessions', sid, 'log'), orderBy('t', 'desc'), limit(200)), s => handlers.log(s.docs.map(d => d.data())), handlers.error));
      return sid;
    },

    stop() { unsubs.forEach(u => u()); unsubs = []; sid = null; },
  };
  window.Cloud = Cloud;
  window.dispatchEvent(new Event('cloud-loaded'));
}
