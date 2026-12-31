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
  try { db = initializeFirestore(app, { experimentalForceLongPolling:true, localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }), ignoreUndefinedProperties: true }); }
  catch { db = initializeFirestore(app, { experimentalForceLongPolling:true, ignoreUndefinedProperties: true }); }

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

  // The original workspace is also the directory. Only publish a snapshot after all parts exist.
  const sessionRef = id => doc(db, 'sessions', id);
  const randomId = () => [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2,'0')).join('');
  const partRef = (id, part) => doc(db,'sessions',id,'log',part);
  const readPart = async (id, part) => {
    const snap = await getDoc(partRef(id,part));
    if (!snap.exists()) throw Error('Không tìm thấy dữ liệu đã chốt. Hãy kiểm tra kết nối.');
    return snap.data().data;
  };
  const activeId = (meta,root) => meta?.periodActive || root;
  async function directory(tx, root, expectedClosed) {
    const info = (await tx.get(sessionRef(root))).data();
    if (!info || activeId(info,root) !== sid || !!info.periodClosed !== expectedClosed)
      throw Error('Đợt đã thay đổi. Vui lòng tải lại trang.');
    return info;
  }
  const periods = {
    async archive(id, count) {
      const parts = [];
      for (let i=0;i<count;i++) parts.push(await readPart(id,'part'+i));
      return JSON.parse(parts.join(''));
    },
    archivedPhoto(id,code) { return readPart(id,'photo-'+key(code)); },
    async closePeriod(by,expected,progress) {
      await fs.waitForPendingWrites(db);
      const root = await workspaceIdPromise, source = sid, id = randomId();
      const meta = (await fs.getDocFromServer(sessionRef(source))).data();
      const all = async sub => (await fs.getDocsFromServer(collection(db,'sessions',source,sub))).docs;
      const assets = (await all('assets')).map(d=>d.data());
      if (!assets.length || assets.length !== expected) throw Error('Danh mục đã thay đổi hoặc còn trống. Kiểm tra lại trước khi chốt.');
      const log = (await all('log')).map(d=>d.data()).sort((a,b)=>String(b.t).localeCompare(String(a.t)));
      const {name,org,year,users,departments=[]} = meta;
      const closedAt = new Date().toISOString();
      const json = JSON.stringify({session:{name,org,year},departments,assets,log,
        users:users.map(({id,name})=>({id,name}))});
      const chunks = json.match(/[\s\S]{1,140000}/gu);
      const photos = assets.filter(a=>a.hasPhoto);
      const jobs = chunks.map((data,i)=>async()=>setDoc(partRef(id,'part'+i),{data}));
      for (const a of photos) jobs.push(async()=>{
        const pic = await fs.getDocFromServer(doc(db,'sessions',source,'photos',key(a.code)));
        const data = pic.data()?.data;
        if (!data) throw Error('Thiếu ảnh của '+a.code+'. Chưa chốt đợt.');
        await setDoc(partRef(id,'photo-'+key(a.code)),{data});
      });
      for(let i=0;i<jobs.length;i+=4){
        await Promise.all(jobs.slice(i,i+4).map(job=>job()));
        progress(Math.min(i+4,jobs.length),jobs.length);
      }
      const entry = {id,name,by,closedAt,count:assets.length,parts:chunks.length,photos:photos.length};
      await fs.runTransaction(db,async tx=>{
        const info = await directory(tx,root,false);
        const latest = (await tx.get(sessionRef(source))).data();
        if (source!==sid || (latest.revision||0)!==(meta.revision||0) || latest.name!==name)
          throw Error('Có thay đổi trong lúc lưu. Vui lòng chốt lại.');
        tx.update(sessionRef(root),{periodClosed:true,periodHistory:[entry,...(info.periodHistory||[])]});
      });
    },
    async createPeriod(name,year,inherit,closedId) {
      await fs.waitForPendingWrites(db);
      const root = await workspaceIdPromise, next = randomId();
      await fs.runTransaction(db,async tx=>{
        const info = await directory(tx,root,true);
        if(info.periodHistory?.[0]?.id!==closedId) throw Error('Đợt đã thay đổi. Hãy tải lại.');
        const prev = (await tx.get(sessionRef(sid))).data();
        if(info.periodHistory.some(p=>p.name.trim().toLowerCase()===name.toLowerCase())) throw Error('Tên đợt đã tồn tại.');
        tx.set(sessionRef(next),{name,year,org:prev.org||'',users:prev.users,
          departments:inherit ? (prev.departments||[]) : [],createdAt:serverTimestamp()});
        tx.update(sessionRef(root),{periodActive:next,periodClosed:false});
      });
    }
  };

  const Cloud = {
    ...periods,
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
      const commits=[];
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        batch.update(sessionRef(sid),{revision:fs.increment(1)});
        ops.slice(i, i + 400).forEach(([op, sub, id, data]) => {
          const ref = sub ? doc(db, 'sessions', sid, sub, id) : doc(db, 'sessions', sid);
          if (op === 'del') batch.delete(ref);
          else batch.set(ref, sub ? data : { ...data, updatedAt: serverTimestamp() }, sub ? {} : { merge: true });
        });
        commits.push(batch.commit());
      }
      await Promise.all(commits);
    },

    async confirmAssets(empty) {
      if(empty){
        const server=await fs.getCountFromServer(collection(db,'sessions',sid,'assets'));
        if(server.data().count===0) return [];
      }
      const snap = await fs.getDocsFromServer(collection(db,'sessions',sid,'assets'));
      if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) return null;
      return snap.docs.map(d=>d.data());
    },

    async getPhoto(code) {
      if (!sid) return '';
      try { const s = await getDoc(doc(db, 'sessions', sid, 'photos', key(code))); return s.exists() ? s.data().data : ''; }
      catch { return ''; }
    },

    async listen(handlers) {
      await authReady;
      Cloud.stop();
      const root = await workspaceIdPromise;
      let mounted = false;
      unsubs.push(onSnapshot(sessionRef(root), {includeMetadataChanges:true}, snap=>{
        const info = snap.data();
        if(!info && snap.metadata.fromCache) return;
        const next = activeId(info,root);
        if (mounted && next !== sid) { if (!snap.metadata.hasPendingWrites) location.reload(); return; }
        sid = next;
        if(!mounted || !snap.metadata.hasPendingWrites) handlers.directory(next,info?.periodHistory||[],!!info?.periodClosed);
        if(mounted) return;
        mounted = true;
        unsubs.push(onSnapshot(doc(db, 'sessions', sid), { includeMetadataChanges: false }, s => { if(s.exists() || !s.metadata.fromCache) handlers.meta(s.exists() ? s.data() : null); }, handlers.error));
      unsubs.push(onSnapshot(collection(db, 'sessions', sid, 'assets'), { includeMetadataChanges: true }, s => {
        handlers.assets(s.docs.map(d => d.data()), s.metadata);
      }, handlers.error));
      unsubs.push(onSnapshot(query(collection(db, 'sessions', sid, 'log'), orderBy('t', 'desc'), limit(200)), s => handlers.log(s.docs.map(d => d.data())), handlers.error));
      },handlers.error));
      return root;
    },

    stop() { unsubs.forEach(u => u()); unsubs = []; sid = null; },
  };
  window.Cloud = Cloud;
  window.dispatchEvent(new Event('cloud-loaded'));
}
