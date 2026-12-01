// ==========================================================
// Äá»’NG Bá»˜ Dá»® LIá»†U DÃ™NG CHUNG QUA FIREBASE FIRESTORE
// - Má»—i Ä‘á»£t kiá»ƒm kÃª = 1 mÃ£ PIN. ÄÆ°á»ng dáº«n dá»¯ liá»‡u = SHA-256(PIN),
//   khÃ´ng liá»‡t kÃª Ä‘Æ°á»£c => chá»‰ ai biáº¿t PIN má»›i Ä‘á»c/ghi Ä‘Æ°á»£c.
// - CÃ³ cache offline: máº¥t máº¡ng váº«n kiá»ƒm kÃª, cÃ³ máº¡ng tá»± Ä‘á»“ng bá»™.
// ==========================================================
const V = '10.12.2';
const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
const { getAuth, signInAnonymously, onAuthStateChanged } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
const fs = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
const { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, getDoc, setDoc, deleteDoc,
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

  async function hashPin(pin) {
    const data = new TextEncoder().encode('kiemke-taisan::' + String(pin).trim());
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const key = code => encodeURIComponent(String(code)).replace(/\./g, '%2E');

  let unsubs = [];
  let sid = null;

  const Cloud = {
    configured: true,
    hashPin,
    get sid() { return sid; },

    async exists(pin) {
      await authReady;
      const id = await hashPin(pin);
      const snap = await getDoc(doc(db, 'sessions', id));
      return snap.exists() ? { id, data: snap.data() } : null;
    },

    async create(pin, meta, ops) {
      await authReady;
      const id = await hashPin(pin);
      const ref = doc(db, 'sessions', id);
      if ((await getDoc(ref)).exists()) throw new Error('MÃ£ PIN nÃ y Ä‘Ã£ cÃ³ Ä‘á»£t kiá»ƒm kÃª. HÃ£y dÃ¹ng "Tham gia".');
      await setDoc(ref, { ...meta, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      sid = id;
      await Cloud.commit(ops);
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
        // KhÃ´ng await khi offline: Firestore tá»± xáº¿p hÃ ng vÃ  gá»­i khi cÃ³ máº¡ng
        batch.commit().catch(e => window.dispatchEvent(new CustomEvent('cloud-error', { detail: e })));
      }
    },

    key,

    async getPhoto(code) {
      if (!sid) return '';
      try { const s = await getDoc(doc(db, 'sessions', sid, 'photos', key(code))); return s.exists() ? s.data().data : ''; }
      catch { return ''; }
    },

    async listen(id, handlers) {
      await authReady;
      Cloud.stop();
      sid = id;
      unsubs.push(onSnapshot(doc(db, 'sessions', id), { includeMetadataChanges: false }, s => handlers.meta(s.exists() ? s.data() : null), handlers.error));
      unsubs.push(onSnapshot(collection(db, 'sessions', id, 'assets'), { includeMetadataChanges: true }, s => {
        handlers.assets(s.docs.map(d => d.data()), s.metadata);
      }, handlers.error));
      unsubs.push(onSnapshot(query(collection(db, 'sessions', id, 'log'), orderBy('t', 'desc'), limit(200)), s => handlers.log(s.docs.map(d => d.data())), handlers.error));
    },

    stop() { unsubs.forEach(u => u()); unsubs = []; sid = null; },
  };
  window.Cloud = Cloud;
  window.dispatchEvent(new Event('cloud-loaded'));
}

