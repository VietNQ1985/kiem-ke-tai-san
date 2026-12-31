/* ==========================================================
   KIỂM KÊ TÀI SẢN CUỐI NĂM - PWA + FIREBASE (Web / iOS / Android)
   - Đăng nhập bằng Tài khoản + Mật khẩu
   - Quản lý User, Phân công tổ 2-3 người / bộ phận & từng tài sản
   - Quy trình 2 bước: Người kiểm -> Người xác nhận (Duyệt / Trả lại)
   - Đồng bộ thời gian thực & chạy offline qua Firebase Firestore
   ========================================================== */
'use strict';

const LS_KEY = 'kiemke_tai_san_v2';
const AUTH_KEY = 'kiemke_auth_v2';

const STATUS = {
  pending:           { label: 'Chưa kiểm',         color: '#94a3b8', icon: '⏳' },
  confirmed:         { label: 'Xác nhận',          color: '#16a34a', icon: '✅' },
  transfer:          { label: 'Điều chuyển',       color: '#2563eb', icon: '🔁' },
  damaged_repair:    { label: 'HH chờ sửa chữa',   color: '#d97706', icon: '🔧' },
  damaged_liquidate: { label: 'HH chờ thanh lý',   color: '#ea580c', icon: '⚠️' },
  damaged_disposed:  { label: 'HH đã thanh lý',    color: '#57534e', icon: '🗑️' },
  missing:           { label: 'Không tìm thấy',    color: '#dc2626', icon: '❌' },
};
const DAMAGED_KEYS = ['damaged_repair', 'damaged_liquidate', 'damaged_disposed'];
const VSTATUS = {
  '':         { label: '',              cls: '' },
  pending:    { label: '🕒 Chờ duyệt',   cls: 'v-pending' },
  approved:   { label: '✔️ Đã duyệt',    cls: 'v-approved' },
  rejected:   { label: '↩️ Kiểm lại',    cls: 'v-rejected' },
};
const RSTATUS = {
  '':         { label: '',                      cls: '' },
  pending:    { label: '📥 Chờ bên nhận XN',     cls: 'v-pending' },
  checked:    { label: '🕒 Bên nhận chờ duyệt',  cls: 'v-pending' },
  approved:   { label: '✔️ Bên nhận đã duyệt',   cls: 'v-approved' },
  rejected:   { label: '❌ Bên nhận từ chối',    cls: 'v-rejected' },
};
const ROLES = {
  admin:    { label: 'Quản trị',          cls: 'role-admin' },
  checker:  { label: 'Người kiểm kê',     cls: 'role-checker' },
  verifier: { label: 'Người xác nhận',    cls: 'role-verifier' },
  both:     { label: 'Kiểm & Xác nhận',   cls: 'role-both' },
};
const CONDITIONS = ['Tốt', 'Bình thường', 'Cũ / xuống cấp', 'HH chờ sửa chữa', 'HH chờ thanh lý', 'HH đã thanh lý'];

/* ---------------- State ---------------- */
let state = loadLocal() || emptyState();
let authSession = loadAuth();
const ui = { view: 'dashboard', dept: null, filter: 'all', q: '', autoConfirm: true, scanner: null, scanBusy: false, reportTab: 'summary' };
let deferredInstall = null;

function uid() { return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4); }
function now() { return new Date().toISOString(); }
function fmtTime(iso) { if (!iso) return ''; const d = new Date(iso); return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }); }
function money(n) { return (Number(n) || 0).toLocaleString('vi-VN'); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function norm(s) { return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim(); }
function $(sel) { return document.querySelector(sel); }

async function hashPass(salt, pass) {
  const txt = salt + '::' + String(pass);
  if (window.Cloud && window.Cloud.sha256) return window.Cloud.sha256(txt);
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function emptyState() {
  const y = new Date().getFullYear();
  return { version: 2, session: { name: `Kiểm kê tài sản cuối năm ${y}`, year: y, org: 'CÔNG TY TNHH TENTAMUS VIỆT NAM' }, users: [], departments: [], assets: [], log: [], isSample: false, theme: 'light' };
}

function normalizeAsset(a) {
  const st = a.status === 'damaged' ? 'damaged_repair' : (STATUS[a.status] ? a.status : 'pending');
  const rs = st === 'transfer' ? (a.receiveStatus || 'pending') : '';
  return {
    verifyStatus: '', verifiedBy: '', verifiedById: '', verifiedAt: '', verifyNote: '',
    receiveStatus: rs, receivedBy: '', receivedById: '', receivedAt: '',
    receiveApprovedBy: '', receiveApprovedById: '', receiveApprovedAt: '', receiveNote: '',
    assignedTo: '', checkedById: '', sourceCode: '',
    ...a, status: st, receiveStatus: rs,
  };
}

function newAsset(o) {
  return normalizeAsset({
    code: String(o.code).trim(), serial: String(o.serial ?? '').trim(), codeHC: String(o.codeHC || '').trim(), codeLab: String(o.codeLab || '').trim(),
    name: o.name || '', dept: o.dept || '', category: o.category || '',
    unit: o.unit || 'Cái', qty: (o.qty === '' || o.qty == null) ? 1 : Number(o.qty), buyDate: String(o.buyDate || '').trim(), location: o.location || '',
    assignedTo: o.assignedTo || '', sourceCode: o.sourceCode || '',
    status: 'pending', actualQty: null, toDept: '', condition: '', note: o.note || '', photo: '', hasPhoto: false,
    checkedBy: '', checkedById: '', checkedAt: '',
    isNew: !!o.isNew, createdAt: now(), history: [],
  });
}

function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY));
    if (!s) return null;
    s.users = s.users || [];
    s.departments = (s.departments || []).map(d => ({ checkers: [], verifiers: [], ...d }));
    s.assets = (s.assets || []).map(normalizeAsset);
    s.log = (s.log || []).map(l => ({ id: l.id || uid(), ...l }));
    return s;
  } catch { return null; }
}
function saveLocal() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
  catch { toast('⚠️ Bộ nhớ đầy! Hãy sao lưu và xoá bớt ảnh.'); }
}
function save() { if(periods.closed) return; saveLocal(); cloudSync(); }
function loadAuth() { try { return JSON.parse(localStorage.getItem(AUTH_KEY)); } catch { return null; } }
function saveAuth(a) { authSession = a; if (a) localStorage.setItem(AUTH_KEY, JSON.stringify(a)); else localStorage.removeItem(AUTH_KEY); }

/* ---------------- Users & Permissions ---------------- */
function currentUser() {
  if (!authSession || !state.users.length) return null;
  const u = state.users.find(x => x.id === authSession.userId && x.passHash === authSession.passHash && x.active !== false);
  return u || null;
}
const isAdmin = () => currentUser()?.role === 'admin';
const managesInventory = () => ['admin','verifier'].includes(currentUser()?.role);
const canReplace = () => managesInventory() && (isAdmin() || !state.assets.some(a=>a.status!=='pending'||a.checkedAt||a.verifiedAt||a.hasPhoto||a.photo||a.isNew));
function ownCheck(a,u) {
  return (a.checkedById ? a.checkedById===u.id : !!a.checkedBy && a.checkedBy===u.name) ||
    (a.status==='transfer' && (a.receivedById ? a.receivedById===u.id : !!a.receivedBy && a.receivedBy===u.name));
}
const adminActions = new Set('add-user edit-user save-user reset-user-pass toggle-user backup restore reset-results add-dept rename-dept del-dept load-catalog'.split(' '));
const managerActions = new Set('assign-dept user-depts save-user-depts save-assign-dept save-assignee template import-append import-replace save-session export-xlsx'.split(' '));
const userById = id => state.users.find(u => u.id === id);
const userName = id => userById(id)?.name || '';
const deptById = id => state.departments.find(d => d.id === id);
const deptName = id => deptById(id)?.name || '(Chưa xác định)';
const findAsset = code => {
  const n = norm(code);
  return state.assets.find(a => norm(a.code) === n || (a.codeHC && norm(a.codeHC) === n) || (a.codeLab && norm(a.codeLab) === n));
};

function deptVisibleToUser(d) {
  const u = currentUser(); if (!u) return false;
  if (managesInventory()) return true;
  if ((d.checkers || []).includes(u.id) || (d.verifiers || []).includes(u.id)) return true;
  return state.assets.some(a => a.dept === d.id && a.assignedTo === u.id);
}
function visibleDepts() { return state.departments.filter(deptVisibleToUser); }
function visibleAssets() {
  const u = currentUser(); if (!u) return [];
  if (managesInventory()) return state.assets;
  const ids = new Set(visibleDepts().map(d => d.id));
  return state.assets.filter(a => ids.has(a.dept) || (a.status === 'transfer' && ids.has(a.toDept)) || a.assignedTo === u.id);
}
function canCheckDept(deptId) {
  const u = currentUser(); if (!u) return false;
  if (managesInventory()) return true;
  if (!['checker', 'both'].includes(u.role)) return false;
  const d = deptById(deptId);
  return !!(d && (d.checkers || []).includes(u.id));
}
function canVerifyDept(deptId) {
  const u = currentUser(); if (!u) return false;
  if (managesInventory()) return true;
  if (!['verifier', 'both'].includes(u.role)) return false;
  const d = deptById(deptId);
  return !!(d && (d.verifiers || []).includes(u.id));
}
function canCheckAsset(a) {
  const u = currentUser(); if (!u) return false;
  if (managesInventory()) return true;
  if (!['checker', 'both'].includes(u.role)) return false;
  if (a.assignedTo) return a.assignedTo === u.id;
  return canCheckDept(a.dept);
}
function canVerifyAsset(a) {
  const u = currentUser(); if (!u || a.status === 'pending') return false;
  if (u.role === 'admin') return true;
  if (!['verifier', 'both'].includes(u.role)) return false;
  if (ownCheck(a,u)) return false;
  return canVerifyDept(a.dept);
}
function canReceiveCheck(a) {
  if (a.status !== 'transfer' || !a.toDept) return false;
  return canCheckDept(a.toDept);
}
function canReceiveApprove(a) {
  const u = currentUser();
  if (!u || a.status !== 'transfer' || !a.toDept || a.receiveStatus !== 'checked') return false;
  if (u.role === 'admin') return true;
  if (ownCheck(a,u)) return false;
  return canVerifyDept(a.toDept);
}
const isTransferComplete = a => a.status === 'transfer' && a.verifyStatus === 'approved' && a.receiveStatus === 'approved';
const isAssetFullyApproved = a => a.status === 'transfer' ? isTransferComplete(a) : a.verifyStatus === 'approved';

function addLog(text, code) {
  const u = currentUser();
  state.log.unshift({ id: uid(), t: now(), by: u ? u.name : 'Hệ thống', text, code: code || '' });
  if (state.log.length > 500) state.log.length = 500;
}

/* ---------------- Statistics ---------------- */
function stats(list) {
  const s = { total: list.length, pending: 0, confirmed: 0, transfer: 0, transferDone: 0, damaged_repair: 0, damaged_liquidate: 0, damaged_disposed: 0, damaged: 0, missing: 0, isNew: 0, vPending: 0, vApproved: 0, vRejected: 0 };
  list.forEach(a => {
    const st = STATUS[a.status] ? a.status : 'pending';
    s[st]++; if (DAMAGED_KEYS.includes(st)) s.damaged++;
    if (a.isNew) s.isNew++;
    if (a.status === 'transfer' && isTransferComplete(a)) s.transferDone++;
    if (a.verifyStatus === 'pending') s.vPending++;
    if (isAssetFullyApproved(a)) s.vApproved++;
    if (a.verifyStatus === 'rejected' || a.receiveStatus === 'rejected') s.vRejected++;
  });
  s.done = s.total - s.pending;
  s.pct = s.total ? Math.round(s.done / s.total * 100) : 0;
  s.vPct = s.total ? Math.min(s.vApproved === s.total ? 100 : 99, Math.round(s.vApproved / s.total * 100)) : 0;
  return s;
}
const deptAssets = id => state.assets.filter(a => a.dept === id);
const deptIncoming = id => state.assets.filter(a => a.status === 'transfer' && a.toDept === id);
function deptProgress(id) {
  const own = deptAssets(id);
  const inc = deptIncoming(id);
  const ds = stats(own);
  // Mã chuyển đi chỉ tính hoàn thành khi cả 2 đầu đều đã xác nhận & duyệt
  const ownCompleted = own.filter(a => a.status !== 'pending' && (a.status !== 'transfer' || isTransferComplete(a))).length;
  const incApproved = inc.filter(a => a.receiveStatus === 'approved').length;
  const incNeed = inc.length - incApproved;
  const workTotal = ds.total + inc.length;
  const workDone = ownCompleted + incApproved;
  const workApproved = ds.vApproved + incApproved;
  const pct = workTotal ? Math.round(workDone / workTotal * 100) : 0;
  const vPct = workTotal ? Math.min(workApproved === workTotal ? 100 : 99, Math.round(workApproved / workTotal * 100)) : 0;
  return { own, inc, ds, incApproved, incNeed, workTotal, workDone, workApproved, pct, vPct };
}

/* ---------------- Cloud sync (Firebase) ---------------- */
const cloud = { status: 'init', ready: false, exists: null, assetHash: new Map(), photoSynced: new Map(), logIds: new Set(), metaHash: '', pending: false, fromCache: true, gotMeta: false, gotAssets: false };
const hasFirebaseCfg = () => !!(window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey);
const cloudConfigured = () => !!(window.Cloud && window.Cloud.configured);
function stable(o) {
  if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']';
  if (o && typeof o === 'object') return '{' + Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
  return JSON.stringify(o ?? null);
}
const photoSig = p => p ? p.length + ':' + p.slice(-40) : '';
function cloudAsset(a) {
  const c = { ...a, hasPhoto: !!(a.photo || a.hasPhoto) };
  delete c.photo;
  return c;
}
const metaOf = () => ({ name: state.session.name, org: state.session.org, year: state.session.year, users: state.users, departments: state.departments });

function cloudSync() {
  if (!cloudConfigured() || !cloud.ready || periods.closed || !periods.ready) return;
  const C = window.Cloud, ops = [];
  const mh = stable(metaOf());
  if (mh !== cloud.metaHash) { ops.push(['set', '', '', metaOf()]); cloud.metaHash = mh; }
  const seen = new Set();
  state.assets.forEach(a => {
    const k = C.key(a.code); seen.add(k);
    const ca = cloudAsset(a), h = stable(ca);
    if (cloud.assetHash.get(k) !== h) { ops.push(['set', 'assets', k, ca]); cloud.assetHash.set(k, h); }
    const ps = photoSig(a.photo);
    if (a.photo && cloud.photoSynced.get(k) !== ps) { ops.push(['set', 'photos', k, { data: a.photo }]); cloud.photoSynced.set(k, ps); }
    if (!a.photo && !a.hasPhoto && cloud.photoSynced.has(k)) { ops.push(['del', 'photos', k]); cloud.photoSynced.delete(k); }
  });
  [...cloud.assetHash.keys()].forEach(k => { if (!seen.has(k)) { ops.push(['del', 'assets', k]); ops.push(['del', 'photos', k]); cloud.assetHash.delete(k); cloud.photoSynced.delete(k); } });
  state.log.forEach(l => { if (!cloud.logIds.has(l.id)) { ops.push(['set', 'log', l.id, l]); cloud.logIds.add(l.id); } });
  if (ops.length) {
    cloud.writes=(cloud.writes||0)+1; updateCloudBadge();
    C.commit(ops).catch(e=>{
      cloud.status='error';
      toast('Ghi dữ liệu lỗi: '+(e.code||e.message),6000);
    }).finally(()=>{cloud.writes--;updateCloudBadge()});
  }
}

function cloudConnect() {
  if (!cloudConfigured()) { cloud.status = 'local'; cloud.exists = state.users.length > 0; render(); return; }
  cloud.status = 'connecting'; updateCloudBadge();
  window.Cloud.listen({
    directory: receiveDirectory,
    meta: m => {
      if (!m) {
        cloud.exists = false; cloud.status = 'setup'; cloud.gotMeta = true;
        render(); return;
      }
      cloud.exists = true; cloud.status = 'ok';
      Object.assign(state.session, { name: m.name || state.session.name, org: m.org ?? state.session.org, year: m.year || state.session.year });
      const previousRole=currentUser()?.role;
      state.users = m.users || [];
      if (previousRole && previousRole!==currentUser()?.role) {
        closeModal();resetReview();ui.view='dashboard';ui.dept=null;ui.q='';stopScanner();
      }
      state.departments = (m.departments || []).map(d => ({ checkers: [], verifiers: [], ...d }));
      cloud.metaHash = stable(metaOf());
      cloud.gotMeta = true; cloudMaybeReady(); remoteRender();
    },
    assets: (list, meta) => {
      const old = new Map(state.assets.map(a => [a.code, a]));
      cloud.assetHash = new Map();
      state.assets = list.map(d => {
        const k = window.Cloud.key(d.code);
        cloud.assetHash.set(k, stable(d));
        const local = old.get(d.code);
        const a = normalizeAsset({ ...d, photo: d.hasPhoto && local && local.photo ? local.photo : '' });
        if (a.photo && !cloud.photoSynced.has(k)) cloud.photoSynced.set(k, photoSig(a.photo));
        if (d.hasPhoto && !cloud.photoSynced.has(k)) cloud.photoSynced.set(k, 'remote');
        if (!d.hasPhoto) cloud.photoSynced.delete(k);
        return a;
      });
      cloud.pending = meta.hasPendingWrites; cloud.fromCache = meta.fromCache;
      cloud.gotAssets = true; cloudMaybeReady(); remoteRender();
      clearTimeout(cloud.checkTimer);
      if (meta.fromCache && navigator.onLine) cloud.checkTimer=setTimeout(confirmServerAssets,4500);
    },
    log: list => { state.log = list; list.forEach(l => cloud.logIds.add(l.id)); remoteRender(); },
    error: e => { cloud.status = 'error'; toast('☁️ Lỗi đồng bộ: ' + (e.code || e.message), 4000); updateCloudBadge(); render(); },
  }).catch(e => { cloud.status = 'error'; toast('☁️ Không kết nối được: ' + (e.code || e.message), 4000); render(); });
}
async function confirmServerAssets(){
  if(!cloud.fromCache || !window.Cloud?.confirmAssets || !cloud.ready) return;
  try {
    const rows=await window.Cloud.confirmAssets(cloud.assetHash.size===0);
    if(rows && rows.length===cloud.assetHash.size && rows.every(a=>cloud.assetHash.get(window.Cloud.key(a.code))===stable(a))){
      cloud.fromCache=false;updateCloudBadge();
    }
  } catch(e) { cloud.lastError=e.code||e.message; updateCloudBadge(); }
}
function cloudMaybeReady() {
  if (!cloud.ready && cloud.gotMeta && cloud.gotAssets && cloud.exists) { cloud.ready = true; saveLocal(); }
  updateCloudBadge();
}
function updateCloudBadge() {
  const b = $('#cloudBadge'); if (!b) return;
  if (!cloudConfigured()) { b.textContent = '📱'; b.title = 'Lưu nội bộ'; return; }
  if (cloud.status==='error') b.textContent='⚠️☁️';
  else if (!cloud.ready) b.textContent = '⏳☁️';
  else if (!navigator.onLine) b.textContent = cloud.pending ? '📴 chờ gửi' : '📴';
  else b.textContent = (cloud.pending || cloud.writes || cloud.fromCache) ? '🔄☁️' : '☁️✓';
  b.title = 'Đồng bộ Firebase · '+(cloud.status==='error'?'Lỗi kết nối hoặc ghi dữ liệu':!cloud.ready?'Đang kết nối':cloud.pending||cloud.writes?'Còn thay đổi chờ gửi':cloud.fromCache?'Đang dùng dữ liệu lưu tạm'+(cloud.lastError?' ('+cloud.lastError+')':''):'Danh mục đã được máy chủ xác nhận');
  b.dataset.tip=b.title+'. Hãy chờ các thiết bị gửi xong dữ liệu trước khi chốt đợt.';
}
let remoteTimer;
function remoteRender() {
  if((ui.view==='review'||ui.view==='periods') && !managesInventory() && $('#modal') && !$('#modal').classList.contains('hidden')) closeModal();
  if ($('#moneyBox')) {
    const item = editing && findAsset(editing.code);
    if (!item?.money || !mayReadMoney(item)) closeModal(); else displayMoney(item);
  }
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    saveLocal();
    if (!currentUser()) { renderAuth(); return; }
    updateMini(); updateCloudBadge();
    $('#sessionTitle').textContent = state.session.name;
    if (ui.view === 'scan') return;
    const ae = document.activeElement;
    if (ae && $('#view').contains(ae) && ae.matches('input,textarea,select')) { const l = $('#assetList'); if (l) l.innerHTML = invListHTML(); return; }
    render();
  }, 220);
}
window.addEventListener('cloud-loaded', () => cloudConnect());
window.addEventListener('cloud-error', e => toast('☁️ Ghi dữ liệu lỗi: ' + (e.detail.code || e.detail.message), 4000));
window.addEventListener('online', updateCloudBadge);
window.addEventListener('offline', updateCloudBadge);

/* ---------------- Toast / Feedback ---------------- */
let toastTimer;
function toast(msg, ms = 2200) {
  const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}
function importControl(mode,label,help) {
  const id='guide-'+mode;
  return '<div class="importControl"><button class="btn '+(mode==='replace'?'primary':'')+'" data-action="import-'+mode+'" aria-describedby="'+id+'">'+label+'</button>'+
    '<button type="button" class="importGuide" aria-label="Hướng dẫn '+label.slice(2).trim()+'" aria-describedby="'+id+'" aria-expanded="false">?</button>'+
    '<div role="tooltip" class="importHint" id="'+id+'">'+esc(help)+'</div></div>';
}
function hideImportGuides(){
  document.querySelectorAll('.importGuide[aria-expanded="true"]').forEach(btn=>btn.setAttribute('aria-expanded','false'));
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('.importGuide');
  const open=btn && btn.getAttribute('aria-expanded')==='false';
  hideImportGuides();
  if(btn) {
    btn.parentElement.classList.toggle('dismissed',!open);
    if(open) btn.setAttribute('aria-expanded','true');
  }
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    hideImportGuides();
    document.querySelectorAll('.importControl').forEach(el=>el.classList.add('dismissed'));
  }
});
for(const ev of ['pointerover','focusin']) document.addEventListener(ev,e=>{
  const box=e.target.closest('.importControl');
  if(box && !box.contains(e.relatedTarget)) box.classList.remove('dismissed');
});
function tipBtn(text) {
  return `<span class="tip-btn" data-action="tip" data-tip="${esc(text)}" title="${esc(text)}">?</span>`;
}
function showTip(text) {
  let el = $('#tipPop');
  if (!el) { el = document.createElement('div'); el.id = 'tipPop'; el.className = 'tip-pop'; document.body.appendChild(el); }
  el.textContent = '💡 ' + text;
  el.classList.remove('hidden');
  clearTimeout(showTip._t);
  showTip._t = setTimeout(() => el.classList.add('hidden'), 5200);
}
function openHelp() {
  openModal(`
    <div class="row between"><h3 style="margin:0">❓ Hướng dẫn sử dụng nhanh</h3><button class="btn sm ghost" data-action="close-modal">✕</button></div>
    <p class="muted" style="margin:6px 0 10px">Chạm vào bất kỳ biểu tượng <b>(?)</b> nào trên màn hình để xem giải thích nhanh.</p>
    <a class="btn primary block" href="Huong_Dan_Su_Dung_Kiem_Ke_Tai_San_Tentamus.docx" download style="text-decoration:none;margin-bottom:12px">📘 Tải file Word Hướng dẫn có hình (.docx)</a>
    <details class="help-sec" open>
      <summary>1. Quy trình kiểm kê 2 bước (Người kiểm → Người xác nhận)</summary>
      <ul>
        <li><b>Bước 1 (Người kiểm):</b> Chọn bộ phận → bấm <b>✅</b> để xác nhận nhanh, hoặc chạm vào tài sản để chọn tình trạng, nhập SL thực tế, chụp ảnh → <b>Lưu</b>. Mã chuyển sang <b>🕒 Chờ duyệt</b>.</li>
        <li><b>Bước 2 (Người xác nhận):</b> Bấm nút <b>✔️</b> duyệt nhanh hoặc mở chi tiết để <b>✔️ Duyệt xác nhận</b> / <b>↩️ Trả lại kiểm lại</b> kèm lý do.</li>
        <li>Hệ thống không cho 1 người tự kiểm rồi tự duyệt cùng 1 mã (trừ Admin).</li>
      </ul>
    </details>
    <details class="help-sec">
      <summary>2. Quy trình Điều chuyển 2 đầu (Chuyển đi ↔ Nhận)</summary>
      <ul>
        <li><b>Đầu chuyển đi:</b> Chọn <b>🔁 Điều chuyển</b> → chọn Bộ phận nhận → Người xác nhận đầu đi duyệt. <i>(Chưa tính 100% cho đến khi bên nhận duyệt xong).</i></li>
        <li><b>Đầu nhận điều chuyển:</b> Vào mục <b>📥 Chuyển đến bộ phận này</b> (có nhãn tím <b>📥 NHẬN TỪ ...</b>) → Người kiểm bấm <b>📥 XN đã nhận</b> → Người xác nhận bấm <b>✔️ Duyệt nhận ĐC</b> (hoặc <b>❌ Từ chối</b>).</li>
        <li>Khi <b>cả 2 đầu đều duyệt</b>, giao dịch mới tính <b>✅ Hoàn tất (Đúng)</b>.</li>
      </ul>
    </details>
    <details class="help-sec">
      <summary>3. Phân loại 3 mức Hư hỏng</summary>
      <ul>
        <li><b>🔧 HH chờ sửa chữa:</b> Hư hỏng còn sửa để dùng tiếp.</li>
        <li><b>⚠️ HH chờ thanh lý:</b> Hư hỏng nặng, đề nghị thanh lý.</li>
        <li><b>🗑️ HH đã thanh lý:</b> Đã thanh lý trên thực tế.</li>
      </ul>
    </details>
    <details class="help-sec">
      <summary>4. Bổ sung mã vs Lấy từ mã cũ</summary>
      <ul>
        <li><b>＋ Bổ sung mã:</b> Tạo mã mới hoàn toàn cho tài sản chưa có trong sổ sách (gắn nhãn <b>MỚI</b>).</li>
        <li><b>📂 Lấy từ mã cũ:</b> Tìm thiết bị đã có mã ở bộ phận khác để <b>🔁 Điều chuyển về bộ phận đang kiểm</b> hoặc <b>📋 Nhân bản mã mới</b>.</li>
      </ul>
    </details>
    <details class="help-sec">
      <summary>5. Ý nghĩa màu sắc & biểu tượng</summary>
      <ul>
        <li><b>Vạch cam bên trái thẻ:</b> Chưa kiểm · <b>Vạch đỏ:</b> Bị trả lại kiểm lại / Từ chối nhận.</li>
        <li><b>Vạch xanh dương:</b> Đã kiểm, đang chờ duyệt / chờ 2 đầu · <b>Vạch xanh lá:</b> Đã duyệt hoàn tất.</li>
        <li><b>☁️✓:</b> Đã đồng bộ Firebase · <b>📴:</b> Mất mạng (vẫn kiểm được, có mạng tự gửi lên).</li>
      </ul>
    </details>
  `);
}
function feedback(ok = true) {
  try { navigator.vibrate && navigator.vibrate(ok ? 60 : [80, 60, 80]); } catch {}
  try {
    const ctx = feedback.ctx || (feedback.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = ok ? 1100 : 300; o.connect(g); g.connect(ctx.destination);
    g.gain.value = 0.08; o.start(); o.stop(ctx.currentTime + (ok ? 0.09 : 0.25));
  } catch {}
}

/* ---------------- Auth Screen ---------------- */
function renderAuth() {
  const scr = $('#authScreen');
  const u = currentUser();
  if (u) { scr.classList.add('hidden'); return false; }
  scr.classList.remove('hidden');
  stopScanner();

  // Connecting for the very first time without cached users
  if (hasFirebaseCfg() && !cloud.gotMeta && !state.users.length) {
    scr.innerHTML = `<div class="auth-card"><div class="auth-logo"><img src="tentamus-logo.png" width="249" height="65" alt="Tentamus"></div><h2 class="auth-title">Kiểm kê tài sản cố định</h2>
      <p class="auth-sub">Đang kết nối dữ liệu dùng chung...</p>
      ${cloud.status === 'error' ? '<button class="btn primary block" onclick="location.reload()">Thử lại</button>' : ''}</div>`;
    return true;
  }

  // First-time Admin setup
  if (!state.users.length) {
    scr.innerHTML = `<div class="auth-card">
      <div class="auth-logo"><img src="tentamus-logo.png" width="249" height="65" alt="Tentamus"></div>
      <h2 class="auth-title">Thiết lập lần đầu</h2>
      <p class="auth-sub">Tạo tài khoản <b>Quản trị (Admin)</b> cho hệ thống kiểm kê</p>
      <label class="lbl">Tên đơn vị / Công ty</label>
      <input id="setupOrg" class="input" value="${esc(state.session.org)}" placeholder="VD: Công ty TNHH ABC" />
      <label class="lbl">Họ tên Quản trị viên *</label>
      <input id="setupName" class="input" placeholder="VD: Nguyễn Quốc Việt" />
      <label class="lbl">Tên đăng nhập *</label>
      <input id="setupUser" class="input" value="admin" autocapitalize="off" autocomplete="username" />
      <label class="lbl">Mật khẩu (≥ 4 ký tự) *</label>
      <input id="setupPass" class="input" type="password" autocomplete="new-password" />
      <button class="btn primary block" data-action="do-setup" style="margin-top:14px">🚀 Khởi tạo hệ thống</button>
    </div>`;
    return true;
  }

  // Standard Login screen
  scr.innerHTML = `<div class="auth-card">
    <div class="auth-logo"><img src="tentamus-logo.png" width="249" height="65" alt="Tentamus"></div>
    <h2 class="auth-title">Kiểm kê tài sản cố định</h2>
    <p class="auth-sub">${esc(state.session.org)}</p>
    <label class="lbl">Tên đăng nhập</label>
    <input id="loginUser" class="input" autocapitalize="off" autocomplete="username" placeholder="Nhập tên đăng nhập" />
    <label class="lbl">Mật khẩu</label>
    <input id="loginPass" class="input" type="password" autocomplete="current-password" placeholder="Nhập mật khẩu" />
    <button class="btn primary block" data-action="do-login" style="margin-top:16px">🔐 Đăng nhập</button>
    <p class="muted" style="text-align:center;margin:12px 0 0">Liên hệ Quản trị viên để được cấp tài khoản</p>
  </div>`;
  return true;
}

async function doSetup() {
  const org = ($('#setupOrg').value || '').trim() || 'CÔNG TY';
  const name = ($('#setupName').value || '').trim();
  const username = ($('#setupUser').value || '').trim().toLowerCase();
  const pass = $('#setupPass').value || '';
  if (!name || !username || pass.length < 4) { toast('Nhập đủ Họ tên, Tên đăng nhập và Mật khẩu (≥ 4 ký tự)'); return; }
  const salt = uid();
  const passHash = await hashPass(salt, pass);
  const admin = { id: uid(), username, name, role: 'admin', salt, passHash, active: true, createdAt: now() };
  state.session.org = org;
  state.users = [admin];
  saveAuth({ userId: admin.id, username: admin.username, passHash });
  addLog(`Khởi tạo hệ thống (Admin: ${admin.name})`);
  if (cloudConfigured()) {
    try {
      toast('☁️ Đang khởi tạo trên Firebase...', 8000);
      const C = window.Cloud, ops = [];
      state.assets.forEach(a => ops.push(['set', 'assets', C.key(a.code), cloudAsset(a)]));
      state.log.forEach(l => ops.push(['set', 'log', l.id, l]));
      await C.initWorkspace(metaOf(), ops);
      cloud.exists = true; cloud.ready = true; cloud.gotMeta = true; cloud.gotAssets = true;
      cloud.metaHash = stable(metaOf());
    } catch (e) { toast('❌ Lỗi khởi tạo Firebase: ' + (e.code || e.message), 5000); return; }
  }
  saveLocal();
  toast('✅ Khởi tạo thành công!');
  render();
}

async function doLogin() {
  const username = ($('#loginUser').value || '').trim().toLowerCase();
  const pass = $('#loginPass').value || '';
  if (!username || !pass) { toast('Vui lòng nhập Tên đăng nhập và Mật khẩu'); return; }
  const u = state.users.find(x => x.username.toLowerCase() === username);
  if (!u) { toast('❌ Sai tên đăng nhập hoặc mật khẩu'); return; }
  if (u.active === false) { toast('🔒 Tài khoản này đã bị khoá'); return; }
  const h = await hashPass(u.salt, pass);
  if (h !== u.passHash) { toast('❌ Sai tên đăng nhập hoặc mật khẩu'); return; }
  saveAuth({ userId: u.id, username: u.username, passHash: h });
  ui.dept = null; ui.view = 'dashboard';
  toast(`👋 Xin chào ${u.name}!`);
  render();
}

function doLogout() {
  if (!confirm('Đăng xuất khỏi tài khoản này?')) return;
  resetReview(); ui.view="dashboard"; saveAuth(null);
  ui.dept = null;
  render();
}

/* ---------------- Render root ---------------- */
function render() {
  document.documentElement.setAttribute('data-theme', state.theme || 'light');
  updateCloudBadge();
  if (renderAuth()) return;
  if(periods.closed && ui.view!=='review') ui.view='periods';
  if(ui.view==='review' && (!managesInventory() || (!periods.diff&&!periods.detail))) ui.view='periods';
  document.querySelector('.bottomnav').classList.toggle('hidden',periods.closed);
  const u = currentUser();
  $('#sessionTitle').textContent = state.session.name;
  $('#inspectorLabel').textContent = `👤 ${u.name} · ${ROLES[u.role]?.label || u.role}`;
  updateMini();
  document.querySelectorAll('.bottomnav button').forEach(b => b.classList.toggle('active', b.dataset.nav === ui.view));
  if (ui.view !== 'scan') stopScanner();
  const v = $('#view');
  const views = { periods:periodList, review:periodReview, dashboard: viewDashboard, inventory: viewInventory, scan: viewScan, report: viewReport, settings: viewSettings };
  v.innerHTML = (managesInventory() && ['dashboard','settings','report'].includes(ui.view)?periodLink():'')+views[ui.view]();
  attachGuides(v);
  v.classList.toggle('has-fab', ui.view === 'inventory');
  if (ui.view === 'scan') setTimeout(startScanner, 50);
}

function updateMini() { $('#miniProgress').textContent = stats(visibleAssets()).pct + '%'; }
function go(view) { ui.view = view; render(); window.scrollTo(0, 0); }

/* ---------------- Views ---------------- */
function statusBar(s, extraTotal = 0, extraDone = 0) {
  const denom = s.total + extraTotal;
  if (!denom) return '<div class="bar"></div>';
  const counts = {
    confirmed: s.confirmed || 0,
    transfer: s.transferDone || 0, // chỉ tô xanh đầy khi điều chuyển xong cả 2 đầu
    damaged_repair: s.damaged_repair || 0,
    damaged_liquidate: s.damaged_liquidate || 0,
    damaged_disposed: s.damaged_disposed || 0,
    missing: s.missing || 0,
  };
  const segs = Object.keys(counts)
    .map(k => `<i style="width:${counts[k] / denom * 100}%;background:${STATUS[k].color}"></i>`).join('');
  const incSeg = extraDone ? `<i style="width:${extraDone / denom * 100}%;background:#7c3aed"></i>` : '';
  return `<div class="bar">${segs}${incSeg}</div>`;
}

function teamSummary(d) {
  const ch = (d.checkers || []).map(userName).filter(Boolean);
  const vf = (d.verifiers || []).map(userName).filter(Boolean);
  const parts = [];
  if (ch.length) parts.push('🔍 Kiểm: ' + ch.join(', '));
  if (vf.length) parts.push('✔️ Xác nhận: ' + vf.join(', '));
  return parts.length ? parts.join(' · ') : 'Chưa phân tổ kiểm kê';
}

function viewDashboard() {
  const list = visibleAssets();
  const s = stats(list);
  const depts = visibleDepts();
  const ringColor = s.vApproved === s.total && s.total > 0 ? 'var(--green)' : 'var(--primary)';
  return `
  <div class="grid-md-2">
    <div class="card">
      <h3>Tiến độ kiểm kê ${tipBtn('Tỷ lệ % tài sản đã kiểm và đã được duyệt hoàn tất. Mã điều chuyển chỉ tính hoàn tất khi cả bên giao và bên nhận đều đã duyệt.')}</h3>
      <div class="ring" style="background:conic-gradient(${ringColor} ${s.vPct * 3.6}deg, var(--border) 0)"><span>${s.vPct}%</span></div>
      <p class="muted" style="text-align:center;margin:8px 0 0">Đã kiểm: <b>${s.done}/${s.total}</b> · Đã duyệt: <b style="color:var(--green)">${s.vApproved}/${s.total} (${s.vPct}%)</b></p>
    </div>
    <div class="card">
      <h3>Tình trạng & Duyệt</h3>
      <div class="grid2">
        <div class="stat"><b style="color:#d97706">${s.vPending}</b><small>🕒 Chờ xác nhận</small></div>
        <div class="stat"><b style="color:#059669">${s.vApproved}</b><small>✔️ Đã duyệt</small></div>
        ${Object.entries(STATUS).map(([k, v]) => `<div class="stat"><b style="color:${v.color}">${s[k]}</b><small>${v.icon} ${v.label}</small></div>`).join('')}
        <div class="stat"><b style="color:#7c3aed">${s.isNew}</b><small>🆕 Bổ sung mới</small></div>
      </div>
    </div>
  </div>
  <div class="card" style="margin-top:12px">
    <div class="row between"><h3 style="margin:0">${managesInventory() ? 'Theo bộ phận' : 'Bộ phận được phân công'}</h3><button class="btn sm" data-nav="inventory">Kiểm kê ›</button></div>
    ${depts.map(d => { const p = deptProgress(d.id); return `
      <div style="margin-top:12px;cursor:pointer" data-action="open-dept" data-id="${d.id}">
        <div class="row between"><b>${esc(d.name)}</b><span class="muted">Kiểm ${p.workDone}/${p.workTotal} · Duyệt ${p.workApproved}/${p.workTotal} (${p.vPct}%)</span></div>
        <div class="muted" style="font-size:12px;margin:2px 0 4px">${esc(teamSummary(d))}</div>
        ${statusBar(p.ds, p.inc.length, p.incApproved)}
      </div>`; }).join('') || '<div class="empty">Chưa được phân công bộ phận nào. Liên hệ Quản trị viên.</div>'}
    <div class="legend">${['confirmed', 'transfer', 'damaged_repair', 'damaged_liquidate', 'damaged_disposed', 'missing'].map(k => `<span><i class="dot" style="background:${STATUS[k].color}"></i>${STATUS[k].label}</span>`).join('')}</div>
  </div>
  <div class="card">
    <h3>🕒 Hoạt động gần đây</h3>
    ${(managesInventory()?state.log:state.log.filter(l=>l.code&&visibleAssets().some(a=>a.code===l.code))).slice(0, 10).map(l => `<div class="activity"><b>${esc(l.by)}</b> ${esc(l.text)}<div class="muted">${fmtTime(l.t)}</div></div>`).join('') || '<div class="muted">Chưa có hoạt động</div>'}
  </div>`;
}

function viewInventory() {
  const depts = visibleDepts();
  if (!ui.dept) {
    return `<h2>${managesInventory() ? 'Chọn bộ phận kiểm kê' : 'Danh sách được phân công'} ${tipBtn('Bộ phận chỉ đạt 100% màu xanh khi tất cả tài sản gốc, mã chuyển đi (đã duyệt 2 đầu) và mã chuyển đến đều hoàn tất.')}</h2>
    ${depts.map(d => {
      const p = deptProgress(d.id);
      const { own: dAssets, inc: incList, ds, incNeed } = p;
      const inc = incList.length;
      const outTargets = [...new Set(dAssets.filter(a => a.status === 'transfer' && a.toDept).map(a => deptName(a.toDept)))];
      const roleBadges = [canCheckDept(d.id) && !managesInventory() ? '<span class="badge role-checker">🔍 Kiểm</span>' : '', canVerifyDept(d.id) && !managesInventory() ? '<span class="badge role-verifier">✔️ Xác nhận</span>' : ''].filter(Boolean).join(' ');
      return `
      <div class="card dept-card" data-action="open-dept" data-id="${d.id}">
        <div class="row between"><span class="name">🏢 ${esc(d.name)} ${roleBadges}</span><span class="badge" style="background:${p.workApproved === p.workTotal && p.workTotal ? 'var(--green)' : 'var(--primary)'}">${p.vPct}%</span></div>
        <div class="dept-stats">
          <span class="dstat">📦 ${ds.total} tài sản</span>
          <span class="dstat ${ds.pending ? 'pending' : 'zero'}">⏳ ${ds.pending} chưa kiểm</span>
          <span class="dstat ${ds.vPending ? 'vpending' : 'zero'}">🕒 ${ds.vPending} chờ duyệt</span>
          <span class="dstat ${ds.vApproved ? 'approved' : 'zero'}">✔️ ${ds.vApproved} đã duyệt</span>
          ${ds.transfer ? `<span class="dstat outgoing">📤 ${ds.transfer} chuyển đi (${ds.transferDone}/${ds.transfer} xong)${outTargets.length && outTargets.length <= 2 ? ' → ' + esc(outTargets.join(', ')) : ''}</span>` : ''}
          ${inc ? `<span class="dstat incoming">📥 ${inc} chuyển đến${incNeed ? ` (${incNeed} chờ XN/duyệt)` : ' ✓'}</span>` : ''}
          ${ds.damaged_repair ? `<span class="dstat damaged">🔧 ${ds.damaged_repair} chờ sửa</span>` : ''}
          ${ds.damaged_liquidate ? `<span class="dstat damaged">⚠️ ${ds.damaged_liquidate} chờ TL</span>` : ''}
          ${ds.damaged_disposed ? `<span class="dstat disposed">🗑️ ${ds.damaged_disposed} đã TL</span>` : ''}
          ${ds.missing ? `<span class="dstat rejected">❌ ${ds.missing} không thấy</span>` : ''}
          ${ds.vRejected ? `<span class="dstat rejected">↩️ ${ds.vRejected} kiểm lại</span>` : ''}
        </div>
        <div class="muted" style="font-size:12px;margin-bottom:8px">${esc(teamSummary(d))}</div>
        ${statusBar(ds, inc, p.incApproved)}
      </div>`;
    }).join('') || '<div class="empty">Chưa có bộ phận nào được phân công cho bạn.</div>'}
    ${managesInventory() || depts.some(d => canCheckDept(d.id)) ? `<div class="fab-group"><button class="fab-item fab-old" data-action="pick-old-asset">📂 Lấy từ mã cũ</button><button class="fab-item fab-new" data-action="add-asset">＋ Bổ sung mã</button></div>` : ''}`;
  }
  const d = deptById(ui.dept);
  if (!d || !deptVisibleToUser(d)) { ui.dept = null; return viewInventory(); }
  const p = deptProgress(d.id);
  const { own: all, inc: incoming, ds } = p;
  const canChk = canCheckDept(d.id);
  const canVer = canVerifyDept(d.id);
  const verifyPendingList = all.filter(a => a.verifyStatus === 'pending' && canVerifyAsset(a));
  const chips = [
    ['all', 'Tất cả', ds.total],
    ['pending', '⏳ Chưa kiểm', ds.pending],
    ['v_pending', '🕒 Chờ duyệt', ds.vPending],
    ['v_approved', '✔️ Đã duyệt', ds.vApproved],
    ['v_rejected', '↩️ Kiểm lại', ds.vRejected],
    ...['confirmed', 'transfer', 'damaged_repair', 'damaged_liquidate', 'damaged_disposed', 'missing'].map(k => [k, STATUS[k].icon + ' ' + STATUS[k].label, ds[k]]),
    ['new', '🆕 Bổ sung', ds.isNew],
  ];
  return `
  <div class="row between" style="margin-bottom:8px">
    <button class="btn sm ghost" data-action="back-depts">‹ Bộ phận</button>
    <span class="muted">Kiểm ${p.workDone}/${p.workTotal} · Duyệt ${p.workApproved}/${p.workTotal} (${p.vPct}%)</span>
  </div>
  <div class="row between"><h2 style="margin:0">🏢 ${esc(d.name)}</h2>${managesInventory() ? `<button class="btn sm" data-action="assign-dept" data-id="${d.id}">👥 Phân công</button>` : ''}</div>
  <div class="muted" style="font-size:12px;margin:4px 0 8px">${esc(teamSummary(d))}</div>
  ${statusBar(ds, incoming.length, p.incApproved)}
  <div class="row" style="margin-top:12px">
    <input id="searchBox" class="input" placeholder="🔍 Tìm toàn công ty: mã, S/N, tên…" value="${esc(ui.q)}" autocomplete="off" />
    <button class="btn" data-action="goto-scan" title="Quét mã">📷</button>
  </div>
  <div class="muted" style="margin-top:6px">Tìm ở tất cả bộ phận và trạng thái. Xóa từ khóa để về danh sách đang kiểm.</div>
  <div id="deptChips" class="chips ${norm(ui.q)?'hidden':''}">${chips.map(([k, l, n]) => `<button class="chip ${ui.filter === k ? 'active' : ''}" data-action="filter" data-f="${k}">${l} (${n})</button>`).join('')}</div>
  <div class="card list" id="assetList">${invListHTML()}</div>
  <div id="deptOnly" class="${norm(ui.q)?'hidden':''}">
  ${incoming.length ? `<h3 style="margin-top:16px">📥 Chuyển đến bộ phận này (${incoming.length})</h3><p class="muted" style="margin:-6px 0 8px">Bộ phận nhận cần <b>xác nhận đã nhận</b> và <b>duyệt nhận</b> thì điều chuyển mới hoàn tất.</p><div class="card list">${incoming.map(assetRow).join('')}</div>` : ''}
  ${canChk && ds.pending ? `<button class="btn block" data-action="confirm-all" style="margin-top:4px">✅ Kiểm xác nhận tất cả ${ds.pending} mã còn lại</button>` : ''}
  ${canVer && verifyPendingList.length ? `<button class="btn block green" data-action="verify-all" style="margin-top:8px">✔️ Duyệt xác nhận tất cả ${verifyPendingList.length} mã chờ duyệt</button>` : ''}
  <button class="btn block" data-action="print-dept" data-id="${d.id}" style="margin-top:8px">🖨️ In biên bản bộ phận</button>
  </div>
  ${canChk ? `<div class="fab-group"><button class="fab-item fab-old" data-action="pick-old-asset">📂 Lấy từ mã cũ</button><button class="fab-item fab-new" data-action="add-asset">＋ Bổ sung mã</button></div>` : ''}`;
}

function transferHereButton(a) {
  if (!ui.dept || a.dept===ui.dept || !canCheckDept(ui.dept)) return '';
  if (a.status==='transfer') return '<span class="muted">'+(isTransferComplete(a)?'Đã chuyển đến ':'Đang điều chuyển đến ')+esc(deptName(a.toDept))+'</span>';
  if (a.status==='damaged_disposed') return '<span class="muted">Đã thanh lý</span>';
  return `<button class="btn sm blue" data-action="old-transfer-here" data-code="${esc(a.code)}" data-source="${esc(a.dept)}" data-target="${esc(ui.dept)}">Điều chuyển về ${esc(deptName(ui.dept))}</button>`;
}
function crossDeptRow(a){
  if(a.status==='transfer'&&a.toDept===ui.dept) return assetRow(a);
  return `<div class="asset foreignAsset"><div class="info">
    <div class="codes"><span class="code-pill">${esc(a.code)}</span><b class="originDept">Thuộc ${esc(deptName(a.dept))}</b></div>
    <div class="name">${esc(a.name)}</div>
    <div class="meta">${[a.serial&&'S/N: '+a.serial,a.codeHC&&'HC: '+a.codeHC,a.codeLab&&'Lab: '+a.codeLab,a.location,STATUS[a.status]?.label].filter(Boolean).map(esc).join(' · ')}</div>
    <div class="row wrap">${transferHereButton(a)}</div>
  </div></div>`;
}
function assignmentRoles(user){
  return [['checkers','Kiểm kê'],['verifiers','Xác nhận']].filter(([k])=>['admin','both','verifier',k==='checkers'?'checker':'verifier'].includes(user.role));
}
function openUserDepartments(id){
  const u=userById(id);
  if(!managesInventory()||!u||u.active===false||periods.closed)return;
  const depts=[...state.departments].sort((a,b)=>a.name.localeCompare(b.name,'vi',{numeric:true}));
  openModal(`<div class="row between"><h3>Phân công · ${esc(u.name)}</h3><button class="btn sm" data-action="close-modal">Đóng</button></div>
    <p class="muted">@${esc(u.username)} · ${esc(ROLES[u.role]?.label)}. Chỉ thay đổi phân công của người này trong đợt hiện tại. Tài sản giao riêng vẫn giữ người được giao.</p>
    ${['admin','verifier'].includes(u.role)?'<p class="muted">Tài khoản này có quyền kiểm kê toàn công ty. Phân công chỉ ghi nhận trách nhiệm theo bộ phận.</p>':''}
    ${!depts.length?'<p>Chưa có bộ phận. Hãy nhập danh mục Excel hoặc thêm bộ phận trước.</p>':assignmentRoles(u).map(([k,label])=>`
      <fieldset class="userDepts" data-kind="${k}"><legend>${label}</legend>
      <label class="check-item"><input type="checkbox" class="selectDepts"><b>Chọn tất cả bộ phận</b><span class="muted" aria-live="polite"></span></label>
      <div class="check-list">${depts.map(d=>`<label class="check-item"><input class="oneDept" type="checkbox" value="${esc(d.id)}" ${d[k]?.includes(id)?'checked':''}>${esc(d.name)}</label>`).join('')}</div></fieldset>`).join('')}
    ${depts.length?`<button class="btn primary block" data-action="save-user-depts" data-id="${esc(id)}">Lưu phân công</button>`:''}`);
  document.querySelectorAll('.userDepts').forEach(group=>{
    const all=group.querySelector('.selectDepts'), items=[...group.querySelectorAll('.oneDept')];
    function refresh(){
      const count=items.filter(el=>el.checked).length;
      all.checked=count===items.length; all.indeterminate=count>0&&count<items.length;
      group.querySelector('span').textContent=count+'/'+items.length;
    }
    group.addEventListener('change',e=>{
      if(e.target===all) items.forEach(el=>el.checked=all.checked);
      refresh();
    });
    refresh();
  });
}
function saveUserDepartments(id){
  const u=userById(id);if(!managesInventory()||!u||u.active===false||periods.closed)return;
  const changed=[];
  for(const [key,label] of assignmentRoles(u)){
    const inputs=[...document.querySelectorAll('.userDepts[data-kind="'+key+'"] .oneDept')];
    for(const input of inputs){
      if(input.defaultChecked===input.checked)continue;
      const d=deptById(input.value);if(!d) continue;
      const people=new Set(d[key]||[]);
      if(input.checked) people.add(id);else people.delete(id);
      d[key]=[...people];changed.push(label+' '+(input.checked?'+':'−')+d.name);
    }
  }
  if(changed.length){addLog('Phân công '+u.name+' (@'+u.username+'): '+changed.join(', '));save()}
  closeModal();render();toast(changed.length?'Đã lưu phân công cho '+u.name:'Không có thay đổi');
}

function invListHTML() {
  const q = norm(ui.q);
  let list = (q ? state.assets : deptAssets(ui.dept)).filter(a => {
    if (q || ui.filter === 'all') return true;
    if (ui.filter === 'new') return a.isNew;
    if (ui.filter === 'v_pending') return a.verifyStatus === 'pending';
    if (ui.filter === 'v_approved') return a.verifyStatus === 'approved';
    if (ui.filter === 'v_rejected') return a.verifyStatus === 'rejected';
    return a.status === ui.filter;
  });
  if (q) list = list.filter(a => norm(a.code + ' ' + (a.codeHC || '') + ' ' + (a.codeLab || '') + ' ' + (a.serial || '') + ' ' + a.name + ' ' + a.location + ' ' + a.category + ' ' + (a.buyDate || '') + ' ' + deptName(a.dept) + ' ' + userName(a.assignedTo)).includes(q));
  const rank = a => a.verifyStatus === 'rejected' ? 0 : a.status === 'pending' ? 1 : a.verifyStatus === 'pending' ? 2 : 3;
  list.sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code));
  if(q && list.length){
    const own=list.filter(a=>a.dept===ui.dept), others=list.filter(a=>a.dept!==ui.dept);
    return (own.length?'<div class="searchGroup">'+esc(deptName(ui.dept))+' · '+own.length+'</div>'+own.map(assetRow).join(''):'')+
      (others.length?'<div class="searchGroup">Bộ phận khác · '+others.length+'</div>'+others.map(crossDeptRow).join(''):'');
  }
  const more = q && !list.length && canCheckDept(ui.dept) ? `<div class="empty">Không tìm thấy "${esc(ui.q)}".<br><button class="btn sm primary" style="margin-top:8px" data-action="add-asset-q">＋ Bổ sung mã "${esc(ui.q)}"</button></div>` : '';
  return list.map(assetRow).join('') || more || '<div class="empty">Không có tài sản phù hợp</div>';
}

function assetRow(a) {
  const st = STATUS[a.status] || STATUS.pending;
  const vs = VSTATUS[a.verifyStatus || ''] || VSTATUS[''];
  const rs = a.status === 'transfer' ? (RSTATUS[a.receiveStatus || 'pending'] || RSTATUS['']) : RSTATUS[''];
  const isIncomingView = ui.dept && a.status === 'transfer' && a.toDept === ui.dept && a.dept !== ui.dept;
  const sub = [
    a.location, a.qty + ' ' + a.unit,
    a.assignedTo ? '👤 ' + userName(a.assignedTo) : '',
    a.status === 'transfer' ? '→ ' + deptName(a.toDept) : '',
    a.dept !== ui.dept && ui.dept ? 'từ ' + deptName(a.dept) : '',
    a.sourceCode ? 'từ mã cũ: ' + a.sourceCode : '',
    a.checkedBy ? 'Kiểm: ' + a.checkedBy : '',
    a.verifiedBy && a.verifyStatus === 'approved' ? 'Duyệt đi: ' + a.verifiedBy : '',
    a.receiveApprovedBy && a.receiveStatus === 'approved' ? 'Duyệt nhận: ' + a.receiveApprovedBy : '',
  ].filter(Boolean).join(' · ');
  let quickBtn = '';
  if (isIncomingView) {
    if ((a.receiveStatus === 'pending' || a.receiveStatus === 'rejected') && canReceiveCheck(a)) {
      quickBtn = `<button class="quick" data-action="quick-receive-check" data-code="${esc(a.code)}" title="Xác nhận đã nhận điều chuyển" style="background:#dbeafe">📥</button>`;
    } else if (a.receiveStatus === 'checked' && canReceiveApprove(a)) {
      quickBtn = `<button class="quick" data-action="quick-receive-approve" data-code="${esc(a.code)}" title="Duyệt nhận điều chuyển" style="background:#d1fae5">✔️</button>`;
    }
  } else if (a.status === 'pending' && canCheckAsset(a)) {
    quickBtn = `<button class="quick" data-action="quick-confirm" data-code="${esc(a.code)}" title="Kiểm xác nhận nhanh">✅</button>`;
  } else if (a.verifyStatus === 'pending' && canVerifyAsset(a)) {
    quickBtn = `<button class="quick" data-action="quick-verify" data-code="${esc(a.code)}" title="Duyệt xác nhận nhanh" style="background:#d1fae5">✔️</button>`;
  }
  const rowCls = (a.verifyStatus === 'rejected' || a.receiveStatus === 'rejected') ? 'is-rejected'
    : a.status === 'pending' ? 'need-check'
    : isAssetFullyApproved(a) ? 'is-approved' : 'need-verify';
  const hcDiff = a.codeHC && norm(a.codeHC) !== norm(a.code) ? `<span class="subcode-pill">HC: ${esc(a.codeHC)}</span>` : '';
  const labTag = a.codeLab ? `<span class="subcode-pill">Lab: ${esc(a.codeLab)}</span>` : '';
  return `<div class="asset ${rowCls}" data-action="open-asset" data-code="${esc(a.code)}">
    <div class="info">
      <div class="codes">
        <span class="code-pill">${esc(a.code)}</span>
        ${isIncomingView ? `<span class="badge new">📥 NHẬN TỪ ${esc(deptName(a.dept))}</span>` : ''}
        ${labTag}${hcDiff}${a.serial ? `<span class="subcode-pill" style="overflow-wrap:anywhere;white-space:normal">S/N: ${esc(a.serial)}</span>` : ''}
        ${a.isNew ? '<span class="badge new">MỚI</span>' : ''}
        ${(a.photo || a.hasPhoto) ? '<span>📷</span>' : ''}
      </div>
      <div class="name">${esc(a.name)}</div>
      <div class="meta">${esc(sub)}</div>
      <div class="row wrap" style="margin-top:5px;gap:4px">
        <span class="badge" style="background:${st.color}">${st.icon} ${st.label}</span>
        ${vs.label ? `<span class="badge ${vs.cls}">${a.status === 'transfer' ? 'Đầu đi: ' : ''}${vs.label}</span>` : ''}
        ${rs.label ? `<span class="badge ${rs.cls}">${rs.label}</span>` : ''}
      </div>
    </div>
    ${quickBtn}
  </div>`;
}

function viewScan() {
  const depts = visibleDepts();
  const opts = depts.map(d => `<option value="${d.id}" ${ui.dept === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('');
  return `<h2>📷 Quét QR / Barcode</h2>
  <div class="card">
    <label class="lbl" style="margin-top:0">Đang kiểm kê tại bộ phận</label>
    <select id="scanDept" class="input"><option value="">— Chọn bộ phận —</option>${opts}</select>
    <label class="switch" style="margin-top:10px"><input type="checkbox" id="autoConfirm" ${ui.autoConfirm ? 'checked' : ''}/> <span>Tự động <b>kiểm xác nhận</b> (hoặc <b>duyệt nhanh</b> nếu là người xác nhận)</span></label>
  </div>
  <div id="reader"></div>
  <div id="scanMsg" class="muted" style="text-align:center;margin:8px 0">Đang mở camera...</div>
  <div class="card">
    <label class="lbl" style="margin-top:0">Hoặc nhập mã thủ công</label>
    <div class="row"><input id="manualCode" class="input" placeholder="Nhập mã tài sản" autocomplete="off" enterkeyhint="search"/><button class="btn primary" data-action="manual-lookup">Tìm</button></div>
  </div>
  <div class="card"><h3>Vừa quét</h3><div id="scanHistory">${(ui.scanned || []).map(s => `<div class="activity">${s}</div>`).join('') || '<div class="muted">Chưa quét mã nào</div>'}</div></div>`;
}

function viewReport() {
  const all = visibleAssets();
  const transfers = all.filter(a => a.status === 'transfer');
  const damaged = all.filter(a => DAMAGED_KEYS.includes(a.status));
  const added = all.filter(a => a.isNew);
  const missingDiff = all.filter(a => a.status === 'missing' || (a.actualQty != null && a.actualQty !== a.qty));
  const tabs = [
    ['summary', '📊 Tổng hợp'],
    ['transfer', `🔁 Điều chuyển (${transfers.length})`],
    ['damaged', `🔧 Hư hỏng (${damaged.length})`],
    ['new', `🆕 Bổ sung (${added.length})`],
    ['missing', `❌ Thiếu / Lệch (${missingDiff.length})`],
  ];
  let body = '';
  if (ui.reportTab === 'summary') {
    const depts = visibleDepts();
    const rows = depts.map(d => ({ d, p: deptProgress(d.id) }));
    const t = stats(all);
    const totalInc = all.filter(a => a.status === 'transfer' && a.toDept).length;
    const totalIncDone = all.filter(a => a.status === 'transfer' && a.receiveStatus === 'approved').length;
    body = `<div class="card">
      <h3>📊 Tổng hợp theo bộ phận (gồm cả mã chuyển đến)</h3>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Bộ phận</th><th>Gốc</th><th>📥 Chuyển đến</th><th>Hoàn tất</th><th>✅</th><th>📤 Đi (Xong)</th><th>🔧 Chờ sửa</th><th>⚠️ Chờ TL</th><th>🗑️ Đã TL</th><th>❌</th><th>🆕</th></tr></thead>
        <tbody>${rows.map(({ d, p }) => { const s = p.ds; return `<tr><td><b>${esc(d.name)}</b></td><td>${s.total}</td><td>${p.inc.length ? `<b style="color:#7c3aed">${p.inc.length}</b> (${p.incApproved}✓)` : '0'}</td><td style="color:${p.workApproved === p.workTotal && p.workTotal ? 'var(--green)' : 'var(--primary)'}"><b>${p.workApproved}/${p.workTotal} (${p.vPct}%)</b></td><td>${s.confirmed}</td><td>${s.transfer}${s.transfer ? ` (${s.transferDone}✓)` : ''}</td><td>${s.damaged_repair}</td><td>${s.damaged_liquidate}</td><td>${s.damaged_disposed}</td><td>${s.missing}</td><td>${s.isNew}</td></tr>`; }).join('')}
        <tr style="font-weight:700"><td>TỔNG</td><td>${t.total}</td><td>${totalInc} (${totalIncDone}✓)</td><td style="color:var(--green)">${t.vApproved}/${t.total}</td><td>${t.confirmed}</td><td>${t.transfer} (${t.transferDone}✓)</td><td>${t.damaged_repair}</td><td>${t.damaged_liquidate}</td><td>${t.damaged_disposed}</td><td>${t.missing}</td><td>${t.isNew}</td></tr></tbody>
      </table></div>
    </div>`;
  } else if (ui.reportTab === 'transfer') {
    const done = transfers.filter(isTransferComplete).length;
    body = `<div class="card">
      <div class="row between"><h3 style="margin:0">🔁 Báo cáo Điều chuyển 2 đầu</h3><button class="btn sm" data-action="print-transfer">🖨️ In biên bản ĐC</button></div>
      <p class="muted" style="margin:6px 0 10px">Tổng: <b>${transfers.length}</b> · Hoàn tất 2 đầu: <b style="color:var(--green)">${done}</b> · Chưa hoàn tất: <b style="color:#d97706">${transfers.length - done}</b></p>
      ${transfers.length ? `<div class="table-wrap"><table class="tbl">
        <thead><tr><th>Mã TS</th><th>Tên tài sản</th><th>Từ BP</th><th>Đến BP</th><th>Đầu đi (Kiểm / Duyệt)</th><th>Đầu nhận (XN / Duyệt)</th><th>Kết quả</th></tr></thead>
        <tbody>${transfers.map(a => `<tr style="cursor:pointer" data-action="open-asset" data-code="${esc(a.code)}">
          <td><b>${esc(a.code)}</b></td>
          <td style="white-space:normal;min-width:160px">${esc(a.name)}</td>
          <td>${esc(deptName(a.dept))}</td>
          <td><b>${esc(deptName(a.toDept))}</b></td>
          <td>${esc(a.checkedBy || '—')} / ${a.verifyStatus === 'approved' ? '✔️ ' + esc(a.verifiedBy) : a.verifyStatus === 'rejected' ? '↩️ Trả lại' : '🕒 Chờ duyệt'}</td>
          <td>${a.receivedBy ? esc(a.receivedBy) : '⏳ Chưa XN'} / ${a.receiveStatus === 'approved' ? '✔️ ' + esc(a.receiveApprovedBy) : a.receiveStatus === 'rejected' ? '❌ Từ chối' : a.receiveStatus === 'checked' ? '🕒 Chờ duyệt' : '—'}</td>
          <td>${isTransferComplete(a) ? '<span class="badge v-approved">✅ Đúng (2 đầu)</span>' : a.receiveStatus === 'rejected' ? '<span class="badge v-rejected">❌ Bên nhận từ chối</span>' : '<span class="badge v-pending">⏳ Chưa đủ 2 đầu</span>'}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty">Chưa có tài sản điều chuyển</div>'}
    </div>`;
  } else if (ui.reportTab === 'damaged') {
    const groups = [
      ['damaged_repair', '🔧 Hư hỏng chờ sửa chữa'],
      ['damaged_liquidate', '⚠️ Hư hỏng chờ thanh lý'],
      ['damaged_disposed', '🗑️ Hư hỏng đã thanh lý'],
    ];
    body = `<div class="card">
      <div class="row between"><h3 style="margin:0">🔧 Báo cáo Tài sản Hư hỏng (3 nhóm)</h3><button class="btn sm" data-action="print-damaged">🖨️ In biên bản HH</button></div>
    </div>` + groups.map(([k, title]) => {
      const list = all.filter(a => a.status === k);
      return `<div class="card">
        <h3>${title} (${list.length})</h3>
        ${list.length ? `<div class="list">${list.map(assetRow).join('')}</div>` : '<div class="muted">Không có tài sản</div>'}
      </div>`;
    }).join('');
  } else if (ui.reportTab === 'new') {
    body = `<div class="card">
      <div class="row between"><h3 style="margin:0">🆕 Báo cáo Bổ sung mã & Lấy từ mã cũ (${added.length})</h3><button class="btn sm" data-action="print-new">🖨️ In danh sách BS</button></div>
      ${added.length ? `<div class="table-wrap" style="margin-top:8px"><table class="tbl">
        <thead><tr><th>Mã mới</th><th>Nguồn</th><th>Tên tài sản</th><th>Bộ phận</th><th>SL</th><th>Người kiểm</th><th>Duyệt</th></tr></thead>
        <tbody>${added.map(a => `<tr style="cursor:pointer" data-action="open-asset" data-code="${esc(a.code)}">
          <td><b>${esc(a.code)}</b></td>
          <td>${a.sourceCode ? '📂 Từ ' + esc(a.sourceCode) : '🆕 Tạo mới'}</td>
          <td style="white-space:normal;min-width:160px">${esc(a.name)}</td>
          <td>${esc(deptName(a.dept))}</td>
          <td>${a.actualQty ?? a.qty}</td>
          <td>${esc(a.checkedBy || '—')}</td>
          <td>${a.verifyStatus === 'approved' ? '✔️ ' + esc(a.verifiedBy) : '🕒 Chờ duyệt'}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty">Chưa có mã bổ sung mới</div>'}
    </div>`;
  } else {
    body = `<div class="card">
      <h3>❌ Không tìm thấy & Chênh lệch số lượng (${missingDiff.length})</h3>
      ${missingDiff.length ? `<div class="list">${missingDiff.map(assetRow).join('')}</div>` : '<div class="muted">Không có tài sản thiếu hoặc lệch số lượng 👍</div>'}
    </div>`;
  }

  return `<h2>📑 Báo cáo ${tipBtn('Chọn từng tab để xem báo cáo Tổng hợp (gồm mã chuyển đến), Điều chuyển 2 đầu, 3 nhóm Hư hỏng, Bổ sung mã, Thiếu/Lệch SL. Có nút In riêng và Xuất Excel 11 sheet.')}</h2>
  <div class="rtabs">${tabs.map(([k, l]) => `<button class="rtab ${ui.reportTab === k ? 'active' : ''}" data-action="report-tab" data-tab="${k}">${l}</button>`).join('')}</div>
  ${body}
  <div class="card">
    <h3>Xuất dữ liệu & In ấn</h3>
    ${managesInventory() ? `<button class="btn block green" data-action="export-xlsx">📗 Xuất Excel (đầy đủ 11 sheet)</button>` : ''}
    <div class="grid2" style="margin-top:8px">
      <button class="btn" data-action="print-all">🖨️ In biên bản bộ phận</button>
      <button class="btn" data-action="print-labels-menu">🏷️ In tem QR</button>
    </div>
    ${isAdmin() ? '<button class="btn block" data-action="backup" style="margin-top:8px">💾 Sao lưu dữ liệu (.json)</button>' : ''}
  </div>`;
}

function attentionList() {
  const items = visibleAssets().filter(a => a.verifyStatus === 'rejected' || a.receiveStatus === 'rejected' || a.verifyStatus === 'pending' || (a.status === 'transfer' && !isTransferComplete(a)) || ['missing', ...DAMAGED_KEYS].includes(a.status));
  if (!items.length) return '<div class="muted">Không có mục cần chú ý 👍</div>';
  return `<div class="list">${items.slice(0, 60).map(assetRow).join('')}</div>`;
}

function viewSettings() {
  const u = currentUser();
  const ss = state.session;
  const r = ROLES[u.role] || { label: u.role, cls: '' };
  return `<h2>⚙️ Cài đặt</h2>
  <div class="card">
    <div class="row between">
      <div><h3 style="margin:0">👤 ${esc(u.name)}</h3><div class="muted">@${esc(u.username)} · <span class="badge ${r.cls}">${r.label}</span></div></div>
      <button class="btn sm red" data-action="logout">🚪 Đăng xuất</button>
    </div>
    <button class="btn block" data-action="change-my-pass" style="margin-top:10px">🔑 Đổi mật khẩu</button>
  </div>
  ${managesInventory() ? `
  <div class="card">
    <div class="row between"><h3 style="margin:0">👥 Tài khoản người dùng (${state.users.length}) ${guideButton('add-user')}</h3>${isAdmin() ? `<button class="btn sm primary" data-action="add-user">＋ Tạo user</button>` : ''}</div>
    <div style="margin-top:8px">${state.users.map(x => {
      const xr = ROLES[x.role] || { label: x.role, cls: '' };
      return `<div class="row between activity">
        <div><b>${esc(x.name)}</b> <span class="muted">@${esc(x.username)}</span> ${x.active === false ? '<span class="badge v-rejected">Khoá</span>' : ''}<br><span class="badge ${xr.cls}">${xr.label}</span></div>
        <span class="row">
          ${x.active!==false?`<button class="btn sm primary" data-action="user-depts" data-id="${esc(x.id)}">Phân công</button>`:''}
          ${isAdmin() ? `<button class="btn sm" data-action="edit-user" data-id="${x.id}" title="Sửa">✏️</button>
          <button class="btn sm" data-action="reset-user-pass" data-id="${x.id}" title="Đổi mật khẩu">🔑</button>
          ${x.id !== u.id ? `<button class="btn sm" data-action="toggle-user" data-id="${x.id}" title="${x.active === false ? 'Mở khoá' : 'Khoá'}">${x.active === false ? '🔓' : '🔒'}</button>` : ''}` : ''}
        </span>
      </div>`;
    }).join('')}</div>
  </div>
  <div class="card">
    <div class="row between"><h3 style="margin:0">🏢 Bộ phận & Phân công (${state.departments.length}) ${guideButton('add-dept')}</h3>${isAdmin() ? `<button class="btn sm primary" data-action="add-dept">＋ Thêm</button>` : ''}</div>
    ${state.departments.map(d => `<div class="activity">
      <div class="row between"><span><b>🏢 ${esc(d.name)}</b> <span class="muted">(${deptAssets(d.id).length})</span></span>
      <span class="row"><button class="btn sm primary" data-action="assign-dept" data-id="${d.id}">👥 Phân công</button>${isAdmin() ? `<button class="btn sm" data-action="rename-dept" data-id="${d.id}">✏️</button><button class="btn sm" data-action="del-dept" data-id="${d.id}">🗑️</button>` : ''}</span></div>
      <div class="muted" style="font-size:12px;margin-top:3px">${esc(teamSummary(d))}</div>
    </div>`).join('')}
  </div>
  <div class="card">
    <h3>Đợt kiểm kê</h3>
    <label class="lbl">Tên đơn vị</label><input class="input" id="setOrg" ${isAdmin()?"":"readonly"} value="${esc(ss.org)}" />
    <label class="lbl">Tên đợt kiểm kê</label><input class="input" id="setName" value="${esc(ss.name)}" />
    <button class="btn primary block" data-action="save-session" style="margin-top:12px">Lưu thông tin đợt</button>
  </div>
  <div class="card">
    <h3>Nhập danh sách tài sản (Excel / CSV)</h3>
    ${!isAdmin()?'<p class="muted">Bạn có thể nhập danh mục, kiểm kê, phân công và quản lý đợt toàn công ty. Mã bạn kiểm hoặc nhận cần người khác duyệt.</p>':''}
    <p class="muted" style="margin-top:0">Hỗ trợ trực tiếp file Báo cáo danh mục TSCĐ của công ty hoặc file Excel/CSV có cột: <b>Mã tài sản, Mã tài sản - HC, Mã tài sản - Lab, Số S/N, Tên tài sản, Loại tài sản, Số lượng, Ngày mua, Mã bộ phận, Nguyên giá, Giá trị còn lại</b>. Hai cột tiền dùng số nguyên VNĐ. Người xác nhận xem trực tiếp trong chi tiết tài sản. Quyền hiển thị chỉ áp dụng trên giao diện, dữ liệu đồng bộ và bản sao lưu có chứa giá trị tiền.</p>
    <button class="btn block" data-action="template">📄 Tải file Excel mẫu</button>
    <div class="grid2" style="margin-top:8px">
      ${!canReplace()?'<span class="muted">Đợt đã có kết quả. Chỉ Quản trị được nhập thay thế.</span>':importControl('replace','📥 Nhập (thay thế)','Dùng khi nhập toàn bộ danh mục. Danh sách mới sẽ thay danh sách hiện tại và xóa kết quả đã kiểm trong đợt này, kể cả mã trùng. Các đợt đã chốt vẫn được giữ.')}
      ${importControl('append','➕ Nhập (bổ sung)','Dùng khi cần thêm tài sản. Chỉ thêm mã mới, bỏ qua mã trùng và giữ nguyên thông tin cùng kết quả đã kiểm.')}
    </div>
  </div>
  ${isAdmin() ? `<div class="card">
    <h3>Sao lưu & Dữ liệu</h3>
    <div class="grid2">
      <button class="btn" data-action="backup">💾 Sao lưu (.json)</button>
      <button class="btn" data-action="restore">♻️ Khôi phục</button>
    </div>
    <button class="btn block red" data-action="reset-results" style="margin-top:8px">🔄 Làm lại kết quả kiểm kê</button>
  </div>` : ''}` : ''}
  <div class="card">
    <h3>📲 Cài đặt lên điện thoại</h3>
    ${deferredInstall ? '<button class="btn primary block" data-action="install">Cài ứng dụng</button>' : ''}
    <div class="muted"><b>iPhone (Safari):</b> bấm nút Chia sẻ ⬆️ → "Thêm vào MH chính".<br><b>Android (Chrome):</b> menu ⋮ → "Cài đặt ứng dụng".<br>Hỗ trợ đồng bộ tự động qua Firebase và chạy được cả khi mất mạng.</div>
  </div>`;
}

/* ---------------- Modal & Workflows ---------------- */
function openModal(html) { $('#modalBody').innerHTML = html; attachGuides($('#modalBody')); $('#modal').classList.remove('hidden'); document.body.style.overflow = 'hidden'; const sh = $('.modal-sheet'); if (sh) sh.scrollTop = 0; }
function closeModal() { hideGuide(); $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; document.body.style.overflow = ''; if (ui.view === 'scan') resumeScanner(); }

let editing = null;

function openAsset(code) {
  const a = findAsset(code); if (!a) return;
  const canChk = canCheckAsset(a);
  const canVer = canVerifyAsset(a);
  editing = { code: a.code, status: a.status === 'pending' ? 'confirmed' : a.status, toDept: a.toDept, photo: a.photo, photoTouched: false };
  const deptOpts = state.departments.filter(d => d.id !== a.dept).map(d => `<option value="${d.id}" ${a.toDept === d.id || (!a.toDept && ui.dept && ui.dept !== a.dept && ui.dept === d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('');
  const checkerUsers = state.users.filter(u => u.active !== false && ['admin', 'verifier', 'checker', 'both'].includes(u.role));

  let verifyBlock = '';
  if (a.status !== 'pending') {
    const cls = a.verifyStatus === 'approved' ? 'approved' : a.verifyStatus === 'rejected' ? 'rejected' : '';
    verifyBlock = `<div class="verify-box ${cls}">
      <b>${a.status === 'transfer' ? '📤 Đầu chuyển đi (' + esc(deptName(a.dept)) + '): ' : ''}${a.verifyStatus === 'approved' ? '✔️ Đã duyệt xác nhận' : a.verifyStatus === 'rejected' ? '↩️ Yêu cầu kiểm lại' : '🕒 Đang chờ người xác nhận duyệt'}</b>
      <div class="muted" style="margin-top:4px">
        🔍 Người kiểm: <b>${esc(a.checkedBy || '—')}</b> (${fmtTime(a.checkedAt)})<br>
        ${a.verifiedBy ? `✔️ Người xác nhận: <b>${esc(a.verifiedBy)}</b> (${fmtTime(a.verifiedAt)})<br>` : ''}
        ${a.verifyNote ? `<span style="color:var(--red)">Lý do trả lại: <b>${esc(a.verifyNote)}</b></span>` : ''}
      </div>
      ${canVer ? `<div class="grid2" style="margin-top:10px">
        <button class="btn green" data-action="approve-asset">✔️ Duyệt xác nhận</button>
        <button class="btn red" data-action="reject-asset">↩️ Trả lại kiểm lại</button>
      </div>` : (a.checkedById === currentUser()?.id && a.verifyStatus === 'pending' ? '<div class="muted" style="margin-top:6px"><i>Đang chờ người xác nhận khác duyệt.</i></div>' : '')}
    </div>`;
  }

  let receiveBlock = '';
  if (a.status === 'transfer' && a.toDept) {
    const rcls = a.receiveStatus === 'approved' ? 'approved' : a.receiveStatus === 'rejected' ? 'rejected' : '';
    const rchk = canReceiveCheck(a), rapp = canReceiveApprove(a);
    const done2 = isTransferComplete(a);
    receiveBlock = `<div class="receive-box ${rcls}">
      <b>📥 Đầu nhận điều chuyển (${esc(deptName(a.toDept))}): ${a.receiveStatus === 'approved' ? '✔️ Đã duyệt nhận' : a.receiveStatus === 'checked' ? '🕒 Đã XN nhận – chờ duyệt' : a.receiveStatus === 'rejected' ? '❌ Từ chối nhận' : '⏳ Chờ bộ phận nhận xác nhận'}</b>
      <div class="muted" style="margin-top:4px">
        ${done2 ? '<b style="color:var(--green)">✅ Đã hoàn tất xác nhận & duyệt cả 2 đầu!</b><br>' : '<i>⚠️ Cần cả 2 đầu xác nhận & duyệt thì điều chuyển mới được tính là đúng.</i><br>'}
        ${a.receivedBy ? `📥 Người XN nhận: <b>${esc(a.receivedBy)}</b> (${fmtTime(a.receivedAt)})<br>` : ''}
        ${a.receiveApprovedBy ? `✔️ Người duyệt nhận: <b>${esc(a.receiveApprovedBy)}</b> (${fmtTime(a.receiveApprovedAt)})<br>` : ''}
        ${a.receiveNote ? `<span style="color:var(--red)">Lý do từ chối: <b>${esc(a.receiveNote)}</b></span>` : ''}
      </div>
      <div class="grid2" style="margin-top:10px">
        ${rchk && (a.receiveStatus === 'pending' || a.receiveStatus === 'rejected') ? '<button class="btn blue" data-action="receive-check-asset">📥 Xác nhận đã nhận</button>' : ''}
        ${rapp ? '<button class="btn green" data-action="receive-approve-asset">✔️ Duyệt nhận ĐC</button>' : ''}
        ${(rchk || rapp) && a.receiveStatus !== 'approved' ? '<button class="btn red" data-action="receive-reject-asset">❌ Từ chối nhận</button>' : ''}
      </div>
    </div>`;
  }

  openModal(`
    <div class="row between"><div><div class="code" style="font-family:monospace;color:var(--primary);font-weight:700">${esc(a.code)} ${a.isNew ? '<span class="badge new">MỚI</span>' : ''}</div><h3 style="margin:2px 0 0">${esc(a.name)}</h3></div>
      <button class="btn sm ghost" data-action="close-modal">✕</button></div>
    <dl class="kv" style="margin:12px 0">
      <dt>Bộ phận</dt><dd>${esc(deptName(a.dept))}</dd>
      ${a.codeHC ? `<dt>Mã TS - HC</dt><dd>${esc(a.codeHC)}</dd>` : ''}
      ${a.serial ? `<dt>Số S/N</dt><dd style="overflow-wrap:anywhere">${esc(a.serial)}</dd>` : ''}
      ${a.codeLab ? `<dt>Mã TS - Lab</dt><dd>${esc(a.codeLab)}</dd>` : ''}
      ${a.sourceCode ? `<dt>Lấy từ mã cũ</dt><dd>${esc(a.sourceCode)}</dd>` : ''}
      ${a.assignedTo ? `<dt>Phân riêng cho</dt><dd>👤 ${esc(userName(a.assignedTo))}</dd>` : ''}
      <dt>Loại TS</dt><dd>${esc(a.category) || '—'}</dd>
      ${a.buyDate ? `<dt>Ngày mua</dt><dd>${esc(a.buyDate)}</dd>` : ''}
      <dt>Vị trí</dt><dd>${esc(a.location) || '—'}</dd>
      <dt>SL sổ sách</dt><dd>${a.qty} ${esc(a.unit)}</dd>
    </dl>
    ${a.money && mayReadMoney(a) ? '<div id="moneyBox" class="card"></div>' : ""}
    ${verifyBlock}
    ${receiveBlock}
    ${canChk ? `
      <label class="lbl">Kết quả kiểm kê (Bước 1: Người kiểm) ${tipBtn('Chọn kết quả thực tế. Hư hỏng chia 3 mức: Chờ sửa chữa, Chờ thanh lý, Đã thanh lý. Điều chuyển cần duyệt đủ 2 đầu.')}</label>
      <div class="status-grid" id="statusGrid">
        ${['confirmed', 'transfer', 'damaged_repair', 'damaged_liquidate', 'damaged_disposed', 'missing'].map(k => `<button class="status-opt ${editing.status === k ? 'sel' : ''}" style="color:${STATUS[k].color}" data-action="pick-status" data-s="${k}">${STATUS[k].icon} ${STATUS[k].label}</button>`).join('')}
      </div>
      <div id="transferBox" class="${editing.status === 'transfer' ? '' : 'hidden'}">
        <label class="lbl">Điều chuyển đến bộ phận</label>
        <select id="toDept" class="input"><option value="">— Chọn bộ phận nhận —</option>${deptOpts}</select>
      </div>
      <div class="grid2">
        <div><label class="lbl">SL thực tế</label><input id="actualQty" class="input" type="number" inputmode="numeric" min="0" value="${a.actualQty ?? a.qty}" /></div>
        <div><label class="lbl">Hiện trạng</label><select id="condition" class="input"><option value="">—</option>${CONDITIONS.map(c => `<option ${a.condition === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      </div>
      <label class="lbl">Vị trí thực tế</label><input id="newLocation" class="input" value="${esc(a.location)}" />
      <label class="lbl">Ghi chú</label><textarea id="note" class="input" rows="2" placeholder="Ghi chú thêm...">${esc(a.note)}</textarea>
      <label class="lbl">Ảnh minh chứng</label>
      <div class="row"><label class="btn" style="flex:1">📸 Chụp / chọn ảnh<input type="file" accept="image/*" capture="environment" id="photoInput" class="hidden"/></label>
        ${(a.photo || a.hasPhoto) ? '<button class="btn" data-action="remove-photo">🗑️</button>' : ''}</div>
      <img id="photoPrev" class="photo-prev ${a.photo ? '' : 'hidden'}" src="${a.photo || ''}" alt="" />
      ${a.hasPhoto && !a.photo && cloudConfigured() ? '<div id="photoLoading" class="muted" style="margin-top:6px">Đang tải ảnh từ đám mây...</div>' : ''}
      <button class="btn primary block" data-action="save-asset" style="margin-top:14px">💾 Lưu kết quả kiểm kê</button>
    ` : `
      <dl class="kv" style="margin:8px 0">
        <dt>Kết quả</dt><dd>${STATUS[a.status].icon} ${STATUS[a.status].label}${a.status === 'transfer' ? ' → ' + esc(deptName(a.toDept)) : ''}</dd>
        <dt>SL thực tế</dt><dd>${a.actualQty ?? '—'} ${esc(a.unit)}</dd>
        <dt>Hiện trạng</dt><dd>${esc(a.condition) || '—'}</dd>
        <dt>Ghi chú</dt><dd>${esc(a.note) || '—'}</dd>
      </dl>
      <img id="photoPrev" class="photo-prev ${a.photo ? '' : 'hidden'}" src="${a.photo || ''}" alt="" />
      ${a.hasPhoto && !a.photo && cloudConfigured() ? '<div id="photoLoading" class="muted" style="margin-top:6px">Đang tải ảnh từ đám mây...</div>' : ''}
    `}
    ${managesInventory() ? `
      <label class="lbl">Phân riêng tài sản này cho (tùy chọn)</label>
      <div class="row">
        <select id="assetAssignee" class="input"><option value="">— Theo tổ của bộ phận —</option>${checkerUsers.map(u => `<option value="${u.id}" ${a.assignedTo === u.id ? 'selected' : ''}>${esc(u.name)} (@${esc(u.username)})</option>`).join('')}</select>
        <button class="btn" data-action="save-assignee">Gán</button>
      </div>
    ` : ''}
    <div class="grid2" style="margin-top:10px">
      ${a.status !== 'pending' && canChk && (currentUser()?.role!=='verifier'||a.checkedById===currentUser().id) ? '<button class="btn" data-action="reset-asset">↩️ Huỷ kết quả</button>' : '<span></span>'}
      ${managesInventory() || (a.isNew && canChk) ? '<button class="btn" data-action="edit-asset">✏️ Sửa thông tin</button>' : '<span></span>'}
    </div>
    ${a.isNew && (isAdmin() || (canChk && currentUser()?.role!=='verifier')) ? '<button class="btn block red" data-action="delete-asset" style="margin-top:8px">🗑️ Xoá mã bổ sung</button>' : ''}
    ${a.history.length ? `<label class="lbl">Lịch sử</label>${a.history.slice(-8).reverse().map(h => `<div class="history">${fmtTime(h.t)} · <b>${esc(h.by)}</b>: ${esc(h.text)}</div>`).join('')}` : ''}
  `);
  if (a.money && mayReadMoney(a)) displayMoney(a);
  if (a.hasPhoto && !a.photo && cloudConfigured()) {
    window.Cloud.getPhoto(a.code).then(data => {
      const ld = $('#photoLoading'); if (ld) ld.remove();
      if (!data || !editing || editing.code !== a.code) return;
      a.photo = data;
      if (!editing.photoTouched) {
        editing.photo = data;
        const p = $('#photoPrev'); if (p) { p.src = data; p.classList.remove('hidden'); }
      }
    });
  }
}

function applyResult(a, status, extra = {}) {
  const u = currentUser();
  const prev = a.status;
  a.status = status;
  a.toDept = status === 'transfer' ? (extra.toDept || a.toDept) : '';
  if (extra.actualQty !== undefined) a.actualQty = extra.actualQty;
  else if (a.actualQty == null && status !== 'missing') a.actualQty = a.qty;
  if (status === 'missing' && extra.actualQty === undefined) a.actualQty = 0;
  ['condition', 'note', 'photo', 'location'].forEach(k => { if (extra[k] !== undefined) a[k] = extra[k]; });
  if (extra.photo !== undefined) a.hasPhoto = !!extra.photo;
  a.checkedBy = u ? u.name : '?';
  a.checkedById = u ? u.id : '';
  a.checkedAt = now();
  // Chuyển sang bước 2: Chờ người xác nhận duyệt
  a.verifyStatus = 'pending';
  a.verifiedBy = ''; a.verifiedById = ''; a.verifiedAt = ''; a.verifyNote = '';
  // Nếu điều chuyển: đặt trạng thái chờ bộ phận nhận xác nhận & duyệt
  if (status === 'transfer') {
    a.receiveStatus = 'pending';
    a.receivedBy = ''; a.receivedById = ''; a.receivedAt = '';
    a.receiveApprovedBy = ''; a.receiveApprovedById = ''; a.receiveApprovedAt = ''; a.receiveNote = '';
  } else {
    a.receiveStatus = '';
    a.receivedBy = ''; a.receivedById = ''; a.receivedAt = '';
    a.receiveApprovedBy = ''; a.receiveApprovedById = ''; a.receiveApprovedAt = ''; a.receiveNote = '';
  }
  const text = STATUS[status].label + (status === 'transfer' ? ' → ' + deptName(a.toDept) : '');
  a.history.push({ t: a.checkedAt, by: a.checkedBy, text: (prev !== 'pending' && prev !== status ? `${STATUS[prev].label} ⇒ ` : '') + text });
  addLog(`Kiểm (${text}): ${a.code} - ${a.name}`, a.code);
}

function approveAsset(a) {
  if(!canVerifyAsset(a)) return;
  const u = currentUser();
  a.verifyStatus = 'approved';
  a.verifiedBy = u.name; a.verifiedById = u.id; a.verifiedAt = now(); a.verifyNote = '';
  a.history.push({ t: a.verifiedAt, by: u.name, text: a.status === 'transfer' ? '✔️ Duyệt chuyển đi' : '✔️ Duyệt xác nhận' });
  addLog(`${a.status === 'transfer' ? 'Duyệt chuyển đi' : 'Duyệt xác nhận'}: ${a.code} - ${a.name}`, a.code);
}

function rejectAsset(a, reason) {
  const u = currentUser();
  a.verifyStatus = 'rejected';
  a.verifiedBy = u.name; a.verifiedById = u.id; a.verifiedAt = now(); a.verifyNote = reason;
  a.history.push({ t: a.verifiedAt, by: u.name, text: `↩️ Trả lại kiểm lại: ${reason}` });
  addLog(`Trả lại kiểm lại (${reason}): ${a.code}`, a.code);
}

function receiveCheckAsset(a) {
  const u = currentUser();
  a.receiveStatus = 'checked';
  a.receivedBy = u.name; a.receivedById = u.id; a.receivedAt = now(); a.receiveNote = '';
  a.receiveApprovedBy = ''; a.receiveApprovedById = ''; a.receiveApprovedAt = '';
  a.history.push({ t: a.receivedAt, by: u.name, text: `📥 Bên nhận (${deptName(a.toDept)}) xác nhận đã nhận` });
  addLog(`XN nhận điều chuyển (${deptName(a.toDept)}): ${a.code} - ${a.name}`, a.code);
}

function receiveApproveAsset(a) {
  if(!canReceiveApprove(a)) return;
  const u = currentUser();
  a.receiveStatus = 'approved';
  a.receiveApprovedBy = u.name; a.receiveApprovedById = u.id; a.receiveApprovedAt = now(); a.receiveNote = '';
  a.history.push({ t: a.receiveApprovedAt, by: u.name, text: `✔️ Bên nhận (${deptName(a.toDept)}) duyệt nhận điều chuyển` });
  addLog(`Duyệt nhận điều chuyển (${deptName(a.toDept)}): ${a.code} - ${a.name}`, a.code);
}

function receiveRejectAsset(a, reason) {
  const u = currentUser();
  a.receiveStatus = 'rejected';
  a.receiveApprovedBy = u.name; a.receiveApprovedById = u.id; a.receiveApprovedAt = now(); a.receiveNote = reason;
  a.history.push({ t: a.receiveApprovedAt, by: u.name, text: `❌ Bên nhận (${deptName(a.toDept)}) từ chối nhận: ${reason}` });
  addLog(`Từ chối nhận điều chuyển (${reason}): ${a.code}`, a.code);
}

function saveAssetFromModal() {
  const a = findAsset(editing.code); if (!a || !canCheckAsset(a)) return;
  const status = editing.status;
  const toDept = $('#toDept') ? $('#toDept').value : '';
  if (status === 'transfer' && !toDept) { toast('Vui lòng chọn bộ phận nhận điều chuyển'); return; }
  const q = $('#actualQty').value;
  applyResult(a, status, {
    toDept, actualQty: q === '' ? null : Math.max(0, Number(q)),
    condition: $('#condition').value, note: $('#note').value.trim(),
    ...(editing.photoTouched ? { photo: editing.photo || '' } : {}),
    location: $('#newLocation').value.trim(),
  });
  save(); closeModal(); feedback(true);
  toast(`${STATUS[status].icon} Đã lưu & chuyển chờ duyệt: ${a.code}`);
  render();
}

/* ---------------- User & Assignment Modals (Admin) ---------------- */
function openUserModal(userId = null) {
  if(!isAdmin()) return;
  const x = userId ? userById(userId) : null;
  openModal(`
    <div class="row between"><h3 style="margin:0">${x ? '✏️ Sửa tài khoản' : '👤 Tạo tài khoản mới'}</h3><button class="btn sm ghost" data-action="close-modal">✕</button></div>
    <label class="lbl">Họ và tên *</label><input id="uName" class="input" value="${esc(x?.name)}" placeholder="VD: Trần Thị B" />
    <label class="lbl">Tên đăng nhập *</label><input id="uUser" class="input" value="${esc(x?.username)}" ${x ? 'readonly' : ''} autocapitalize="off" placeholder="VD: tranb (không dấu, không cách)" />
    ${x ? '' : '<label class="lbl">Mật khẩu (≥ 4 ký tự) *</label><input id="uPass" class="input" type="text" placeholder="Nhập mật khẩu ban đầu" />'}
    <label class="lbl">Vai trò *</label>
    <select id="uRole" class="input">
      ${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${(x?.role || 'checker') === k ? 'selected' : ''}>${v.label}</option>`).join('')}
    </select>
    <p class="muted" style="margin-top:6px">• <b>Người kiểm kê:</b> kiểm mã, chụp ảnh, bổ sung mã → chờ duyệt.<br>• <b>Người xác nhận:</b> quản lý đợt, phân công, xem giá trị, kiểm kê và duyệt toàn công ty. Không tự duyệt mã mình kiểm hoặc nhận.<br>• <b>Kiểm & Xác nhận:</b> làm được cả 2 (không tự duyệt mã mình kiểm).</p>
    <button class="btn primary block" data-action="save-user" data-id="${x ? x.id : ''}" style="margin-top:12px">💾 Lưu tài khoản</button>
  `);
}

async function saveUser(userId) {
  if(!isAdmin()) return;
  const name = ($('#uName').value || '').trim();
  const username = ($('#uUser').value || '').trim().toLowerCase().replace(/\s+/g, '');
  const role = $('#uRole').value;
  if (!name || !username) { toast('Nhập đủ Họ tên và Tên đăng nhập'); return; }
  if (userId) {
    const x = userById(userId);
    x.name = name; x.role = role;
    addLog(`Cập nhật tài khoản @${x.username} (${ROLES[role].label})`);
  } else {
    const pass = $('#uPass').value || '';
    if (pass.length < 4) { toast('Mật khẩu tối thiểu 4 ký tự'); return; }
    if (state.users.some(u => u.username.toLowerCase() === username)) { toast('⚠️ Tên đăng nhập đã tồn tại'); return; }
    const salt = uid();
    const passHash = await hashPass(salt, pass);
    state.users.push({ id: uid(), username, name, role, salt, passHash, active: true, createdAt: now() });
    addLog(`Tạo tài khoản @${username} (${name} - ${ROLES[role].label})`);
  }
  save(); closeModal(); render(); toast('✅ Đã lưu tài khoản');
}

function openAssignDeptModal(deptId) {
  const d = deptById(deptId); if (!d) return;
  const checkers = state.users.filter(u => u.active !== false && ['admin', 'verifier', 'checker', 'both'].includes(u.role));
  const verifiers = state.users.filter(u => u.active !== false && ['admin', 'verifier', 'both'].includes(u.role));
  openModal(`
    <div class="row between"><h3 style="margin:0">👥 Phân công: ${esc(d.name)}</h3><button class="btn sm ghost" data-action="close-modal">✕</button></div>
    <p class="muted">Chọn 1–3 người kiểm và người xác nhận cho danh sách tài sản bộ phận này.</p>
    <label class="lbl">🔍 Người kiểm kê (chọn 1 hoặc nhiều)</label>
    <div class="check-list" id="chkList">
      ${checkers.map(u => `<label class="check-item"><input type="checkbox" value="${u.id}" ${(d.checkers || []).includes(u.id) ? 'checked' : ''} /><span><b>${esc(u.name)}</b> <span class="muted">@${esc(u.username)}</span></span></label>`).join('') || '<div class="muted">Chưa có user vai trò Kiểm kê</div>'}
    </div>
    <label class="lbl">✔️ Người xác nhận duyệt (chọn 1 hoặc nhiều)</label>
    <div class="check-list" id="verList">
      ${verifiers.map(u => `<label class="check-item"><input type="checkbox" value="${u.id}" ${(d.verifiers || []).includes(u.id) ? 'checked' : ''} /><span><b>${esc(u.name)}</b> <span class="muted">@${esc(u.username)}</span></span></label>`).join('') || '<div class="muted">Chưa có user vai trò Xác nhận</div>'}
    </div>
    <button class="btn primary block" data-action="save-assign-dept" data-id="${d.id}" style="margin-top:14px">💾 Lưu phân công</button>
  `);
}

/* ---------------- Pick from Old Asset ---------------- */
function openPickOldAsset() {
  const curDeptName = ui.dept ? deptName(ui.dept) : '';
  openModal(`
    <div class="row between"><h3 style="margin:0">📂 Lấy từ mã cũ</h3><button class="btn sm ghost" data-action="close-modal">✕</button></div>
    <p class="muted">Tìm mã có sẵn trong danh mục để <b>điều chuyển về ${curDeptName ? esc(curDeptName) : 'bộ phận đang kiểm'}</b> hoặc <b>nhân bản thành mã bổ sung mới</b>.</p>
    <input id="oldSearch" class="input" placeholder="🔍 Gõ Mã TS, Mã Lab, Mã HC hoặc Tên tài sản..." autocomplete="off" />
    <div id="oldList" class="card list" style="margin-top:10px;max-height:52vh;overflow-y:auto">${renderOldAssetList('')}</div>
  `);
  setTimeout(() => { const el = $('#oldSearch'); if (el) el.focus(); }, 50);
}

function renderOldAssetList(qStr) {
  const q = norm(qStr);
  let list = state.assets;
  if (q) list = list.filter(a => norm(a.code + ' ' + (a.codeHC || '') + ' ' + (a.codeLab || '') + ' ' + (a.serial || '') + ' ' + a.name + ' ' + deptName(a.dept)).includes(q));
  const top = list.slice(0, 40);
  if (!top.length) return '<div class="empty">Không tìm thấy mã cũ phù hợp</div>';
  return top.map(a => `
    <div class="asset" style="cursor:default">
      <div class="info">
        <div class="codes"><span class="code-pill">${esc(a.code)}</span>${a.codeLab ? `<span class="subcode-pill">Lab: ${esc(a.codeLab)}</span>` : ''}</div>
        <div class="name">${esc(a.name)}</div>
        <div class="meta">Bộ phận: <b>${esc(deptName(a.dept))}</b> · ${STATUS[a.status]?.label || ''}</div>
        <div class="row wrap" style="margin-top:8px">
          ${ui.dept && a.dept !== ui.dept ? transferHereButton(a) : `<button class="btn sm primary" data-action="open-asset" data-code="${esc(a.code)}">🔎 Mở kiểm mã này</button>`}
          <button class="btn sm" data-action="old-clone" data-code="${esc(a.code)}">📋 Nhân bản mã mới</button>
        </div>
      </div>
    </div>
  `).join('') + (list.length > 40 ? `<div class="muted" style="text-align:center;padding:8px">Đang hiện 40/${list.length} mã — gõ thêm từ khoá để thu hẹp</div>` : '');
}

/* ---------------- Add / Edit Asset ---------------- */
function suggestCode() {
  const y = state.session.year || new Date().getFullYear();
  let i = state.assets.filter(a => a.isNew).length + 1, code;
  do { code = `BS${y}-${String(i).padStart(3, '0')}`; i++; } while (findAsset(code));
  return code;
}

function openAddAsset(prefill = '', editCode = null, cloneFrom = null) {
  const a = editCode ? findAsset(editCode) : null;
  const src = cloneFrom ? findAsset(cloneFrom) : null;
  const tpl = a || src;
  const depts = managesInventory() ? state.departments : visibleDepts().filter(d => canCheckDept(d.id));
  const defDept = a ? a.dept : (ui.dept || (ui.view === 'scan' && $('#scanDept') ? $('#scanDept').value : '') || (depts[0]?.id || ''));
  const cats = [...new Set(state.assets.map(x => x.category).filter(Boolean))];
  openModal(`
    <div class="row between"><h3 style="margin:0">${a ? '✏️ Sửa thông tin tài sản' : src ? '📂 Bổ sung lấy từ mã cũ' : '🆕 Bổ sung mã tài sản'}</h3><button class="btn sm ghost" data-action="close-modal">✕</button></div>
    ${src ? `<p class="muted">Đang lấy thông tin từ mã cũ <b>${esc(src.code)}</b> (${esc(deptName(src.dept))}). Nhập mã mới bên dưới để lưu.</p>` : a ? '' : '<p class="muted">Dùng khi phát hiện tài sản chưa có trong sổ sách. Mã sẽ được đánh dấu <b>MỚI</b> trong báo cáo.</p>'}
    <input type="hidden" id="fSourceCode" value="${esc(a ? (a.sourceCode || '') : (src ? src.code : ''))}" />
    <label class="lbl">Mã tài sản *</label>
    <div class="row"><input id="fCode" class="input" value="${esc(a ? a.code : (prefill || suggestCode()))}" ${a ? 'readonly' : ''} autocomplete="off"/>${a ? '' : '<button class="btn" data-action="gen-code" title="Tạo mã tự động">🎲</button>'}</div>
    <label class="lbl">Tên tài sản *</label><input id="fName" class="input" value="${esc(tpl?.name)}" />
    <label class="lbl">Bộ phận *</label>
    <select id="fDept" class="input"><option value="">— Chọn —</option>${depts.map(d => `<option value="${d.id}" ${defDept === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
    <div class="grid2">
      <div><label class="lbl">Mã TS - HC</label><input id="fCodeHC" class="input" value="${esc(a ? a.codeHC : '')}" /></div>
      <div><label class="lbl">Mã TS - Lab</label><input id="fCodeLab" class="input" value="${esc(a ? a.codeLab : '')}" /></div>
      <div><label class="lbl" for="fSerial">Số S/N</label><input id="fSerial" class="input" value="${esc(a?.serial || '')}" /></div>
      <div><label class="lbl">Loại tài sản</label><input id="fCat" class="input" list="catList" value="${esc(tpl?.category)}" /><datalist id="catList">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
      <div><label class="lbl">ĐVT</label><input id="fUnit" class="input" value="${esc(tpl?.unit || 'Cái')}" /></div>
      <div><label class="lbl">Số lượng</label><input id="fQty" class="input" type="number" inputmode="numeric" min="0" value="${a ? a.qty : 1}" /></div>
      <div><label class="lbl">Ngày mua</label><input id="fBuyDate" class="input" type="date" value="${esc(tpl?.buyDate)}" /></div>
    </div>
    <label class="lbl">Vị trí</label><input id="fLoc" class="input" value="${esc(a ? a.location : '')}" />
    <label class="lbl">Ghi chú</label><textarea id="fNote" class="input" rows="2">${esc(a ? a.note : (src ? 'Lấy từ mã cũ: ' + src.code : ''))}</textarea>
    ${a ? '' : '<label class="switch" style="margin-top:10px"><input type="checkbox" id="fConfirm" checked/> Đánh dấu đã kiểm (chờ xác nhận) luôn</label>'}
    <button class="btn primary block" data-action="${a ? 'save-edit' : 'save-new'}" style="margin-top:14px">💾 Lưu</button>
  `);
}

function saveNewAsset(isEdit) {
  if(!currentUser()||periods.closed)return;
  const code = $('#fCode').value.trim(), name = $('#fName').value.trim(), dept = $('#fDept').value;
  if (!code || !name || !dept) { toast('Vui lòng nhập Mã, Tên và Bộ phận'); return; }
  const sourceCode = ($('#fSourceCode')?.value || '').trim();
  const data = { serial: $('#fSerial').value.trim(), codeHC: ($('#fCodeHC')?.value || '').trim(), codeLab: ($('#fCodeLab')?.value || '').trim(), name, dept, category: $('#fCat').value.trim(), unit: $('#fUnit').value.trim() || 'Cái', qty: $('#fQty').value === '' ? 1 : Number($('#fQty').value), buyDate: ($('#fBuyDate')?.value || '').trim(), location: $('#fLoc').value.trim(), note: $('#fNote').value.trim(), sourceCode };
  const u = currentUser();
  if(!isEdit&&!canCheckDept(dept)) return;
  if (isEdit) {
    const a = findAsset(code); if(!a||(!managesInventory()&&!(a.isNew&&canCheckAsset(a)&&canCheckDept(dept)))) return; Object.assign(a, data);
    a.history.push({ t: now(), by: u.name, text: 'Sửa thông tin' });
    addLog(`Sửa thông tin: ${code}`, code);
  } else {
    if (findAsset(code)) { toast('⚠️ Mã đã tồn tại!'); return; }
    const a = newAsset({ code, ...data, isNew: true });
    a.history.push({ t: now(), by: u.name, text: sourceCode ? `Bổ sung lấy từ mã cũ ${sourceCode}` : 'Bổ sung mã mới' });
    state.assets.push(a);
    addLog(`${sourceCode ? `Bổ sung từ mã cũ ${sourceCode}` : 'Bổ sung mã mới'}: ${code} - ${name} (${deptName(dept)})`, code);
    if ($('#fConfirm').checked) applyResult(a, 'confirmed');
  }
  state.isSample = false;
  save(); closeModal(); feedback(true); toast('✅ Đã lưu ' + code); render();
}

/* Photo compression */
function compressImage(file, max = 900, q = 0.6) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = img.width * r; c.height = img.height * r;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', q));
    };
    img.onerror = reject; img.src = url;
  });
}

/* ---------------- Scanner ---------------- */
async function startScanner() {
  const msg = $('#scanMsg');
  if (!window.Html5Qrcode) { msg.textContent = 'Không tải được thư viện quét (cần mạng lần đầu). Hãy nhập mã thủ công.'; return; }
  if (!window.isSecureContext) { msg.innerHTML = '⚠️ Camera chỉ hoạt động trên <b>HTTPS</b> hoặc localhost.'; return; }
  try {
    stopScanner();
    ui.scanner = new Html5Qrcode('reader', { verbose: false });
    await ui.scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: (w, h) => { const s = Math.min(w, h) * 0.75; return { width: s, height: s * 0.75 }; } }, onScan, () => {});
    msg.textContent = 'Đưa mã QR / Barcode vào khung hình';
  } catch (e) {
    msg.textContent = '❌ Không mở được camera: ' + (e.message || e) + '. Hãy cấp quyền camera hoặc nhập mã thủ công.';
  }
}
function stopScanner() {
  const s = ui.scanner; ui.scanner = null;
  if (s) { try { s.stop().then(() => s.clear()).catch(() => {}); } catch {} }
}
function pauseScanner() { try { ui.scanner && ui.scanner.pause(true); } catch {} }
function resumeScanner() { try { ui.scanner && ui.scanner.resume(); } catch {} ui.scanBusy = false; }

let lastScan = { code: '', t: 0 };
function onScan(text) {
  const code = String(text).trim();
  if (ui.scanBusy) return;
  if (code === lastScan.code && Date.now() - lastScan.t < 2500) return;
  lastScan = { code, t: Date.now() };
  handleCode(code);
}
function pushScanHistory(html) {
  ui.scanned = [html, ...(ui.scanned || [])].slice(0, 15);
  const el = $('#scanHistory'); if (el) el.innerHTML = ui.scanned.map(s => `<div class="activity">${s}</div>`).join('');
}

function handleCode(code) {
  if(periods.busy||periods.closed||ui.view==="review"||ui.view==="periods") return;
  const a = findAsset(code);
  const curDept = ($('#scanDept') && $('#scanDept').value) || ui.dept || '';
  if (!a) {
    feedback(false); ui.scanBusy = true; pauseScanner();
    pushScanHistory(`❓ <b>${esc(code)}</b> — không có trong danh sách`);
    if (curDept && canCheckDept(curDept) && confirm(`Mã "${code}" chưa có trong danh sách.\nBổ sung mã mới?`)) { ui.dept = curDept; openAddAsset(code); }
    else { toast(`Không thấy mã "${code}"`); resumeScanner(); }
    return;
  }
  if (ui.autoConfirm && curDept && a.dept!==curDept && a.status==='transfer') { ui.scanBusy=true; pauseScanner(); openAsset(a.code); return; }
  if (ui.autoConfirm && curDept) {
    if (a.dept === curDept && a.verifyStatus === 'pending' && canVerifyAsset(a)) {
      approveAsset(a); save(); feedback(true);
      pushScanHistory(`✔️ <b>${esc(a.code)}</b> Đã duyệt xác nhận`);
      toast('✔️ Đã duyệt ' + a.code); updateMini(); return;
    }
    if (canCheckAsset(a)) {
      if (a.dept !== curDept && a.status !== 'transfer') {
        feedback(false); ui.scanBusy = true; pauseScanner();
        if (confirm(`"${a.code} - ${a.name}" thuộc ${deptName(a.dept)}.\nĐiều chuyển về ${deptName(curDept)}?`)) {
          applyResult(a, 'transfer', { toDept: curDept }); save();
          pushScanHistory(`🔁 <b>${esc(a.code)}</b> ${esc(a.name)} → ${esc(deptName(curDept))}`);
          toast('🔁 Đã điều chuyển ' + a.code);
        }
        resumeScanner(); updateMini(); return;
      }
      if (a.status === 'pending' || a.verifyStatus === 'rejected') {
        applyResult(a, 'confirmed'); save(); feedback(true);
        pushScanHistory(`✅ <b>${esc(a.code)}</b> ${esc(a.name)} (chờ duyệt)`);
        toast('✅ Đã kiểm ' + a.code); updateMini(); return;
      }
    }
  }
  feedback(true); ui.scanBusy = true; pauseScanner();
  pushScanHistory(`🔎 <b>${esc(a.code)}</b> ${esc(a.name)}`);
  openAsset(a.code);
}

/* ---------------- Excel import / export ---------------- */
function readVnd(value, code) {
  let s = String(value ?? '').trim().replace(/\s*(?:đ|₫|vnd)$/i, '').trim();
  if (!s) return null;
  if (/^\d{1,3}([., ])\d{3}(?:\1\d{3})*$/.test(s)) s = s.replace(/[., ]/g,'');
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(Number(s))) throw Error('Số tiền không hợp lệ tại mã ' + code + '. Dùng số nguyên VNĐ.');
  return Number(s);
}
function mayReadMoney(a) {
  const u=currentUser();
  return !!a && (managesInventory() || (u?.role==='both' && [a.dept,a.status==='transfer'&&a.toDept].some(id=>id&&deptById(id)?.verifiers?.includes(u.id))));
}
function displayMoney(a) {
  const box = $('#moneyBox');
  if (!box || !mayReadMoney(a)) return;
  if (!Array.isArray(a.money)) {
    box.textContent = 'Giá trị đã mã hóa ở phiên bản cũ. Cần nhập lại từ file Excel gốc.';
    return;
  }
  const fmt = n => Number.isSafeInteger(n) ? n.toLocaleString('vi-VN') + ' ₫' : '—';
  box.innerHTML = '<dl><dt>Nguyên giá</dt><dd>'+fmt(a.money[0])+'</dd><dt>Giá trị còn lại</dt><dd>'+fmt(a.money[1])+'</dd></dl>';
}

const COLS = {
  cost: ['nguyen gia','nguyen gia (vnd)','nguyen gia (vnđ)','nguyen gia ts','nguyen gia tscd'],
  residual: ['gia tri con lai','gtcl','gia tri con lai (vnd)','gia tri con lai (vnđ)'],
  code: ['ma tai san', 'ma ts', 'ma', 'code', 'so the'],
  codeHC: ['ma tai san - hc', 'ma ts - hc', 'ma hc'],
  serial: ['so s/n','s/n','sn','so sn','serial','serial number','serial no','serial no.','so serial','so seri','so se-ri','so se ri'],
  codeLab: ['ma tai san - lab', 'ma ts - lab', 'ma lab'],
  name: ['ten tai san', 'ten ts', 'ten', 'name'],
  dept: ['ma bo phan', 'bo phan', 'phong ban', 'don vi su dung', 'phong', 'department'],
  category: ['loai tai san', 'loai', 'nhom', 'category'],
  unit: ['dvt', 'don vi tinh', 'don vi', 'unit'],
  qty: ['so luong', 'sl', 'qty'],
  buyDate: ['ngay mua', 'ngay ghi tang', 'buy date'],
  location: ['vi tri', 'noi dat', 'location'],
  note: ['ghi chu', 'note'],
};

function pickFile(accept, cb) {
  const inp = $('#fileInput'); inp.value = ''; inp.accept = accept;
  inp.onchange = () => { const f = inp.files[0]; if (f) cb(f); };
  inp.click();
}

function importExcel(replace) {
  if (!managesInventory() || periods.closed) return;
  if (replace && !canReplace()) return toast('Đợt đã có kết quả. Chỉ Quản trị được thay thế.');
  if (!window.XLSX) { toast('Chưa tải được thư viện Excel (cần mạng)'); return; }
  pickFile('.xlsx,.xls,.csv', async f => {
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', raw: /\.csv$/i.test(f.name) });
      const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      // Tự tìm dòng tiêu đề (hỗ trợ cả file báo cáo có tên công ty ở đầu)
      let hdrIdx = raw.findIndex(r => Array.isArray(r) && r.some(c => COLS.code.includes(norm(c))) && r.some(c => COLS.name.includes(norm(c))));
      if (hdrIdx < 0) { alert('Không tìm thấy cột "Mã tài sản" và "Tên tài sản". Hãy dùng file mẫu.'); return; }
      const headers = raw[hdrIdx].map(c => String(c || '').trim());
      const map = {};
      for (const [field, aliases] of Object.entries(COLS)) {
        const idx = headers.findIndex(h => aliases.includes(norm(h)));
        if (idx >= 0) map[field] = idx;
      }
      if (map.serial != null) {
        const sheet=wb.Sheets[wb.SheetNames[0]];
        const start=XLSX.utils.decode_range(sheet['!ref']).s;
        for(let i=hdrIdx+1;i<raw.length;i++){
          const cell=sheet[XLSX.utils.encode_cell({r:start.r+i,c:start.c+map.serial})];
          raw[i][map.serial]=String(cell?.w ?? cell?.v ?? '').trim();
        }
      }
      const dataRows = raw.slice(hdrIdx + 1).filter(r => {
        const code = String(r[map.code] ?? '').trim();
        const name = String(r[map.name] ?? '').trim();
        return code && norm(name) !== 'tong cong';
      });
      if (!dataRows.length) { toast('File không có dữ liệu tài sản'); return; }
      if (replace && !confirm(`Thay thế toàn bộ ${state.assets.length} tài sản hiện có bằng ${dataRows.length} dòng trong file?`)) return;
      if (!managesInventory() || periods.closed || (replace&&!canReplace())) return toast('Không được thay thế khi đã có kết quả. Hãy nhập bổ sung.');
      const amounts = new Map();
      const seen = new Set();
      for (const row of dataRows) {
        const code = String(row[map.code]).trim();
        if (seen.has(code) || (!replace && findAsset(code))) continue;
        seen.add(code);
        const pair = [readVnd(row[map.cost],code), readVnd(row[map.residual],code)];
        if (pair.some(v => v !== null)) amounts.set(code,pair);
      }

      if (replace) state.assets = [];
      let added = 0, skipped = 0;
      dataRows.forEach(r => {
        const code = String(r[map.code]).trim();
        if (findAsset(code)) { skipped++; return; }
        const dn = String(map.dept != null ? r[map.dept] : '').trim() || 'Chưa phân bộ phận';
        let d = state.departments.find(x => norm(x.name) === norm(dn));
        if (!d) { d = { id: uid(), name: dn, checkers: [], verifiers: [] }; state.departments.push(d); }
        let hc = map.codeHC != null ? String(r[map.codeHC] ?? '').trim() : '';
        if (hc === '.') hc = '';
        state.assets.push(newAsset({
          code, codeHC: hc, serial: map.serial == null ? '' : r[map.serial],
          codeLab: map.codeLab != null ? String(r[map.codeLab] ?? '').trim() : '',
          name: String(r[map.name] ?? '').trim(), dept: d.id,
          category: map.category != null ? String(r[map.category] ?? '').trim() : '',
          unit: map.unit != null ? String(r[map.unit] ?? '').trim() || 'Cái' : 'Cái',
          qty: map.qty != null ? r[map.qty] : 1,
          buyDate: map.buyDate != null ? String(r[map.buyDate] ?? '').trim() : '',
          location: map.location != null ? String(r[map.location] ?? '').trim() : '',
          note: map.note != null ? String(r[map.note] ?? '').trim() : '',
        }));
        if (amounts.has(code)) state.assets.at(-1).money = amounts.get(code);
        added++;
      });
      state.isSample = false; ui.dept = null;
      addLog(`Nhập Excel: ${added} tài sản${skipped ? `, bỏ qua ${skipped} mã trùng` : ''}`);
      save(); render(); toast(`📥 Đã nhập ${added} tài sản${skipped ? ` (bỏ qua ${skipped} trùng)` : ''}`, 3500);
    } catch (e) { alert('Lỗi đọc file: ' + e.message); }
  });
}

function downloadTemplate() {
  if (!window.XLSX) { toast('Chưa tải được thư viện Excel'); return; }
  const data = [
    { 'Mã tài sản': 'AL.2507.001', 'Mã tài sản - HC': 'AL.2507.001', 'Mã tài sản - Lab': 'HC/EQ/ISO01.09', 'Số S/N': '00123456', 'Tên tài sản': 'Máy nghiền bi', 'Loại tài sản': 'TSCD01', 'Số lượng': 1, 'Ngày mua': '2025-07-04', 'Mã bộ phận': 'SG-LSG-DV', 'Nguyên giá': 12000000, 'Giá trị còn lại': 8000000, 'Vị trí': '', 'Ghi chú': '' },
  ];
  const wb = XLSX.utils.book_new(); const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [16, 16, 18, 22, 32, 12, 10, 12, 16, 19, 21, 14, 20].map(w => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, 'DanhMucTSCD');
  XLSX.writeFile(wb, 'mau_danh_muc_tai_san.xlsx');
}

function exportExcel(roster=state.users,archiveName='') {
  if(!managesInventory())return;
  const rosterName=id=>roster.find(u=>u.id===id)?.name||'';
  if (!window.XLSX) { toast('Chưa tải được thư viện Excel'); return; }
  const row = (a, i) => ({
    'STT': i + 1, 'Mã tài sản': a.code, 'Mã TS - HC': a.codeHC || '', 'Mã TS - Lab': a.codeLab || '', 'Số S/N': a.serial || '',
    'Tên tài sản': a.name, 'Mã bộ phận': deptName(a.dept),
    'Phân riêng': rosterName(a.assignedTo), 'Loại tài sản': a.category, 'ĐVT': a.unit,
    'SL sổ sách': a.qty, 'SL thực tế': a.actualQty ?? '', 'Chênh lệch': a.actualQty != null ? a.actualQty - a.qty : '',
    'Ngày mua': a.buyDate || '', 'Vị trí': a.location,
    'Kết quả': (STATUS[a.status] || STATUS.pending).label,
    'Chuyển đến BP': a.status === 'transfer' ? deptName(a.toDept) : '',
    'Hiện trạng': a.condition, 'Ghi chú': a.note,
    'Bổ sung mới': a.isNew ? (a.sourceCode ? 'Từ mã cũ: ' + a.sourceCode : 'Tạo mới') : '',
    'Người kiểm (đầu đi)': a.checkedBy, 'Giờ kiểm': fmtTime(a.checkedAt),
    'Duyệt đầu đi': a.verifyStatus === 'approved' ? 'Đã duyệt' : a.verifyStatus === 'rejected' ? 'Trả lại' : a.verifyStatus === 'pending' ? 'Chờ duyệt' : '',
    'Người duyệt đầu đi': a.verifiedBy, 'Giờ duyệt đi': fmtTime(a.verifiedAt), 'Lý do trả lại': a.verifyNote,
    'XN bên nhận ĐC': a.status === 'transfer' ? (a.receivedBy || 'Chưa XN') : '',
    'Giờ XN nhận': a.status === 'transfer' ? fmtTime(a.receivedAt) : '',
    'Duyệt bên nhận ĐC': a.status === 'transfer' ? (a.receiveStatus === 'approved' ? 'Đã duyệt' : a.receiveStatus === 'rejected' ? 'Từ chối' : a.receiveStatus === 'checked' ? 'Chờ duyệt' : 'Chờ XN') : '',
    'Người duyệt nhận': a.status === 'transfer' ? a.receiveApprovedBy : '',
    'Giờ duyệt nhận': a.status === 'transfer' ? fmtTime(a.receiveApprovedAt) : '',
    'Lý do từ chối nhận': a.status === 'transfer' ? a.receiveNote : '',
    'Hoàn tất ĐC 2 đầu': a.status === 'transfer' ? (isTransferComplete(a) ? 'Đúng (Đủ 2 đầu)' : 'Chưa hoàn tất') : '',
  });
  const wb = XLSX.utils.book_new();
  const add = (name, list) => {
    const ws = XLSX.utils.json_to_sheet(list.length ? list : [{ 'Thông báo': 'Không có dữ liệu' }]);
    if (list.length) ws['!cols'] = Object.keys(list[0]).map(k => ({ wch: Math.max(8, Math.min(32, k.length + 4, ...list.map(r => String(r[k] ?? '').length + 2))) }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  const depts = visibleDepts();
  const summary = depts.map(d => { const p = deptProgress(d.id), s = p.ds; return { 'Mã bộ phận': d.name, 'Người kiểm': (d.checkers || []).map(rosterName).join(', '), 'Người xác nhận': (d.verifiers || []).map(rosterName).join(', '), 'TS gốc': s.total, '📥 Chuyển đến': p.inc.length, '📥 Đã duyệt nhận': p.incApproved, 'Tổng việc': p.workTotal, 'Hoàn tất (%)': p.vPct, 'Xác nhận': s.confirmed, '📤 Chuyển đi': s.transfer, '📤 ĐC xong 2 đầu': s.transferDone, 'HH chờ sửa chữa': s.damaged_repair, 'HH chờ thanh lý': s.damaged_liquidate, 'HH đã thanh lý': s.damaged_disposed, 'Không tìm thấy': s.missing, 'Bổ sung mới': s.isNew }; });
  const progress = depts.map(d => deptProgress(d.id));
  const totalWork = progress.reduce((sum, p) => sum + p.workTotal, 0);
  const totalApproved = progress.reduce((sum, p) => sum + p.workApproved, 0);
  const totalPct = totalWork ? Math.min(totalApproved === totalWork ? 100 : 99, Math.round(totalApproved / totalWork * 100)) : 0;
  const sum = key => summary.reduce((n, row) => n + row[key], 0);
  summary.push({ 'Mã bộ phận': 'TỔNG CỘNG', 'Người kiểm': '', 'Người xác nhận': '', 'TS gốc': sum('TS gốc'), '📥 Chuyển đến': sum('📥 Chuyển đến'), '📥 Đã duyệt nhận': sum('📥 Đã duyệt nhận'), 'Tổng việc': totalWork, 'Hoàn tất (%)': totalPct, 'Xác nhận': sum('Xác nhận'), '📤 Chuyển đi': sum('📤 Chuyển đi'), '📤 ĐC xong 2 đầu': sum('📤 ĐC xong 2 đầu'), 'HH chờ sửa chữa': sum('HH chờ sửa chữa'), 'HH chờ thanh lý': sum('HH chờ thanh lý'), 'HH đã thanh lý': sum('HH đã thanh lý'), 'Không tìm thấy': sum('Không tìm thấy'), 'Bổ sung mới': sum('Bổ sung mới') });
  const sorted = [...visibleAssets()].sort((a, b) => deptName(a.dept).localeCompare(deptName(b.dept)) || a.code.localeCompare(b.code));
  add('Tổng hợp', summary);
  add('Chi tiết', sorted.map(row));
  add('Điều chuyển (2 đầu)', sorted.filter(a => a.status === 'transfer').map(row));
  add('HH chờ sửa chữa', sorted.filter(a => a.status === 'damaged_repair').map(row));
  add('HH chờ thanh lý', sorted.filter(a => a.status === 'damaged_liquidate').map(row));
  add('HH đã thanh lý', sorted.filter(a => a.status === 'damaged_disposed').map(row));
  add('Không tìm thấy', sorted.filter(a => a.status === 'missing').map(row));
  add('Bổ sung mới', sorted.filter(a => a.isNew).map(row));
  add('Chờ duyệt', sorted.filter(a => a.verifyStatus === 'pending' || (a.status === 'transfer' && !isTransferComplete(a))).map(row));
  add('Trả lại - Từ chối', sorted.filter(a => a.verifyStatus === 'rejected' || a.receiveStatus === 'rejected').map(row));
  add('Nhật ký', state.log.map(l => ({ 'Thời gian': fmtTime(l.t), 'Người thực hiện': l.by, 'Nội dung': l.text })));
  XLSX.writeFile(wb, archiveName ? 'kiem_ke_'+archiveName.replace(/[^\p{L}\p{N}_-]/gu,'_')+'.xlsx' : `ket_qua_kiem_ke_${new Date().toISOString().slice(0, 10)}.xlsx`);
  toast('📗 Đã xuất file Excel (11 sheet)');
}

/* ---------------- Backup / Restore ---------------- */
function downloadBlob(content, filename, type) {
  const blob = new Blob([content], { type }); const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
async function backup() {
  if(!isAdmin()) return;
  const name = `kiemke_backup_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  const json = JSON.stringify(state);
  try {
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
      await navigator.share({ files: [file], title: 'Sao lưu kiểm kê' }); return;
    }
  } catch (e) { if (e.name === 'AbortError') return; }
  downloadBlob(json, name, 'application/json');
  toast('💾 Đã tải file sao lưu');
}
function restore() {
  if(!isAdmin()) return;
  pickFile('.json,application/json', async f => {
    try {
      const d = JSON.parse(await f.text());
      if(!isAdmin()||periods.closed)return;
      if (!d.assets || !d.departments) throw new Error('File không đúng định dạng');
      if (!confirm(`Ghi đè dữ liệu hiện tại bằng bản sao lưu (${d.assets.length} tài sản)?`)) return;
      const keepUsers = state.users;
      state = { ...emptyState(), ...d, periodId:state.periodId, users: d.users && d.users.length ? d.users : keepUsers };
      save(); ui.dept = null; render(); toast('♻️ Đã khôi phục');
    } catch (e) { alert('Lỗi: ' + e.message); }
  });
}

/* ---------------- Print ---------------- */
function printDept(ids) {
  const today = new Date();
  const html = ids.map(id => {
    const d = deptById(id) || { name: '', checkers: [], verifiers: [] };
    const p = deptProgress(id);
    const list = p.own.sort((a, b) => a.code.localeCompare(b.code));
    const incList = p.inc.sort((a, b) => a.code.localeCompare(b.code));
    const s = p.ds;
    const chkNames = (d.checkers || []).map(userName).filter(Boolean).join(', ');
    const verNames = (d.verifiers || []).map(userName).filter(Boolean).join(', ');
    const ownRows = list.map((a, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(a.code)}${a.isNew ? ' <b>(MỚI)</b>' : ''}</td><td>${esc(a.codeLab)}</td><td>${esc(a.name)}</td><td style="text-align:center">${a.qty}</td><td style="text-align:center">${a.actualQty ?? ''}</td><td>${STATUS[a.status].label}${a.status === 'transfer' ? ' → <b>' + esc(deptName(a.toDept)) + '</b>' + (isTransferComplete(a) ? ' (Xong 2 đầu)' : ' (Chờ bên nhận)') : ''}</td><td>${esc(a.checkedBy)}</td><td>${a.verifyStatus === 'approved' ? esc(a.verifiedBy) : a.verifyStatus === 'pending' ? 'Chờ duyệt' : ''}</td><td>${esc([a.condition, a.note].filter(Boolean).join('; '))}</td></tr>`).join('');
    const incRows = incList.map((a, i) => `<tr style="background:#f3e8ff"><td style="text-align:center">${list.length + i + 1}</td><td><b>[📥 NHẬN TỪ ${esc(deptName(a.dept))}]</b><br>${esc(a.code)}</td><td>${esc(a.codeLab)}</td><td>${esc(a.name)}</td><td style="text-align:center">${a.qty}</td><td style="text-align:center">${a.actualQty ?? a.qty}</td><td><b>Nhận điều chuyển</b> (${a.receiveStatus === 'approved' ? 'Đã duyệt nhận' : a.receiveStatus === 'checked' ? 'Chờ duyệt nhận' : a.receiveStatus === 'rejected' ? 'Từ chối nhận' : 'Chờ XN nhận'})</td><td>${esc(a.receivedBy || '—')}</td><td>${esc(a.receiveApprovedBy || '—')}</td><td>${esc([a.receiveNote, a.note].filter(Boolean).join('; '))}</td></tr>`).join('');
    return `<div class="p-page">
      <div style="display:flex;justify-content:space-between"><div><b>${esc(state.session.org)}</b><br>Bộ phận: ${esc(d.name)}</div><div class="p-center"><b>CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập - Tự do - Hạnh phúc</u></div></div>
      <h2 class="p-center" style="margin:18px 0 4px">BIÊN BẢN KIỂM KÊ TÀI SẢN</h2>
      <div class="p-center"><i>${esc(state.session.name)} — Ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}</i></div>
      <table class="p-table"><thead><tr><th>STT</th><th>Mã TS / Nguồn</th><th>Mã Lab</th><th>Tên tài sản</th><th>SL sổ</th><th>SL thực</th><th>Kết quả</th><th>Người kiểm / XN nhận</th><th>Người duyệt</th><th>Ghi chú</th></tr></thead>
      <tbody>${ownRows}${incRows}</tbody></table>
      <p>TS gốc: <b>${s.total}</b> · <b>📥 Chuyển đến: ${incList.length}</b> (đã duyệt nhận: ${p.incApproved}) · Hoàn tất: <b>${p.workApproved}/${p.workTotal} (${p.vPct}%)</b> — Xác nhận: ${s.confirmed}; 📤 Chuyển đi: ${s.transfer} (xong 2 đầu: ${s.transferDone}); HH chờ sửa: ${s.damaged_repair}; HH chờ thanh lý: ${s.damaged_liquidate}; HH đã thanh lý: ${s.damaged_disposed}; Không tìm thấy: ${s.missing}; Bổ sung mới: ${s.isNew}.</p>
      <div class="p-sign">
        <div><b>Trưởng bộ phận</b><br><i>(Ký, ghi rõ họ tên)</i></div>
        <div><b>Người kiểm kê</b><br><i>(Ký, ghi rõ họ tên)</i><br><br><br><br>${esc(chkNames)}</div>
        <div><b>Người xác nhận</b><br><i>(Ký, ghi rõ họ tên)</i><br><br><br><br>${esc(verNames)}</div>
      </div>
    </div>`;
  }).join('');
  $('#print-area').innerHTML = html;
  setTimeout(() => window.print(), 100);
}

function printHeader(title) {
  const today = new Date();
  return `<div style="display:flex;justify-content:space-between"><div><b>${esc(state.session.org)}</b></div><div class="p-center"><b>CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập - Tự do - Hạnh phúc</u></div></div>
    <h2 class="p-center" style="margin:18px 0 4px">${title}</h2>
    <div class="p-center"><i>${esc(state.session.name)} — Ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}</i></div>`;
}

function printTransferReport() {
  const list = visibleAssets().filter(a => a.status === 'transfer');
  if (!list.length) { toast('Không có tài sản điều chuyển'); return; }
  $('#print-area').innerHTML = `<div class="p-page">${printHeader('BIÊN BẢN ĐIỀU CHUYỂN TÀI SẢN (XÁC NHẬN 2 ĐẦU)')}
    <table class="p-table"><thead><tr><th>STT</th><th>Mã TS</th><th>Tên tài sản</th><th>Từ BP</th><th>Đến BP</th><th>Bên giao (Kiểm / Duyệt)</th><th>Bên nhận (XN / Duyệt)</th><th>Kết quả</th></tr></thead>
    <tbody>${list.map((a, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(a.code)}</td><td>${esc(a.name)}</td><td>${esc(deptName(a.dept))}</td><td>${esc(deptName(a.toDept))}</td><td>${esc(a.checkedBy)} / ${a.verifyStatus === 'approved' ? esc(a.verifiedBy) : 'Chờ duyệt'}</td><td>${esc(a.receivedBy || 'Chưa XN')} / ${a.receiveStatus === 'approved' ? esc(a.receiveApprovedBy) : 'Chờ duyệt'}</td><td>${isTransferComplete(a) ? 'Hoàn tất' : 'Chưa đủ 2 đầu'}</td></tr>`).join('')}</tbody></table>
    <div class="p-sign"><div><b>Đại diện Bên giao</b><br><i>(Ký, ghi rõ họ tên)</i></div><div><b>Đại diện Bên nhận</b><br><i>(Ký, ghi rõ họ tên)</i></div><div><b>Ban Giám đốc / Kế toán</b><br><i>(Ký, ghi rõ họ tên)</i></div></div></div>`;
  setTimeout(() => window.print(), 100);
}

function printDamagedReport() {
  const list = visibleAssets().filter(a => DAMAGED_KEYS.includes(a.status));
  if (!list.length) { toast('Không có tài sản hư hỏng'); return; }
  $('#print-area').innerHTML = `<div class="p-page">${printHeader('BIÊN BẢN TÀI SẢN HƯ HỎNG / SỬA CHỮA / THANH LÝ')}
    <table class="p-table"><thead><tr><th>STT</th><th>Mã TS</th><th>Mã Lab</th><th>Tên tài sản</th><th>Bộ phận</th><th>Phân loại hư hỏng</th><th>Ghi chú</th><th>Người kiểm</th><th>Người xác nhận</th></tr></thead>
    <tbody>${list.map((a, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(a.code)}</td><td>${esc(a.codeLab)}</td><td>${esc(a.name)}</td><td>${esc(deptName(a.dept))}</td><td><b>${STATUS[a.status].label}</b></td><td>${esc([a.condition, a.note].filter(Boolean).join('; '))}</td><td>${esc(a.checkedBy)}</td><td>${esc(a.verifiedBy)}</td></tr>`).join('')}</tbody></table>
    <div class="p-sign"><div><b>Người kiểm kê</b><br><i>(Ký, ghi rõ họ tên)</i></div><div><b>Người xác nhận</b><br><i>(Ký, ghi rõ họ tên)</i></div><div><b>Ban Giám đốc duyệt</b><br><i>(Ký, ghi rõ họ tên)</i></div></div></div>`;
  setTimeout(() => window.print(), 100);
}

function printNewReport() {
  const list = visibleAssets().filter(a => a.isNew);
  if (!list.length) { toast('Không có mã bổ sung mới'); return; }
  $('#print-area').innerHTML = `<div class="p-page">${printHeader('DANH SÁCH TÀI SẢN BỔ SUNG TRONG QUÁ TRÌNH KIỂM KÊ')}
    <table class="p-table"><thead><tr><th>STT</th><th>Mã mới</th><th>Nguồn</th><th>Tên tài sản</th><th>Bộ phận</th><th>SL</th><th>Người kiểm</th><th>Người xác nhận</th></tr></thead>
    <tbody>${list.map((a, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(a.code)}</td><td>${a.sourceCode ? 'Từ ' + esc(a.sourceCode) : 'Tạo mới'}</td><td>${esc(a.name)}</td><td>${esc(deptName(a.dept))}</td><td style="text-align:center">${a.actualQty ?? a.qty}</td><td>${esc(a.checkedBy)}</td><td>${esc(a.verifiedBy)}</td></tr>`).join('')}</tbody></table>
    <div class="p-sign"><div><b>Người kiểm kê</b><br><i>(Ký, ghi rõ họ tên)</i></div><div><b>Người xác nhận</b><br><i>(Ký, ghi rõ họ tên)</i></div><div><b>Kế toán tài sản</b><br><i>(Ký, ghi rõ họ tên)</i></div></div></div>`;
  setTimeout(() => window.print(), 100);
}

function printLabelsMenu() {
  const depts = visibleDepts();
  openModal(`<div class="row between"><h3 style="margin:0">🏷️ In tem QR</h3><button class="btn sm ghost" data-action="close-modal">✕</button></div>
    <p class="muted">Dán tem lên tài sản để lần kiểm kê sau chỉ cần quét.</p>
    <select id="labelDept" class="input"><option value="__all">Tất cả bộ phận</option><option value="__new">Chỉ mã bổ sung mới</option>${depts.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select>
    <button class="btn primary block" data-action="print-labels" style="margin-top:12px">🖨️ In tem</button>`);
}
function printLabels(sel) {
  if (!window.QRCode) { toast('Chưa tải được thư viện QR (cần mạng)'); return; }
  const list = visibleAssets().filter(a => sel === '__all' || (sel === '__new' ? a.isNew : a.dept === sel));
  if (!list.length) { toast('Không có tài sản'); return; }
  const area = $('#print-area');
  area.innerHTML = `<div class="p-page"><div class="labels">${list.map((a, i) => `<div class="label"><div class="qr" id="qr${i}"></div><div class="t"><b>${esc(a.code)}</b><br>${esc(a.name)}<br><i>${esc(deptName(a.dept))}</i></div></div>`).join('')}</div></div>`;
  list.forEach((a, i) => new QRCode(document.getElementById('qr' + i), { text: a.code, width: 120, height: 120, correctLevel: QRCode.CorrectLevel.M }));
  closeModal();
  setTimeout(() => window.print(), 500);
}

/* ---------------- Event handling ---------------- */
document.addEventListener('click', async e => {
  if (currentUser() && hasFirebaseCfg() && (!cloud.ready || !periods.ready) && e.target.closest('[data-action]') && !['logout','close-modal','tip','do-login','do-setup'].includes(e.target.closest('[data-action]').dataset.action)) {toast('Đang tải đợt kiểm kê. Vui lòng đợi đồng bộ.');return;}
  if(periods.busy) { toast('Đang xử lý đợt kiểm kê…');return; }
  const action=e.target.closest('[data-action]')?.dataset.action;
  if(periods.closed && !action?.startsWith('period-') && !['do-login','logout','close-modal','toggle-theme','tip'].includes(action)) return;
  const nav = e.target.closest('[data-nav]');
  if (nav && currentUser()) { if (nav.dataset.nav === 'inventory' && ui.view === 'inventory') ui.dept = null; go(nav.dataset.nav); return; }
  const el = e.target.closest('[data-action]'); if (!el) return;
  const act = el.dataset.action, code = el.dataset.code, id = el.dataset.id;
  if ((adminActions.has(act)&&!isAdmin()) || (managerActions.has(act)&&!managesInventory())) return toast('Tài khoản không có quyền thực hiện thao tác này.');
  if(act.startsWith('period-')) return periodAction(act.slice(7),id);
  switch (act) {
    case 'do-setup': if(!state.users.length) await doSetup(); break;
    case 'do-login': await doLogin(); break;
    case 'logout': doLogout(); break;
    case 'open-help': openHelp(); break;
    case 'tip': e.stopPropagation(); showTip(el.dataset.tip || ''); break;
    case 'toggle-theme': state.theme = state.theme === 'dark' ? 'light' : 'dark'; saveLocal(); render(); break;
    case 'close-modal': closeModal(); break;
    case 'open-dept': ui.dept = id; ui.filter = 'all'; ui.q = ''; go('inventory'); break;
    case 'back-depts': ui.dept = null; render(); break;
    case 'filter': ui.filter = el.dataset.f; render(); break;
    case 'goto-scan': go('scan'); break;
    case 'open-asset': openAsset(code); break;
    case 'quick-confirm': {
      e.stopPropagation();
      const a = findAsset(code); if (!a || !canCheckAsset(a)) return;
      applyResult(a, 'confirmed'); save(); feedback(true); toast('✅ Đã kiểm (chờ duyệt): ' + a.code); render(); break;
    }
    case 'quick-verify': {
      e.stopPropagation();
      const a = findAsset(code); if (!a || !canVerifyAsset(a)) return;
      approveAsset(a); save(); feedback(true); toast('✔️ Đã duyệt xác nhận: ' + a.code); render(); break;
    }
    case 'quick-receive-check': {
      e.stopPropagation();
      const a = findAsset(code); if (!a || !canReceiveCheck(a)) return;
      receiveCheckAsset(a); save(); feedback(true); toast('📥 Đã XN nhận (chờ duyệt nhận): ' + a.code); render(); break;
    }
    case 'quick-receive-approve': {
      e.stopPropagation();
      const a = findAsset(code); if (!a || !canReceiveApprove(a)) return;
      receiveApproveAsset(a); save(); feedback(true); toast('✔️ Đã duyệt nhận điều chuyển: ' + a.code); render(); break;
    }
    case 'receive-check-asset': {
      const a = findAsset(editing.code); if (!a || !canReceiveCheck(a)) return;
      receiveCheckAsset(a); save(); closeModal(); feedback(true); toast('📥 Đã xác nhận nhận: ' + a.code); render(); break;
    }
    case 'receive-approve-asset': {
      const a = findAsset(editing.code); if (!a || !canReceiveApprove(a)) return;
      receiveApproveAsset(a); save(); closeModal(); feedback(true); toast('✔️ Đã duyệt nhận điều chuyển: ' + a.code); render(); break;
    }
    case 'receive-reject-asset': {
      const a = findAsset(editing.code); if (!a || !(canReceiveCheck(a) || canReceiveApprove(a))) return;
      const r = prompt('Nhập lý do từ chối nhận điều chuyển:');
      if (!r || !r.trim()) return;
      receiveRejectAsset(a, r.trim()); save(); closeModal(); feedback(false); toast('❌ Đã từ chối nhận: ' + a.code); render(); break;
    }
    case 'pick-old-asset': openPickOldAsset(); break;
    case 'old-transfer-here': {
      const a = state.assets.find(item=>item.code===code);
      if(!a || !ui.dept || !deptById(ui.dept) || !canCheckDept(ui.dept) || a.dept===ui.dept || a.status==='transfer' || a.status==='damaged_disposed' || el.dataset.source!==a.dept || el.dataset.target!==ui.dept){toast('Thông tin đã thay đổi hoặc không có quyền điều chuyển.');return}
      const warning=a.status==='pending'?'':'\nKết quả hiện tại sẽ chuyển sang chờ duyệt lại.';
      if(!confirm(`Điều chuyển "${a.code} - ${a.name}" từ ${deptName(a.dept)} về ${deptName(ui.dept)} và xác nhận đã nhận?${warning}\nCần duyệt ở cả hai bộ phận.`)) return;
      applyResult(a, 'transfer', { toDept: ui.dept, actualQty:a.status==='missing'?a.qty:(a.actualQty??a.qty) });
      if (canReceiveCheck(a)) receiveCheckAsset(a);
      save(); closeModal(); feedback(true); toast(`🔁 Đã lập điều chuyển ${a.code} về ${deptName(ui.dept)}`); render(); break;
    }
    case 'old-clone': openAddAsset('', null, code); break;
    case 'report-tab': ui.reportTab = el.dataset.tab; render(); break;
    case 'print-transfer': printTransferReport(); break;
    case 'print-damaged': printDamagedReport(); break;
    case 'print-new': printNewReport(); break;
    case 'approve-asset': {
      const a = findAsset(editing.code); if (!a || !canVerifyAsset(a)) return;
      approveAsset(a); save(); closeModal(); feedback(true); toast('✔️ Đã duyệt: ' + a.code); render(); break;
    }
    case 'reject-asset': {
      const a = findAsset(editing.code); if (!a || !canVerifyAsset(a)) return;
      const r = prompt('Nhập lý do trả lại để kiểm lại:');
      if (!r || !r.trim()) return;
      rejectAsset(a, r.trim()); save(); closeModal(); feedback(false); toast('↩️ Đã trả lại kiểm lại: ' + a.code); render(); break;
    }
    case 'confirm-all': {
      const list = deptAssets(ui.dept).filter(a => a.status === 'pending' && canCheckAsset(a));
      if (!list.length || !confirm(`Kiểm xác nhận ${list.length} tài sản còn lại của ${deptName(ui.dept)}?`)) return;
      list.forEach(a => applyResult(a, 'confirmed')); save(); render(); toast(`✅ Đã kiểm ${list.length} tài sản (chờ duyệt)`); break;
    }
    case 'verify-all': {
      const list = deptAssets(ui.dept).filter(a => a.verifyStatus === 'pending' && canVerifyAsset(a));
      if (!list.length || !confirm(`Duyệt xác nhận tất cả ${list.length} tài sản đang chờ duyệt của ${deptName(ui.dept)}?`)) return;
      list.forEach(a => approveAsset(a)); save(); render(); toast(`✔️ Đã duyệt ${list.length} tài sản`); break;
    }
    case 'save-assignee': {
      const a = findAsset(editing.code); if (!a || !managesInventory()) return;
      a.assignedTo = $('#assetAssignee').value;
      addLog(`Phân công ${a.code} cho ${userName(a.assignedTo) || 'cả tổ bộ phận'}`, a.code);
      save(); toast('✅ Đã cập nhật phân công'); render(); break;
    }
    case 'pick-status':
      editing.status = el.dataset.s;
      document.querySelectorAll('.status-opt').forEach(b => b.classList.toggle('sel', b === el));
      $('#transferBox').classList.toggle('hidden', editing.status !== 'transfer');
      if (editing.status === 'missing') $('#actualQty').value = 0;
      break;
    case 'remove-photo': editing.photo = ''; editing.photoTouched = true; $('#photoPrev').classList.add('hidden'); el.remove(); break;
    case 'save-asset': saveAssetFromModal(); break;
    case 'reset-asset': {
      if(!isAdmin() && currentUser()?.role==='verifier' && findAsset(editing.code)?.checkedById!==currentUser().id) return toast('Hãy trả lại để người kiểm sửa kết quả.');
      const a = findAsset(editing.code); if (!a || !canCheckAsset(a)) return;
      Object.assign(a, { status: 'pending', toDept: '', actualQty: null, checkedAt: '', checkedBy: '', checkedById: '', verifyStatus: '', verifiedBy: '', verifiedById: '', verifiedAt: '', verifyNote: '', receiveStatus: '', receivedBy: '', receivedById: '', receivedAt: '', receiveApprovedBy: '', receiveApprovedById: '', receiveApprovedAt: '', receiveNote: '' });
      a.history.push({ t: now(), by: currentUser().name, text: 'Huỷ kết quả kiểm kê' });
      addLog(`Huỷ kết quả: ${a.code}`, a.code); save(); closeModal(); render(); break;
    }
    case 'edit-asset': openAddAsset('', editing.code); break;
    case 'delete-asset': {
      const item=findAsset(editing?.code);
      if(!item?.isNew || (!isAdmin() && (currentUser()?.role==='verifier'||!canCheckAsset(item))))return;
      if (!confirm('Xoá mã bổ sung này?')) return;
      state.assets = state.assets.filter(a => a.code !== editing.code); addLog(`Xoá mã bổ sung: ${editing.code}`);
      save(); closeModal(); render(); break;
    }
    case 'add-asset': openAddAsset(); break;
    case 'add-asset-q': openAddAsset(ui.q.trim()); break;
    case 'gen-code': $('#fCode').value = suggestCode(); break;
    case 'save-new': saveNewAsset(false); break;
    case 'save-edit': saveNewAsset(true); break;
    case 'manual-lookup': { const v = $('#manualCode').value.trim(); if (v) { handleCode(v); $('#manualCode').value = ''; } break; }
    case 'export-xlsx': exportExcel(); break;
    case 'print-dept': printDept([id]); break;
    case 'print-all': printDept(visibleDepts().map(d => d.id)); break;
    case 'print-labels-menu': printLabelsMenu(); break;
    case 'print-labels': printLabels($('#labelDept').value); break;
    case 'backup': backup(); break;
    case 'restore': restore(); break;
    case 'template': downloadTemplate(); break;
    case 'import-replace': importExcel(true); break;
    case 'import-append': importExcel(false); break;
    case 'save-session':
      if(isAdmin()) state.session.org = $('#setOrg').value.trim();
      state.session.name = $('#setName').value.trim() || 'Kiểm kê tài sản';
      save(); render(); toast('Đã lưu'); break;
    case 'add-user': openUserModal(); break;
    case 'edit-user': openUserModal(id); break;
    case 'save-user': await saveUser(id); break;
    case 'reset-user-pass': {
      const x = userById(id); if (!x) return;
      const p = prompt(`Nhập mật khẩu mới cho ${x.name} (@${x.username}) (≥ 4 ký tự):`);
      if (!p || p.length < 4) { if (p !== null) toast('Mật khẩu tối thiểu 4 ký tự'); return; }
      x.salt = uid(); x.passHash = await hashPass(x.salt, p);
      if (x.id === currentUser().id) saveAuth({ userId: x.id, username: x.username, passHash: x.passHash });
      addLog(`Đặt lại mật khẩu cho @${x.username}`); save(); toast('🔑 Đã đổi mật khẩu'); break;
    }
    case 'change-my-pass': {
      const u = currentUser();
      const oldP = prompt('Nhập mật khẩu hiện tại:'); if (oldP === null) return;
      if (await hashPass(u.salt, oldP) !== u.passHash) { toast('❌ Mật khẩu hiện tại không đúng'); return; }
      const newP = prompt('Nhập mật khẩu mới (≥ 4 ký tự):');
      if (!newP || newP.length < 4) { toast('Mật khẩu tối thiểu 4 ký tự'); return; }
      u.salt = uid(); u.passHash = await hashPass(u.salt, newP);
      saveAuth({ userId: u.id, username: u.username, passHash: u.passHash });
      save(); toast('✅ Đã đổi mật khẩu'); break;
    }
    case 'toggle-user': {
      const x = userById(id); if (!x || x.id === currentUser().id) return;
      x.active = x.active === false ? true : false;
      addLog(`${x.active ? 'Mở khoá' : 'Khoá'} tài khoản @${x.username}`); save(); render(); break;
    }
    case 'assign-dept': openAssignDeptModal(id); break;
    case 'user-depts': openUserDepartments(id); break;
    case 'save-user-depts': saveUserDepartments(id); break;
    case 'save-assign-dept': {
      const d = deptById(id); if (!d) return;
      d.checkers = [...document.querySelectorAll('#chkList input:checked')].map(i => i.value);
      d.verifiers = [...document.querySelectorAll('#verList input:checked')].map(i => i.value);
      addLog(`Phân công ${d.name}: ${teamSummary(d)}`);
      save(); closeModal(); render(); toast('✅ Đã lưu phân công'); break;
    }
    case 'add-dept': { const n = prompt('Tên bộ phận mới:'); if (n && n.trim()) { state.departments.push({ id: uid(), name: n.trim(), checkers: [], verifiers: [] }); save(); render(); } break; }
    case 'rename-dept': { const d = deptById(id); const n = prompt('Đổi tên bộ phận:', d.name); if (n && n.trim()) { d.name = n.trim(); save(); render(); } break; }
    case 'del-dept': {
      const cnt = deptAssets(id).length;
      if (cnt) { alert(`Bộ phận đang có ${cnt} tài sản, không thể xoá.`); return; }
      if (confirm('Xoá bộ phận này?')) { state.departments = state.departments.filter(x => x.id !== id); save(); render(); } break;
    }
    case 'reset-results':
      if (!confirm('Đặt lại toàn bộ kết quả kiểm kê về "Chưa kiểm"? (Giữ danh sách tài sản, user và phân công)')) return;
      state.assets = state.assets.filter(a => !a.isNew);
      state.assets.forEach(a => Object.assign(a, { status: 'pending', toDept: '', actualQty: null, condition: '', photo: '', hasPhoto: false, checkedAt: '', checkedBy: '', checkedById: '', verifyStatus: '', verifiedBy: '', verifiedById: '', verifiedAt: '', verifyNote: '', receiveStatus: '', receivedBy: '', receivedById: '', receivedAt: '', receiveApprovedBy: '', receiveApprovedById: '', receiveApprovedAt: '', receiveNote: '', history: [] }));
      state.log = []; save(); render(); toast('Đã làm lại'); break;
    case 'install': if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; } break;
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'searchBox') { ui.q = e.target.value; $('#deptChips')?.classList.toggle('hidden',!!norm(ui.q)); $('#deptOnly')?.classList.toggle('hidden',!!norm(ui.q)); clearTimeout(ui._st); ui._st = setTimeout(() => { const l = $('#assetList'); if (l) l.innerHTML = invListHTML(); }, 150); }
  if (e.target.id === 'oldSearch') { const l = $('#oldList'); if (l) l.innerHTML = renderOldAssetList(e.target.value); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'autoConfirm') ui.autoConfirm = e.target.checked;
  if (e.target.id === 'scanDept') ui.dept = e.target.value || null;
  if (e.target.id === 'photoInput' && e.target.files[0]) {
    try { editing.photo = await compressImage(e.target.files[0]); editing.photoTouched = true; const p = $('#photoPrev'); p.src = editing.photo; p.classList.remove('hidden'); }
    catch { toast('Không đọc được ảnh'); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.target.id === 'loginPass' || e.target.id === 'loginUser')) { e.preventDefault(); doLogin(); }
  if (e.key === 'Enter' && e.target.id === 'manualCode') { e.preventDefault(); $('[data-action="manual-lookup"]').click(); }
  if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal();
});

/* Support USB/Bluetooth barcode scanners (keyboard wedge) anywhere in app */
(() => {
  let buf = '', last = 0;
  document.addEventListener('keydown', e => {
    if (!currentUser() || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    const t = Date.now(); if (t - last > 60) buf = ''; last = t;
    if (e.key === 'Enter' && buf.length >= 3) { handleCode(buf); buf = ''; return; }
    if (e.key.length === 1) buf += e.key;
  });
})();

/* PWA */
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (ui.view === 'settings') render(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

if (window.Cloud) cloudConnect();
render();
