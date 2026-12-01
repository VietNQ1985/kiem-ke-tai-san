/* ==========================================================
   KIỂM KÊ TÀI SẢN CUỐI NĂM - PWA (Web / iOS / Android)
   Dữ liệu lưu trên thiết bị (localStorage), chạy offline.
   ========================================================== */
'use strict';

const LS_KEY = 'kiemke_tai_san_v1';
const STATUS = {
  pending:   { label: 'Chưa kiểm',      color: '#94a3b8', icon: '⏳' },
  confirmed: { label: 'Xác nhận',       color: '#16a34a', icon: '✅' },
  transfer:  { label: 'Điều chuyển',    color: '#2563eb', icon: '🔁' },
  damaged:   { label: 'Hư hỏng',        color: '#f59e0b', icon: '⚠️' },
  missing:   { label: 'Không tìm thấy', color: '#dc2626', icon: '❌' },
};
const CONDITIONS = ['Tốt', 'Bình thường', 'Cũ / xuống cấp', 'Cần sửa chữa', 'Đề nghị thanh lý'];

/* ---------------- State ---------------- */
let state = load() || seed();
const ui = { view: 'dashboard', dept: null, filter: 'all', q: '', autoConfirm: true, scanner: null, scanBusy: false };
let deferredInstall = null;

function uid() { return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4); }
function now() { return new Date().toISOString(); }
function fmtTime(iso) { if (!iso) return ''; const d = new Date(iso); return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }); }
function money(n) { return (Number(n) || 0).toLocaleString('vi-VN'); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function norm(s) { return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim(); }
function $(sel) { return document.querySelector(sel); }

function load() { try { const s = JSON.parse(localStorage.getItem(LS_KEY)); if (s && s.log) s.log.forEach(l => { if (!l.id) l.id = uid(); }); return s; } catch { return null; } }
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
  catch (e) { toast('⚠️ Bộ nhớ đầy! Hãy sao lưu và xoá bớt ảnh.'); }
  cloudSync();
}

function seed() {
  const y = new Date().getFullYear();
  const depts = [
    { id: 'd1', name: 'Phòng Hành chính' },
    { id: 'd2', name: 'Phòng Kế toán' },
    { id: 'd3', name: 'Phòng Kỹ thuật' },
    { id: 'd4', name: 'Kho' },
  ];
  const sample = [
    ['TS-0001', 'Máy tính để bàn Dell OptiPlex', 'd1', 'Thiết bị CNTT', 'Bộ', 1, 15500000, 'Tầng 2 - P.201'],
    ['TS-0002', 'Máy in Canon LBP 2900', 'd1', 'Thiết bị CNTT', 'Cái', 1, 3900000, 'Tầng 2 - P.201'],
    ['TS-0003', 'Bàn làm việc gỗ 1m4', 'd1', 'Nội thất', 'Cái', 4, 2200000, 'Tầng 2 - P.201'],
    ['TS-0004', 'Điều hoà Daikin 12000BTU', 'd1', 'Điện lạnh', 'Bộ', 1, 11000000, 'Tầng 2 - P.201'],
    ['TS-0005', 'Laptop Lenovo ThinkPad E14', 'd2', 'Thiết bị CNTT', 'Cái', 1, 18900000, 'Tầng 3 - P.302'],
    ['TS-0006', 'Két sắt Hoà Phát', 'd2', 'Nội thất', 'Cái', 1, 6500000, 'Tầng 3 - P.302'],
    ['TS-0007', 'Máy đếm tiền Xiudun', 'd2', 'Thiết bị VP', 'Cái', 1, 4200000, 'Tầng 3 - P.302'],
    ['TS-0008', 'Tủ hồ sơ sắt', 'd2', 'Nội thất', 'Cái', 3, 3100000, 'Tầng 3 - P.302'],
    ['TS-0009', 'Máy hàn Jasic', 'd3', 'Máy móc', 'Cái', 2, 7800000, 'Xưởng A'],
    ['TS-0010', 'Máy khoan Bosch', 'd3', 'Dụng cụ', 'Cái', 3, 2600000, 'Xưởng A'],
    ['TS-0011', 'Đồng hồ vạn năng Fluke', 'd3', 'Dụng cụ', 'Cái', 2, 5400000, 'Xưởng A'],
    ['TS-0012', 'Máy nén khí Puma', 'd3', 'Máy móc', 'Cái', 1, 14500000, 'Xưởng B'],
    ['TS-0013', 'Xe nâng tay 2.5 tấn', 'd4', 'Thiết bị kho', 'Cái', 2, 6900000, 'Kho chính'],
    ['TS-0014', 'Kệ sắt V lỗ 5 tầng', 'd4', 'Thiết bị kho', 'Bộ', 10, 1800000, 'Kho chính'],
    ['TS-0015', 'Cân điện tử 300kg', 'd4', 'Thiết bị kho', 'Cái', 1, 4800000, 'Kho chính'],
  ];
  return {
    version: 1,
    session: { name: `Kiểm kê tài sản cuối năm ${y}`, year: y, inspector: '', org: 'CÔNG TY ...' },
    departments: depts,
    assets: sample.map(([code, name, dept, category, unit, qty, value, location]) => newAsset({ code, name, dept, category, unit, qty, value, location })),
    log: [],
    isSample: true,
    theme: 'light',
  };
}

function newAsset(o) {
  return {
    code: String(o.code).trim(), name: o.name || '', dept: o.dept || '', category: o.category || '',
    unit: o.unit || 'Cái', qty: Number(o.qty) || 1, value: Number(o.value) || 0, location: o.location || '',
    status: 'pending', actualQty: null, toDept: '', condition: '', note: o.note || '', photo: '',
    checkedBy: '', checkedAt: '', isNew: !!o.isNew, createdAt: now(), history: [],
  };
}

const deptName = id => (state.departments.find(d => d.id === id) || {}).name || '(Chưa xác định)';
const findAsset = code => state.assets.find(a => norm(a.code) === norm(code));

function addLog(text, code) {
  state.log.unshift({ id: uid(), t: now(), by: state.session.inspector || '?', text, code: code || '' });
  if (state.log.length > 500) state.log.length = 500;
}

/* ---------------- Statistics ---------------- */
function stats(list) {
  const s = { total: list.length, pending: 0, confirmed: 0, transfer: 0, damaged: 0, missing: 0, isNew: 0, value: 0, missingValue: 0 };
  list.forEach(a => {
    s[a.status]++; if (a.isNew) s.isNew++;
    const v = (a.value || 0) * (a.qty || 1); s.value += v;
    if (a.status === 'missing') s.missingValue += v;
  });
  s.done = s.total - s.pending;
  s.pct = s.total ? Math.round(s.done / s.total * 100) : 0;
  return s;
}
const deptAssets = id => state.assets.filter(a => a.dept === id);

/* ---------------- Toast / Feedback ---------------- */
let toastTimer;
function toast(msg, ms = 2200) {
  const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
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

/* ---------------- Cloud sync (Firebase) ---------------- */
const cloud = { ready: false, assetHash: new Map(), photoSynced: new Map(), logIds: new Set(), metaHash: '', pending: false, fromCache: true, gotMeta: false, gotAssets: false };
const cloudOn = () => !!(state.cloud && state.cloud.sid && window.Cloud && window.Cloud.configured);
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
const metaOf = () => ({ name: state.session.name, org: state.session.org, year: state.session.year, departments: state.departments });

function cloudSync() {
  if (!cloudOn() || !cloud.ready) return;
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
  if (ops.length) { cloud.pending = true; updateCloudBadge(); C.commit(ops); }
}

function cloudReset() { Object.assign(cloud, { ready: false, assetHash: new Map(), photoSynced: new Map(), logIds: new Set(), metaHash: '', gotMeta: false, gotAssets: false }); }

function cloudConnect() {
  if (!cloudOn()) { updateCloudBadge(); return; }
  cloudReset(); updateCloudBadge();
  window.Cloud.listen(state.cloud.sid, {
    meta: m => {
      if (!m) return;
      Object.assign(state.session, { name: m.name || state.session.name, org: m.org ?? state.session.org, year: m.year || state.session.year });
      state.departments = m.departments || [];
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
        const a = { ...d, photo: d.hasPhoto && local && local.photo ? local.photo : '' };
        if (a.photo && !cloud.photoSynced.has(k)) cloud.photoSynced.set(k, photoSig(a.photo));
        if (d.hasPhoto && !cloud.photoSynced.has(k)) cloud.photoSynced.set(k, 'remote');
        if (!d.hasPhoto) cloud.photoSynced.delete(k);
        return a;
      });
      cloud.pending = meta.hasPendingWrites; cloud.fromCache = meta.fromCache;
      cloud.gotAssets = true; cloudMaybeReady(); remoteRender();
    },
    log: list => { state.log = list; list.forEach(l => cloud.logIds.add(l.id)); remoteRender(); },
    error: e => { toast('☁️ Lỗi đồng bộ: ' + (e.code || e.message), 4000); updateCloudBadge(); },
  }).catch(e => { toast('☁️ Không kết nối được: ' + (e.code || e.message), 4000); });
}
function cloudMaybeReady() {
  if (!cloud.ready && cloud.gotMeta && cloud.gotAssets) { cloud.ready = true; state.isSample = false; try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch {} }
  updateCloudBadge();
}
function updateCloudBadge() {
  const b = $('#cloudBadge'); if (!b) return;
  if (!state.cloud) { b.textContent = '📱'; b.title = 'Chỉ lưu trên máy này'; return; }
  if (!window.Cloud) { b.textContent = '⏳'; b.title = 'Đang tải...'; return; }
  if (!cloud.ready) b.textContent = '⏳☁️';
  else if (!navigator.onLine || cloud.fromCache) b.textContent = cloud.pending ? '📴 chờ gửi' : '📴';
  else b.textContent = cloud.pending ? '🔄☁️' : '☁️✓';
  b.title = 'Dữ liệu dùng chung';
}
let remoteTimer;
function remoteRender() {
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch {}
    updateMini(); updateCloudBadge();
    $('#sessionTitle').textContent = state.session.name;
    if (ui.view === 'scan') return;
    const ae = document.activeElement;
    if (ae && $('#view').contains(ae) && ae.matches('input,textarea,select')) { const l = $('#assetList'); if (l) l.innerHTML = invListHTML(); return; }
    render();
  }, 250);
}
window.addEventListener('cloud-loaded', () => { cloudConnect(); if (ui.view === 'settings') render(); });
window.addEventListener('cloud-error', e => toast('☁️ Ghi dữ liệu lỗi: ' + (e.detail.code || e.detail.message), 4000));
window.addEventListener('online', updateCloudBadge);
window.addEventListener('offline', updateCloudBadge);

async function cloudCreate() {
  const pin = ($('#cloudPin').value || '').trim();
  if (pin.length < 6) { toast('Mã PIN tối thiểu 6 ký tự'); return; }
  if (!confirm(`Tạo đợt kiểm kê dùng chung với dữ liệu hiện tại (${state.assets.length} tài sản)?\nHãy gửi mã PIN cho những người cùng kiểm kê.`)) return;
  try {
    toast('☁️ Đang tạo...', 10000);
    const C = window.Cloud, ops = [];
    state.assets.forEach(a => { ops.push(['set', 'assets', C.key(a.code), cloudAsset(a)]); if (a.photo) ops.push(['set', 'photos', C.key(a.code), { data: a.photo }]); });
    state.log.forEach(l => ops.push(['set', 'log', l.id, l]));
    const sid = await C.create(pin, metaOf(), ops);
    state.cloud = { sid }; state.isSample = false;
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch {}
    cloudConnect(); render(); toast('✅ Đã tạo đợt dùng chung. Gửi mã PIN cho mọi người!', 4000);
  } catch (e) { toast('❌ ' + (e.code || e.message), 5000); }
}
async function cloudJoin() {
  const pin = ($('#cloudPin').value || '').trim();
  if (!pin) { toast('Nhập mã PIN'); return; }
  try {
    toast('☁️ Đang kiểm tra...', 10000);
    const r = await window.Cloud.exists(pin);
    if (!r) { toast('❌ Không tìm thấy đợt kiểm kê với mã PIN này', 4000); return; }
    if (!confirm(`Tham gia "${r.data.name}"?\nDữ liệu trên máy này sẽ được thay bằng dữ liệu dùng chung (nên Sao lưu trước nếu cần).`)) { toast('Đã huỷ'); return; }
    state.cloud = { sid: r.id }; ui.dept = null;
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch {}
    cloudConnect(); render(); toast('✅ Đã tham gia đợt kiểm kê dùng chung', 3000);
  } catch (e) { toast('❌ ' + (e.code || e.message), 5000); }
}
function cloudLeave() {
  if (!confirm('Rời đợt dùng chung? Máy này sẽ giữ một bản sao dữ liệu hiện tại để xem offline.')) return;
  window.Cloud && window.Cloud.stop && window.Cloud.stop();
  state.cloud = null; cloudReset(); save(); render();
}

function cloudCard() {
  const C = window.Cloud;
  if (!C) return `<div class="card"><h3>☁️ Dữ liệu dùng chung</h3><div class="muted">Đang tải module đồng bộ... (cần mạng)</div></div>`;
  if (!C.configured) return `<div class="card"><h3>☁️ Dữ liệu dùng chung</h3><div class="muted">Chưa cấu hình Firebase. Quản trị viên cần điền <b>firebase-config.js</b> (xem README).</div></div>`;
  if (state.cloud) return `<div class="card" style="border-color:var(--green)"><h3>☁️ Đang dùng chung dữ liệu</h3>
    <div class="muted">Mọi người nhập cùng mã PIN sẽ thấy kết quả của nhau ngay lập tức. Mất mạng vẫn kiểm kê được, có mạng sẽ tự gửi.</div>
    <p>Trạng thái: <b>${!cloud.ready ? 'Đang tải...' : (!navigator.onLine || cloud.fromCache) ? 'Offline – sẽ đồng bộ khi có mạng' : cloud.pending ? 'Đang gửi...' : 'Đã đồng bộ ✓'}</b> · ${state.assets.length} tài sản</p>
    <button class="btn block" data-action="cloud-leave">🚪 Rời đợt dùng chung</button></div>`;
  return `<div class="card" style="border-color:var(--primary)"><h3>☁️ Dữ liệu dùng chung (nhiều người cùng kiểm kê)</h3>
    <div class="muted">Người phụ trách: nhập danh sách tài sản → đặt mã PIN → <b>Tạo đợt</b>. Những người khác nhập cùng PIN → <b>Tham gia</b>.</div>
    <label class="lbl">Mã PIN đợt kiểm kê (≥ 6 ký tự, nên gồm chữ + số)</label>
    <input id="cloudPin" class="input" type="text" autocomplete="off" autocapitalize="off" placeholder="VD: KK2026-abc123" />
    <div class="grid2" style="margin-top:10px">
      <button class="btn primary" data-action="cloud-join">🔑 Tham gia</button>
      <button class="btn" data-action="cloud-create">➕ Tạo đợt mới</button>
    </div></div>`;
}

/* ---------------- Render root ---------------- */
function render() {
  updateCloudBadge();
  document.documentElement.setAttribute('data-theme', state.theme || 'light');
  $('#sessionTitle').textContent = state.session.name;
  $('#inspectorLabel').textContent = '👤 ' + (state.session.inspector || 'Chưa nhập người kiểm kê');
  $('#miniProgress').textContent = stats(state.assets).pct + '%';
  document.querySelectorAll('.bottomnav button').forEach(b => b.classList.toggle('active', b.dataset.nav === ui.view));
  if (ui.view !== 'scan') stopScanner();
  const v = $('#view');
  const views = { dashboard: viewDashboard, inventory: viewInventory, scan: viewScan, report: viewReport, settings: viewSettings };
  v.innerHTML = views[ui.view]();
  v.classList.toggle('has-fab', ui.view === 'inventory');
  if (ui.view === 'scan') setTimeout(startScanner, 50);
}

function go(view) { ui.view = view; render(); window.scrollTo(0, 0); }

/* ---------------- Views ---------------- */
function statusBar(s) {
  if (!s.total) return '<div class="bar"></div>';
  return `<div class="bar">${['confirmed', 'transfer', 'damaged', 'missing'].map(k => `<i style="width:${s[k] / s.total * 100}%;background:${STATUS[k].color}"></i>`).join('')}</div>`;
}

function viewDashboard() {
  const s = stats(state.assets);
  const ringColor = s.pct === 100 ? 'var(--green)' : 'var(--primary)';
  return `
  ${state.isSample ? `<div class="card" style="border-color:#f59e0b"><b>👋 Đang dùng dữ liệu mẫu.</b><div class="muted">Vào <b>Cài đặt</b> để nhập danh sách tài sản từ Excel hoặc xoá dữ liệu mẫu.</div>
    <div class="row" style="margin-top:8px"><button class="btn sm primary" data-nav="settings">Đi tới Cài đặt</button></div></div>` : ''}
  <div class="grid-md-2">
    <div class="card">
      <h3>Tiến độ kiểm kê</h3>
      <div class="ring" style="background:conic-gradient(${ringColor} ${s.pct * 3.6}deg, var(--border) 0)"><span>${s.pct}%</span></div>
      <p class="muted" style="text-align:center;margin:8px 0 0">${s.done}/${s.total} tài sản đã kiểm</p>
    </div>
    <div class="card">
      <h3>Tình trạng</h3>
      <div class="grid2">
        ${Object.entries(STATUS).map(([k, v]) => `<div class="stat"><b style="color:${v.color}">${s[k]}</b><small>${v.icon} ${v.label}</small></div>`).join('')}
        <div class="stat"><b style="color:#7c3aed">${s.isNew}</b><small>🆕 Bổ sung mới</small></div>
      </div>
    </div>
  </div>
  <div class="card" style="margin-top:12px">
    <div class="row between"><h3 style="margin:0">Theo bộ phận</h3><button class="btn sm" data-nav="inventory">Kiểm kê ›</button></div>
    ${state.departments.map(d => { const ds = stats(deptAssets(d.id)); return `
      <div style="margin-top:12px;cursor:pointer" data-action="open-dept" data-id="${d.id}">
        <div class="row between"><b>${esc(d.name)}</b><span class="muted">${ds.done}/${ds.total} · ${ds.pct}%</span></div>
        ${statusBar(ds)}
      </div>`; }).join('') || '<div class="empty">Chưa có bộ phận</div>'}
    <div class="legend">${['confirmed', 'transfer', 'damaged', 'missing'].map(k => `<span><i class="dot" style="background:${STATUS[k].color}"></i>${STATUS[k].label}</span>`).join('')}</div>
  </div>
  <div class="grid-md-2">
    <div class="card">
      <h3>💰 Giá trị</h3>
      <dl class="kv"><dt>Tổng nguyên giá</dt><dd>${money(s.value)} đ</dd><dt>Không tìm thấy</dt><dd style="color:var(--red)">${money(s.missingValue)} đ</dd></dl>
    </div>
    <div class="card">
      <h3>🕒 Hoạt động gần đây</h3>
      ${state.log.slice(0, 8).map(l => `<div class="activity"><b>${esc(l.by)}</b> ${esc(l.text)}<div class="muted">${fmtTime(l.t)}</div></div>`).join('') || '<div class="muted">Chưa có hoạt động</div>'}
    </div>
  </div>`;
}

function viewInventory() {
  if (!ui.dept) {
    return `<h2>Chọn bộ phận kiểm kê</h2>
    ${state.departments.map(d => { const ds = stats(deptAssets(d.id)); const inc = state.assets.filter(a => a.status === 'transfer' && a.toDept === d.id).length; return `
      <div class="card dept-card" data-action="open-dept" data-id="${d.id}">
        <div class="row between"><span class="name">🏢 ${esc(d.name)}</span><span class="badge" style="background:${ds.pct === 100 ? 'var(--green)' : 'var(--primary)'}">${ds.pct}%</span></div>
        <div class="muted" style="margin:4px 0 8px">${ds.total} tài sản · ${ds.pending} chưa kiểm${inc ? ` · ${inc} chuyển đến` : ''}</div>
        ${statusBar(ds)}
      </div>`; }).join('') || '<div class="empty">Chưa có bộ phận. Vào Cài đặt để thêm.</div>'}
    <button class="fab" data-action="add-asset">＋ Bổ sung mã</button>`;
  }
  const d = state.departments.find(x => x.id === ui.dept);
  if (!d) { ui.dept = null; return viewInventory(); }
  const all = deptAssets(d.id);
  const ds = stats(all);
  const incoming = state.assets.filter(a => a.status === 'transfer' && a.toDept === d.id);
  const chips = [['all', 'Tất cả', ds.total], ...Object.entries(STATUS).map(([k, v]) => [k, v.icon + ' ' + v.label, ds[k]]), ['new', '🆕 Bổ sung', ds.isNew]];
  return `
  <div class="row between" style="margin-bottom:8px">
    <button class="btn sm ghost" data-action="back-depts">‹ Bộ phận</button>
    <span class="muted">${ds.done}/${ds.total} · ${ds.pct}%</span>
  </div>
  <h2 style="margin-top:0">🏢 ${esc(d.name)}</h2>
  ${statusBar(ds)}
  <div class="row" style="margin-top:12px">
    <input id="searchBox" class="input" placeholder="🔍 Tìm mã, tên, vị trí..." value="${esc(ui.q)}" autocomplete="off" />
    <button class="btn" data-action="goto-scan" title="Quét mã">📷</button>
  </div>
  <div class="chips">${chips.map(([k, l, n]) => `<button class="chip ${ui.filter === k ? 'active' : ''}" data-action="filter" data-f="${k}">${l} (${n})</button>`).join('')}</div>
  <div class="card list" id="assetList">${invListHTML()}</div>
  ${incoming.length ? `<h3 style="margin-top:16px">📥 Chuyển đến bộ phận này (${incoming.length})</h3><div class="card list">${incoming.map(assetRow).join('')}</div>` : ''}
  ${ds.pending ? `<button class="btn block" data-action="confirm-all" style="margin-top:4px">✅ Xác nhận tất cả ${ds.pending} tài sản còn lại</button>` : ''}
  <button class="btn block" data-action="print-dept" data-id="${d.id}" style="margin-top:8px">🖨️ In biên bản bộ phận</button>
  <button class="fab" data-action="add-asset">＋ Bổ sung mã</button>`;
}

function invListHTML() {
  const q = norm(ui.q);
  let list = deptAssets(ui.dept).filter(a => ui.filter === 'all' || (ui.filter === 'new' ? a.isNew : a.status === ui.filter));
  if (q) list = list.filter(a => norm(a.code + ' ' + a.name + ' ' + a.location + ' ' + a.category).includes(q));
  list.sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || a.code.localeCompare(b.code));
  const more = q && !list.length ? `<div class="empty">Không tìm thấy "${esc(ui.q)}".<br><button class="btn sm primary" style="margin-top:8px" data-action="add-asset-q">＋ Bổ sung mã "${esc(ui.q)}"</button></div>` : '';
  return list.map(assetRow).join('') || more || '<div class="empty">Không có tài sản phù hợp</div>';
}

function assetRow(a) {
  const st = STATUS[a.status];
  const sub = [a.location, a.qty + ' ' + a.unit, a.status === 'transfer' ? '→ ' + deptName(a.toDept) : '', a.dept !== ui.dept && ui.dept ? 'từ ' + deptName(a.dept) : ''].filter(Boolean).join(' · ');
  return `<div class="asset" data-action="open-asset" data-code="${esc(a.code)}">
    <div class="info">
      <div class="code">${esc(a.code)} ${a.isNew ? '<span class="badge new">MỚI</span>' : ''} ${(a.photo || a.hasPhoto) ? '📷' : ''}</div>
      <div class="name">${esc(a.name)}</div>
      <div class="meta">${esc(sub)}</div>
      <span class="badge" style="background:${st.color};margin-top:4px">${st.icon} ${st.label}</span>
    </div>
    ${a.status === 'pending' ? `<button class="quick" data-action="quick-confirm" data-code="${esc(a.code)}" title="Xác nhận nhanh">✅</button>` : ''}
  </div>`;
}

function viewScan() {
  const opts = state.departments.map(d => `<option value="${d.id}" ${ui.dept === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('');
  return `<h2>📷 Quét QR / Barcode</h2>
  <div class="card">
    <label class="lbl" style="margin-top:0">Đang kiểm kê tại bộ phận</label>
    <select id="scanDept" class="input"><option value="">— Chọn bộ phận —</option>${opts}</select>
    <label class="switch" style="margin-top:10px"><input type="checkbox" id="autoConfirm" ${ui.autoConfirm ? 'checked' : ''}/> <span>Tự động <b>xác nhận</b> khi quét (quét liên tục)</span></label>
    <div class="muted" style="margin-top:4px">Nếu tài sản thuộc bộ phận khác, app sẽ hỏi có <b>điều chuyển</b> về bộ phận đang kiểm không.</div>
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
  const rows = state.departments.map(d => ({ d, s: stats(deptAssets(d.id)) }));
  const t = stats(state.assets);
  const unassigned = state.assets.filter(a => !state.departments.some(d => d.id === a.dept));
  return `<h2>📑 Báo cáo</h2>
  <div class="card">
    <h3>Tổng hợp theo bộ phận</h3>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th>Bộ phận</th><th>Tổng</th><th>✅</th><th>🔁</th><th>⚠️</th><th>❌</th><th>⏳</th><th>🆕</th><th>%</th></tr></thead>
      <tbody>${rows.map(({ d, s }) => `<tr><td>${esc(d.name)}</td><td>${s.total}</td><td>${s.confirmed}</td><td>${s.transfer}</td><td>${s.damaged}</td><td>${s.missing}</td><td>${s.pending}</td><td>${s.isNew}</td><td><b>${s.pct}%</b></td></tr>`).join('')}
      <tr style="font-weight:700"><td>TỔNG</td><td>${t.total}</td><td>${t.confirmed}</td><td>${t.transfer}</td><td>${t.damaged}</td><td>${t.missing}</td><td>${t.pending}</td><td>${t.isNew}</td><td>${t.pct}%</td></tr></tbody>
    </table></div>
    ${unassigned.length ? `<div class="muted" style="margin-top:6px">⚠️ ${unassigned.length} tài sản chưa gán bộ phận hợp lệ.</div>` : ''}
  </div>
  <div class="card">
    <h3>Xuất dữ liệu</h3>
    <button class="btn block green" data-action="export-xlsx">📗 Xuất Excel (đầy đủ nhiều sheet)</button>
    <div class="grid2" style="margin-top:8px">
      <button class="btn" data-action="print-all">🖨️ In biên bản</button>
      <button class="btn" data-action="print-labels-menu">🏷️ In tem QR</button>
    </div>
    <button class="btn block" data-action="backup" style="margin-top:8px">💾 Sao lưu dữ liệu (.json)</button>
    <p class="muted">File Excel gồm các sheet: Tổng hợp, Chi tiết, Điều chuyển, Hư hỏng, Không tìm thấy, Bổ sung mới, Chênh lệch số lượng, Chưa kiểm.</p>
  </div>
  <div class="card">
    <h3>Cần chú ý</h3>
    ${attentionList()}
  </div>`;
}

function attentionList() {
  const items = state.assets.filter(a => ['missing', 'damaged', 'transfer'].includes(a.status) || (a.actualQty != null && a.actualQty !== a.qty));
  if (!items.length) return '<div class="muted">Không có mục cần chú ý 👍</div>';
  return `<div class="list">${items.slice(0, 50).map(a => {
    const diff = a.actualQty != null && a.actualQty !== a.qty ? ` · SL: ${a.actualQty}/${a.qty}` : '';
    return `<div class="asset" data-action="open-asset" data-code="${esc(a.code)}"><div class="info"><div class="code">${esc(a.code)}</div><div class="name">${esc(a.name)}</div><div class="meta">${esc(deptName(a.dept))}${a.status === 'transfer' ? ' → ' + esc(deptName(a.toDept)) : ''}${diff}</div></div><span class="badge" style="background:${STATUS[a.status].color}">${STATUS[a.status].icon} ${STATUS[a.status].label}</span></div>`;
  }).join('')}</div>`;
}

function viewSettings() {
  const ss = state.session;
  return `<h2>⚙️ Cài đặt</h2>
  ${cloudCard()}
  <div class="card">
    <h3>Đợt kiểm kê</h3>
    <label class="lbl">Tên đơn vị</label><input class="input" id="setOrg" value="${esc(ss.org)}" />
    <label class="lbl">Tên đợt kiểm kê</label><input class="input" id="setName" value="${esc(ss.name)}" />
    <label class="lbl">Người kiểm kê (trên thiết bị này)</label><input class="input" id="setInspector" value="${esc(ss.inspector)}" placeholder="VD: Nguyễn Văn A" />
    <button class="btn primary block" data-action="save-session" style="margin-top:12px">Lưu</button>
  </div>
  <div class="card">
    <div class="row between"><h3 style="margin:0">Bộ phận (${state.departments.length})</h3><button class="btn sm primary" data-action="add-dept">＋ Thêm</button></div>
    ${state.departments.map(d => `<div class="row between activity"><span>🏢 ${esc(d.name)} <span class="muted">(${deptAssets(d.id).length})</span></span>
      <span class="row"><button class="btn sm" data-action="rename-dept" data-id="${d.id}">✏️</button><button class="btn sm" data-action="del-dept" data-id="${d.id}">🗑️</button></span></div>`).join('')}
  </div>
  <div class="card">
    <h3>Nhập danh sách tài sản</h3>
    <p class="muted" style="margin-top:0">Hỗ trợ Excel (.xlsx, .xls) và .csv. Cột: <b>Mã tài sản, Tên tài sản, Bộ phận, Loại, ĐVT, Số lượng, Nguyên giá, Vị trí</b>. Bộ phận chưa có sẽ tự tạo.</p>
    <button class="btn block" data-action="template">📄 Tải file Excel mẫu</button>
    <div class="grid2" style="margin-top:8px">
      <button class="btn primary" data-action="import-replace">📥 Nhập (thay thế)</button>
      <button class="btn" data-action="import-append">➕ Nhập (bổ sung)</button>
    </div>
  </div>
  <div class="card">
    <h3>Gộp dữ liệu nhiều người / thiết bị</h3>
    <p class="muted" style="margin-top:0">Mỗi người kiểm kê 1 bộ phận trên điện thoại riêng → bấm <b>Sao lưu</b> gửi file .json → người tổng hợp bấm <b>Gộp</b>. Kết quả mới nhất được giữ.</p>
    <div class="grid2">
      <button class="btn" data-action="backup">💾 Sao lưu</button>
      <button class="btn blue" data-action="merge">🔀 Gộp file</button>
    </div>
    <button class="btn block" data-action="restore" style="margin-top:8px">♻️ Khôi phục từ bản sao lưu (ghi đè)</button>
  </div>
  <div class="card">
    <h3>📲 Cài đặt lên điện thoại</h3>
    ${deferredInstall ? '<button class="btn primary block" data-action="install">Cài ứng dụng</button>' : ''}
    <div class="muted"><b>iPhone (Safari):</b> bấm nút Chia sẻ ⬆️ → "Thêm vào MH chính".<br><b>Android (Chrome):</b> menu ⋮ → "Cài đặt ứng dụng" / "Thêm vào màn hình chính".<br>Sau khi cài, app chạy được cả khi <b>không có mạng</b>.</div>
  </div>
  <div class="card">
    <h3>Dữ liệu</h3>
    <div class="grid2">
      <button class="btn" data-action="reset-results">🔄 Làm lại kết quả</button>
      <button class="btn red" data-action="reset-all">🗑️ Xoá toàn bộ</button>
    </div>
    <p class="muted">Dung lượng đang dùng: ${(JSON.stringify(state).length / 1024).toFixed(0)} KB (giới hạn ~5 MB)</p>
  </div>`;
}

/* ---------------- Modal ---------------- */
function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').classList.remove('hidden'); document.body.style.overflow = 'hidden'; }
function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; document.body.style.overflow = ''; if (ui.view === 'scan') resumeScanner(); }

let editing = null; // draft for asset modal

function openAsset(code) {
  const a = findAsset(code); if (!a) return;
  editing = { code: a.code, status: a.status === 'pending' ? 'confirmed' : a.status, toDept: a.toDept, photo: a.photo };
  const deptOpts = state.departments.filter(d => d.id !== a.dept).map(d => `<option value="${d.id}" ${a.toDept === d.id || (!a.toDept && ui.dept && ui.dept !== a.dept && ui.dept === d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('');
  openModal(`
    <div class="row between"><div><div class="code" style="font-family:monospace;color:var(--primary);font-weight:700">${esc(a.code)} ${a.isNew ? '<span class="badge new">MỚI</span>' : ''}</div><h3 style="margin:2px 0 0">${esc(a.name)}</h3></div>
      <button class="btn sm ghost" data-action="close-modal">✕</button></div>
    <dl class="kv" style="margin:12px 0">
      <dt>Bộ phận</dt><dd>${esc(deptName(a.dept))}</dd>
      <dt>Loại</dt><dd>${esc(a.category) || '—'}</dd>
      <dt>Vị trí</dt><dd>${esc(a.location) || '—'}</dd>
      <dt>SL sổ sách</dt><dd>${a.qty} ${esc(a.unit)}</dd>
      <dt>Nguyên giá</dt><dd>${money(a.value)} đ</dd>
      ${a.checkedAt ? `<dt>Đã kiểm</dt><dd>${esc(a.checkedBy)} · ${fmtTime(a.checkedAt)}</dd>` : ''}
    </dl>
    <label class="lbl">Kết quả kiểm kê</label>
    <div class="status-grid" id="statusGrid">
      ${['confirmed', 'transfer', 'damaged', 'missing'].map(k => `<button class="status-opt ${editing.status === k ? 'sel' : ''}" style="color:${STATUS[k].color}" data-action="pick-status" data-s="${k}">${STATUS[k].icon} ${STATUS[k].label}</button>`).join('')}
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
    ${a.hasPhoto && !a.photo && cloudOn() ? '<div id="photoLoading" class="muted" style="margin-top:6px">Đang tải ảnh từ đám mây...</div>' : ''}
    <button class="btn primary block" data-action="save-asset" style="margin-top:14px">💾 Lưu kết quả</button>
    <div class="grid2" style="margin-top:8px">
      ${a.status !== 'pending' ? '<button class="btn" data-action="reset-asset">↩️ Huỷ kết quả</button>' : '<span></span>'}
      <button class="btn" data-action="edit-asset">✏️ Sửa thông tin</button>
    </div>
    ${a.isNew ? '<button class="btn block red" data-action="delete-asset" style="margin-top:8px">🗑️ Xoá mã bổ sung</button>' : ''}
    ${a.history.length ? `<label class="lbl">Lịch sử</label>${a.history.slice(-6).reverse().map(h => `<div class="history">${fmtTime(h.t)} · ${esc(h.by)}: ${esc(h.text)}</div>`).join('')}` : ''}
  `);
  if (a.hasPhoto && !a.photo && cloudOn()) {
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
  const prev = a.status;
  a.status = status;
  a.toDept = status === 'transfer' ? (extra.toDept || a.toDept) : '';
  if (extra.actualQty !== undefined) a.actualQty = extra.actualQty;
  else if (a.actualQty == null && status !== 'missing') a.actualQty = a.qty;
  if (status === 'missing' && extra.actualQty === undefined) a.actualQty = 0;
  ['condition', 'note', 'photo', 'location'].forEach(k => { if (extra[k] !== undefined) a[k] = extra[k]; });
  if (extra.photo !== undefined) a.hasPhoto = !!extra.photo;
  a.checkedBy = state.session.inspector || '?';
  a.checkedAt = now();
  const text = STATUS[status].label + (status === 'transfer' ? ' → ' + deptName(a.toDept) : '');
  a.history.push({ t: a.checkedAt, by: a.checkedBy, text: (prev !== 'pending' && prev !== status ? `${STATUS[prev].label} ⇒ ` : '') + text });
  addLog(`${text}: ${a.code} - ${a.name}`, a.code);
}

function saveAssetFromModal() {
  const a = findAsset(editing.code); if (!a) return;
  if (!ensureInspector()) return;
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
  toast(`${STATUS[status].icon} Đã lưu: ${a.code}`);
  render();
}

/* Add / edit asset */
function suggestCode() {
  const y = state.session.year || new Date().getFullYear();
  const n = state.assets.filter(a => a.isNew).length + 1;
  let code; let i = n;
  do { code = `BS${y}-${String(i).padStart(3, '0')}`; i++; } while (findAsset(code));
  return code;
}

function openAddAsset(prefill = '', editCode = null) {
  const a = editCode ? findAsset(editCode) : null;
  const defDept = a ? a.dept : (ui.dept || (ui.view === 'scan' && $('#scanDept') ? $('#scanDept').value : '') || '');
  const cats = [...new Set(state.assets.map(x => x.category).filter(Boolean))];
  openModal(`
    <div class="row between"><h3 style="margin:0">${a ? '✏️ Sửa thông tin tài sản' : '🆕 Bổ sung mã tài sản'}</h3><button class="btn sm ghost" data-action="close-modal">✕</button></div>
    ${a ? '' : '<p class="muted">Dùng khi phát hiện tài sản chưa có trong sổ sách. Mã sẽ được đánh dấu <b>MỚI</b> trong báo cáo.</p>'}
    <label class="lbl">Mã tài sản *</label>
    <div class="row"><input id="fCode" class="input" value="${esc(a ? a.code : (prefill || suggestCode()))}" ${a ? 'readonly' : ''} autocomplete="off"/>${a ? '' : '<button class="btn" data-action="gen-code" title="Tạo mã tự động">🎲</button>'}</div>
    <label class="lbl">Tên tài sản *</label><input id="fName" class="input" value="${esc(a?.name)}" />
    <label class="lbl">Bộ phận *</label>
    <select id="fDept" class="input"><option value="">— Chọn —</option>${state.departments.map(d => `<option value="${d.id}" ${defDept === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
    <div class="grid2">
      <div><label class="lbl">Loại</label><input id="fCat" class="input" list="catList" value="${esc(a?.category)}" /><datalist id="catList">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
      <div><label class="lbl">ĐVT</label><input id="fUnit" class="input" value="${esc(a?.unit || 'Cái')}" /></div>
      <div><label class="lbl">Số lượng</label><input id="fQty" class="input" type="number" inputmode="numeric" min="0" value="${a?.qty ?? 1}" /></div>
      <div><label class="lbl">Nguyên giá (đ)</label><input id="fValue" class="input" type="number" inputmode="numeric" min="0" value="${a?.value || ''}" /></div>
    </div>
    <label class="lbl">Vị trí</label><input id="fLoc" class="input" value="${esc(a?.location)}" />
    <label class="lbl">Ghi chú</label><textarea id="fNote" class="input" rows="2">${esc(a?.note)}</textarea>
    ${a ? '' : '<label class="switch" style="margin-top:10px"><input type="checkbox" id="fConfirm" checked/> Đánh dấu đã kiểm (xác nhận) luôn</label>'}
    <button class="btn primary block" data-action="${a ? 'save-edit' : 'save-new'}" style="margin-top:14px">💾 Lưu</button>
  `);
}

function saveNewAsset(isEdit) {
  const code = $('#fCode').value.trim(), name = $('#fName').value.trim(), dept = $('#fDept').value;
  if (!code || !name || !dept) { toast('Vui lòng nhập Mã, Tên và Bộ phận'); return; }
  const data = { name, dept, category: $('#fCat').value.trim(), unit: $('#fUnit').value.trim() || 'Cái', qty: Number($('#fQty').value) || 0, value: Number($('#fValue').value) || 0, location: $('#fLoc').value.trim(), note: $('#fNote').value.trim() };
  if (isEdit) {
    const a = findAsset(code); Object.assign(a, data);
    a.history.push({ t: now(), by: state.session.inspector || '?', text: 'Sửa thông tin' });
    addLog(`Sửa thông tin: ${code}`, code);
  } else {
    if (!ensureInspector()) return;
    if (findAsset(code)) { toast('⚠️ Mã đã tồn tại!'); return; }
    const a = newAsset({ code, ...data, isNew: true });
    a.history.push({ t: now(), by: state.session.inspector || '?', text: 'Bổ sung mã mới' });
    state.assets.push(a);
    addLog(`Bổ sung mã mới: ${code} - ${name} (${deptName(dept)})`, code);
    if ($('#fConfirm').checked) applyResult(a, 'confirmed');
  }
  state.isSample = false;
  save(); closeModal(); feedback(true); toast('✅ Đã lưu ' + code); render();
}

/* Inspector name */
function ensureInspector() {
  if (state.session.inspector) return true;
  const n = prompt('Nhập tên người kiểm kê (sẽ được ghi vào kết quả):');
  if (n && n.trim()) { state.session.inspector = n.trim(); save(); $('#inspectorLabel').textContent = '👤 ' + state.session.inspector; return true; }
  toast('Cần nhập tên người kiểm kê'); return false;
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
  const a = findAsset(code);
  const curDept = ($('#scanDept') && $('#scanDept').value) || ui.dept || '';
  if (!a) {
    feedback(false); ui.scanBusy = true; pauseScanner();
    pushScanHistory(`❓ <b>${esc(code)}</b> — không có trong danh sách`);
    if (confirm(`Mã "${code}" chưa có trong danh sách.\nBổ sung mã mới?`)) { ui.dept = curDept || ui.dept; openAddAsset(code); }
    else resumeScanner();
    return;
  }
  if (!ensureInspector()) return;
  if (ui.autoConfirm && curDept) {
    if (a.dept !== curDept && a.status !== 'transfer') {
      feedback(false); ui.scanBusy = true; pauseScanner();
      if (confirm(`"${a.code} - ${a.name}" thuộc ${deptName(a.dept)}.\nĐiều chuyển về ${deptName(curDept)}?`)) {
        applyResult(a, 'transfer', { toDept: curDept }); save();
        pushScanHistory(`🔁 <b>${esc(a.code)}</b> ${esc(a.name)} → ${esc(deptName(curDept))}`);
        toast('🔁 Đã điều chuyển ' + a.code);
      }
      resumeScanner(); updateMini(); return;
    }
    if (a.status === 'pending') {
      applyResult(a, 'confirmed'); save(); feedback(true);
      pushScanHistory(`✅ <b>${esc(a.code)}</b> ${esc(a.name)}`);
      toast('✅ Đã xác nhận ' + a.code); updateMini(); return;
    }
    feedback(true);
    pushScanHistory(`ℹ️ <b>${esc(a.code)}</b> đã kiểm trước đó (${STATUS[a.status].label})`);
    toast(`ℹ️ ${a.code} đã kiểm: ${STATUS[a.status].label}`); return;
  }
  feedback(true); ui.scanBusy = true; pauseScanner();
  pushScanHistory(`🔎 <b>${esc(a.code)}</b> ${esc(a.name)}`);
  openAsset(a.code);
}
function updateMini() { $('#miniProgress').textContent = stats(state.assets).pct + '%'; }

/* ---------------- Excel import / export ---------------- */
const COLS = { code: ['ma tai san', 'ma ts', 'ma', 'code', 'so the'], name: ['ten tai san', 'ten ts', 'ten', 'name'], dept: ['bo phan', 'phong ban', 'don vi su dung', 'phong', 'department'], category: ['loai', 'nhom', 'loai tai san', 'category'], unit: ['dvt', 'don vi tinh', 'don vi', 'unit'], qty: ['so luong', 'sl', 'qty'], value: ['nguyen gia', 'gia tri', 'gia', 'value'], location: ['vi tri', 'noi dat', 'location'], note: ['ghi chu', 'note'] };

function pickFile(accept, cb) {
  const inp = $('#fileInput'); inp.value = ''; inp.accept = accept;
  inp.onchange = () => { const f = inp.files[0]; if (f) cb(f); };
  inp.click();
}

function importExcel(replace) {
  if (!window.XLSX) { toast('Chưa tải được thư viện Excel (cần mạng)'); return; }
  pickFile('.xlsx,.xls,.csv', async f => {
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      if (!rows.length) { toast('File không có dữ liệu'); return; }
      const keys = Object.keys(rows[0]); const map = {};
      for (const [field, aliases] of Object.entries(COLS)) { const k = keys.find(k => aliases.includes(norm(k))); if (k) map[field] = k; }
      if (!map.code || !map.name) { alert('Không tìm thấy cột "Mã tài sản" và "Tên tài sản". Hãy dùng file mẫu.'); return; }
      if (replace && !confirm(`Thay thế toàn bộ ${state.assets.length} tài sản hiện có bằng ${rows.length} dòng trong file?`)) return;
      if (replace) { state.assets = []; state.departments = []; state.log = []; }
      let added = 0, skipped = 0;
      rows.forEach(r => {
        const code = String(r[map.code]).trim(); if (!code) return;
        if (findAsset(code)) { skipped++; return; }
        const dn = String(map.dept ? r[map.dept] : '').trim() || 'Chưa phân bộ phận';
        let d = state.departments.find(x => norm(x.name) === norm(dn));
        if (!d) { d = { id: uid(), name: dn }; state.departments.push(d); }
        state.assets.push(newAsset({ code, name: r[map.name], dept: d.id, category: r[map.category], unit: r[map.unit], qty: r[map.qty], value: String(r[map.value] || 0).replace(/[^\d.-]/g, ''), location: r[map.location], note: r[map.note] }));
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
    { 'Mã tài sản': 'TS-0001', 'Tên tài sản': 'Máy tính Dell', 'Bộ phận': 'Phòng Hành chính', 'Loại': 'Thiết bị CNTT', 'ĐVT': 'Bộ', 'Số lượng': 1, 'Nguyên giá': 15000000, 'Vị trí': 'P.201', 'Ghi chú': '' },
    { 'Mã tài sản': 'TS-0002', 'Tên tài sản': 'Bàn làm việc', 'Bộ phận': 'Phòng Kế toán', 'Loại': 'Nội thất', 'ĐVT': 'Cái', 'Số lượng': 2, 'Nguyên giá': 2000000, 'Vị trí': 'P.302', 'Ghi chú': '' },
  ];
  const wb = XLSX.utils.book_new(); const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [12, 30, 22, 16, 8, 10, 14, 14, 20].map(w => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, 'DanhSachTaiSan');
  XLSX.writeFile(wb, 'mau_danh_sach_tai_san.xlsx');
}

function exportExcel() {
  if (!window.XLSX) { toast('Chưa tải được thư viện Excel'); return; }
  const row = (a, i) => ({
    'STT': i + 1, 'Mã tài sản': a.code, 'Tên tài sản': a.name, 'Bộ phận': deptName(a.dept), 'Loại': a.category, 'ĐVT': a.unit,
    'SL sổ sách': a.qty, 'SL thực tế': a.actualQty ?? '', 'Chênh lệch': a.actualQty != null ? a.actualQty - a.qty : '',
    'Nguyên giá': a.value, 'Thành tiền': a.value * a.qty, 'Vị trí': a.location, 'Kết quả': STATUS[a.status].label,
    'Chuyển đến': a.status === 'transfer' ? deptName(a.toDept) : '', 'Hiện trạng': a.condition, 'Ghi chú': a.note,
    'Bổ sung mới': a.isNew ? 'Có' : '', 'Người kiểm': a.checkedBy, 'Thời gian kiểm': fmtTime(a.checkedAt),
  });
  const wb = XLSX.utils.book_new();
  const add = (name, list) => {
    const ws = XLSX.utils.json_to_sheet(list.length ? list : [{ 'Thông báo': 'Không có dữ liệu' }]);
    if (list.length) ws['!cols'] = Object.keys(list[0]).map(k => ({ wch: Math.max(8, Math.min(32, k.length + 4, ...list.map(r => String(r[k] ?? '').length + 2))) }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  const summary = state.departments.map(d => { const s = stats(deptAssets(d.id)); return { 'Bộ phận': d.name, 'Tổng': s.total, 'Xác nhận': s.confirmed, 'Điều chuyển': s.transfer, 'Hư hỏng': s.damaged, 'Không tìm thấy': s.missing, 'Chưa kiểm': s.pending, 'Bổ sung mới': s.isNew, 'Tiến độ %': s.pct, 'Tổng nguyên giá': s.value, 'Giá trị thiếu': s.missingValue }; });
  const t = stats(state.assets);
  summary.push({ 'Bộ phận': 'TỔNG CỘNG', 'Tổng': t.total, 'Xác nhận': t.confirmed, 'Điều chuyển': t.transfer, 'Hư hỏng': t.damaged, 'Không tìm thấy': t.missing, 'Chưa kiểm': t.pending, 'Bổ sung mới': t.isNew, 'Tiến độ %': t.pct, 'Tổng nguyên giá': t.value, 'Giá trị thiếu': t.missingValue });
  const sorted = [...state.assets].sort((a, b) => deptName(a.dept).localeCompare(deptName(b.dept)) || a.code.localeCompare(b.code));
  add('Tổng hợp', summary);
  add('Chi tiết', sorted.map(row));
  add('Điều chuyển', sorted.filter(a => a.status === 'transfer').map(row));
  add('Hư hỏng', sorted.filter(a => a.status === 'damaged').map(row));
  add('Không tìm thấy', sorted.filter(a => a.status === 'missing').map(row));
  add('Bổ sung mới', sorted.filter(a => a.isNew).map(row));
  add('Chênh lệch SL', sorted.filter(a => a.actualQty != null && a.actualQty !== a.qty).map(row));
  add('Chưa kiểm', sorted.filter(a => a.status === 'pending').map(row));
  add('Nhật ký', state.log.map(l => ({ 'Thời gian': fmtTime(l.t), 'Người thực hiện': l.by, 'Nội dung': l.text })));
  XLSX.writeFile(wb, `ket_qua_kiem_ke_${new Date().toISOString().slice(0, 10)}.xlsx`);
  toast('📗 Đã xuất file Excel');
}

/* ---------------- Backup / Restore / Merge ---------------- */
function downloadBlob(content, filename, type) {
  const blob = new Blob([content], { type }); const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
async function backup() {
  const name = `kiemke_${norm(state.session.inspector || 'backup').replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  const json = JSON.stringify(state);
  // Mobile: try native share sheet (Zalo, Mail, Drive...)
  try {
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
      await navigator.share({ files: [file], title: 'Sao lưu kiểm kê' }); return;
    }
  } catch (e) { if (e.name === 'AbortError') return; }
  downloadBlob(json, name, 'application/json');
  toast('💾 Đã tải file sao lưu');
}
function readJSONFile(cb) {
  pickFile('.json,application/json', async f => {
    try { const d = JSON.parse(await f.text()); if (!d.assets || !d.departments) throw new Error('File không đúng định dạng'); cb(d); }
    catch (e) { alert('Lỗi: ' + e.message); }
  });
}
function restore() {
  readJSONFile(d => {
    if (!confirm(`Ghi đè dữ liệu hiện tại bằng bản sao lưu (${d.assets.length} tài sản)?`)) return;
    const inspector = state.session.inspector;
    state = d; state.session.inspector = state.session.inspector || inspector;
    save(); ui.dept = null; render(); toast('♻️ Đã khôi phục');
  });
}
function merge() {
  readJSONFile(d => {
    let newDept = 0, newAsset = 0, updated = 0;
    const deptMap = {};
    d.departments.forEach(x => {
      let m = state.departments.find(y => y.id === x.id) || state.departments.find(y => norm(y.name) === norm(x.name));
      if (!m) { m = { id: x.id, name: x.name }; state.departments.push(m); newDept++; }
      deptMap[x.id] = m.id;
    });
    d.assets.forEach(x => {
      x.dept = deptMap[x.dept] || x.dept; if (x.toDept) x.toDept = deptMap[x.toDept] || x.toDept;
      const a = findAsset(x.code);
      if (!a) { state.assets.push(x); newAsset++; return; }
      if (x.checkedAt && (!a.checkedAt || x.checkedAt > a.checkedAt)) {
        const hist = [...a.history, ...x.history.filter(h => !a.history.some(k => k.t === h.t && k.text === h.text))].sort((p, q) => p.t.localeCompare(q.t));
        Object.assign(a, x, { history: hist }); updated++;
      }
    });
    const seen = new Set(state.log.map(l => l.t + l.text));
    state.log = [...state.log, ...(d.log || []).filter(l => !seen.has(l.t + l.text))].sort((p, q) => q.t.localeCompare(p.t)).slice(0, 500);
    addLog(`Gộp dữ liệu: +${newAsset} mã, cập nhật ${updated}`);
    state.isSample = false; save(); render();
    alert(`🔀 Gộp xong!\n• Bộ phận mới: ${newDept}\n• Mã mới: ${newAsset}\n• Kết quả cập nhật: ${updated}`);
  });
}

/* ---------------- Print ---------------- */
function printDept(ids) {
  const today = new Date();
  const html = ids.map(id => {
    const list = deptAssets(id).sort((a, b) => a.code.localeCompare(b.code));
    const s = stats(list);
    return `<div class="p-page">
      <div style="display:flex;justify-content:space-between"><div><b>${esc(state.session.org)}</b><br>Bộ phận: ${esc(deptName(id))}</div><div class="p-center"><b>CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><u>Độc lập - Tự do - Hạnh phúc</u></div></div>
      <h2 class="p-center" style="margin:18px 0 4px">BIÊN BẢN KIỂM KÊ TÀI SẢN</h2>
      <div class="p-center"><i>${esc(state.session.name)} — Ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}</i></div>
      <table class="p-table"><thead><tr><th>STT</th><th>Mã TS</th><th>Tên tài sản</th><th>ĐVT</th><th>SL sổ</th><th>SL thực</th><th>Kết quả</th><th>Hiện trạng / Ghi chú</th></tr></thead>
      <tbody>${list.map((a, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(a.code)}${a.isNew ? ' (mới)' : ''}</td><td>${esc(a.name)}</td><td>${esc(a.unit)}</td><td style="text-align:center">${a.qty}</td><td style="text-align:center">${a.actualQty ?? ''}</td><td>${STATUS[a.status].label}${a.status === 'transfer' ? ' → ' + esc(deptName(a.toDept)) : ''}</td><td>${esc([a.condition, a.note].filter(Boolean).join('; '))}</td></tr>`).join('')}</tbody></table>
      <p>Tổng: <b>${s.total}</b> — Xác nhận: ${s.confirmed}; Điều chuyển: ${s.transfer}; Hư hỏng: ${s.damaged}; Không tìm thấy: ${s.missing}; Chưa kiểm: ${s.pending}; Bổ sung mới: ${s.isNew}.</p>
      <div class="p-sign"><div><b>Trưởng bộ phận</b><br><i>(Ký, ghi rõ họ tên)</i></div><div><b>Người kiểm kê</b><br><i>(Ký, ghi rõ họ tên)</i><br><br><br><br>${esc(state.session.inspector)}</div><div><b>Kế toán tài sản</b><br><i>(Ký, ghi rõ họ tên)</i></div></div>
    </div>`;
  }).join('');
  $('#print-area').innerHTML = html;
  setTimeout(() => window.print(), 100);
}

function printLabelsMenu() {
  openModal(`<div class="row between"><h3 style="margin:0">🏷️ In tem QR</h3><button class="btn sm ghost" data-action="close-modal">✕</button></div>
    <p class="muted">Dán tem lên tài sản để lần kiểm kê sau chỉ cần quét.</p>
    <select id="labelDept" class="input"><option value="__all">Tất cả bộ phận</option><option value="__new">Chỉ mã bổ sung mới</option>${state.departments.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select>
    <button class="btn primary block" data-action="print-labels" style="margin-top:12px">🖨️ In tem</button>`);
}
function printLabels(sel) {
  if (!window.QRCode) { toast('Chưa tải được thư viện QR (cần mạng)'); return; }
  const list = state.assets.filter(a => sel === '__all' || (sel === '__new' ? a.isNew : a.dept === sel));
  if (!list.length) { toast('Không có tài sản'); return; }
  const area = $('#print-area');
  area.innerHTML = `<div class="p-page"><div class="labels">${list.map((a, i) => `<div class="label"><div class="qr" id="qr${i}"></div><div class="t"><b>${esc(a.code)}</b><br>${esc(a.name)}<br><i>${esc(deptName(a.dept))}</i></div></div>`).join('')}</div></div>`;
  list.forEach((a, i) => new QRCode(document.getElementById('qr' + i), { text: a.code, width: 120, height: 120, correctLevel: QRCode.CorrectLevel.M }));
  closeModal();
  setTimeout(() => window.print(), 500);
}

/* ---------------- Event handling ---------------- */
document.addEventListener('click', async e => {
  const nav = e.target.closest('[data-nav]');
  if (nav) { if (nav.dataset.nav === 'inventory' && ui.view === 'inventory') ui.dept = null; go(nav.dataset.nav); return; }
  const el = e.target.closest('[data-action]'); if (!el) return;
  const act = el.dataset.action, code = el.dataset.code, id = el.dataset.id;
  switch (act) {
    case 'toggle-theme': state.theme = state.theme === 'dark' ? 'light' : 'dark'; save(); render(); break;
    case 'close-modal': closeModal(); break;
    case 'open-dept': ui.dept = id; ui.filter = 'all'; ui.q = ''; go('inventory'); break;
    case 'back-depts': ui.dept = null; render(); break;
    case 'filter': ui.filter = el.dataset.f; ui._focusSearch = false; render(); break;
    case 'goto-scan': go('scan'); break;
    case 'open-asset': openAsset(code); break;
    case 'quick-confirm': {
      e.stopPropagation(); if (!ensureInspector()) return;
      const a = findAsset(code); applyResult(a, 'confirmed'); save(); feedback(true); toast('✅ ' + a.code); ui._focusSearch = false; render(); break;
    }
    case 'confirm-all': {
      if (!ensureInspector()) return;
      const list = deptAssets(ui.dept).filter(a => a.status === 'pending');
      if (!confirm(`Xác nhận ${list.length} tài sản còn lại của ${deptName(ui.dept)}?`)) return;
      list.forEach(a => applyResult(a, 'confirmed')); save(); render(); toast(`✅ Đã xác nhận ${list.length} tài sản`); break;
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
      const a = findAsset(editing.code);
      Object.assign(a, { status: 'pending', toDept: '', actualQty: null, checkedAt: '', checkedBy: '' });
      a.history.push({ t: now(), by: state.session.inspector || '?', text: 'Huỷ kết quả kiểm kê' });
      addLog(`Huỷ kết quả: ${a.code}`, a.code); save(); closeModal(); render(); break;
    }
    case 'edit-asset': openAddAsset('', editing.code); break;
    case 'delete-asset': {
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
    case 'print-all': printDept(state.departments.map(d => d.id)); break;
    case 'print-labels-menu': printLabelsMenu(); break;
    case 'print-labels': printLabels($('#labelDept').value); break;
    case 'backup': backup(); break;
    case 'restore': restore(); break;
    case 'merge': merge(); break;
    case 'template': downloadTemplate(); break;
    case 'import-replace': importExcel(true); break;
    case 'import-append': importExcel(false); break;
    case 'save-session':
      state.session.org = $('#setOrg').value.trim(); state.session.name = $('#setName').value.trim() || 'Kiểm kê tài sản';
      state.session.inspector = $('#setInspector').value.trim(); save(); render(); toast('Đã lưu'); break;
    case 'add-dept': { const n = prompt('Tên bộ phận mới:'); if (n && n.trim()) { state.departments.push({ id: uid(), name: n.trim() }); save(); render(); } break; }
    case 'rename-dept': { const d = state.departments.find(x => x.id === id); const n = prompt('Đổi tên bộ phận:', d.name); if (n && n.trim()) { d.name = n.trim(); save(); render(); } break; }
    case 'del-dept': {
      const cnt = deptAssets(id).length;
      if (cnt) { alert(`Bộ phận đang có ${cnt} tài sản, không thể xoá.`); return; }
      if (confirm('Xoá bộ phận này?')) { state.departments = state.departments.filter(x => x.id !== id); save(); render(); } break;
    }
    case 'reset-results':
      if (!confirm('Đặt lại toàn bộ kết quả kiểm kê về "Chưa kiểm"? (Giữ danh sách tài sản)')) return;
      state.assets = state.assets.filter(a => !a.isNew);
      state.assets.forEach(a => Object.assign(a, { status: 'pending', toDept: '', actualQty: null, condition: '', photo: '', hasPhoto: false, checkedAt: '', checkedBy: '', history: [] }));
      state.log = []; save(); render(); toast('Đã làm lại'); break;
    case 'reset-all':
      if (!confirm('XOÁ TOÀN BỘ dữ liệu trên thiết bị này? (Nếu đang dùng chung sẽ rời đợt trước để không ảnh hưởng máy khác)')) return;
      window.Cloud && window.Cloud.stop && window.Cloud.stop();
      cloudReset();
      state = { ...seed(), departments: [], assets: [], isSample: false, cloud: null }; ui.dept = null; save(); render(); break;
    case 'cloud-create': cloudCreate(); break;
    case 'cloud-join': cloudJoin(); break;
    case 'cloud-leave': cloudLeave(); break;
    case 'install': if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; } break;
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'searchBox') { ui.q = e.target.value; clearTimeout(ui._st); ui._st = setTimeout(() => { const l = $('#assetList'); if (l) l.innerHTML = invListHTML(); }, 150); }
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
  if (e.key === 'Enter' && e.target.id === 'manualCode') { e.preventDefault(); $('[data-action="manual-lookup"]').click(); }
  if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal();
});

/* Support USB/Bluetooth barcode scanners (keyboard wedge) anywhere in app */
(() => {
  let buf = '', last = 0;
  document.addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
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
