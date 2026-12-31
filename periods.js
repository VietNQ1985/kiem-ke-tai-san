'use strict';
const periods = {history:[],closed:false,busy:false,detail:null,diff:null,ready:false};
function receiveDirectory(id,history,closed) {
  if(periods.ready && state.periodId===id && periods.closed===closed && periods.history.length===history.length) return;
  if (state.periodId && state.periodId!==id || (!state.periodId && history.length && !closed)) {
    state.assets=[]; state.log=[]; state.departments=[]; ui.dept=null;
    cloud.photoSynced.clear(); cloud.logIds.clear();
  }
  state.periodId=id;
  if (closed && !periods.closed) {
    closeModal(); stopScanner(); ui.view='periods'; ui.dept=null;
    periods.diff=null; periods.detail=null;
  }
  Object.assign(periods,{history,closed,ready:true});
  if(cloud.ready && currentUser()) render();
}
function periodButton(action,label,style='',id='') {
  return `<button class="btn ${style}" data-action="period-${action}" data-id="${esc(id)}">${label}</button>`;
}
function periodLink() {
  return `<div class="card row between"><div><b>Đợt kiểm kê</b><div class="muted">${periods.history.length} đợt đã chốt</div></div>${periodButton('list','Quản lý đợt','primary sm')}</div>`;
}
function periodList(){
  if(!isAdmin()) return '<div class="card"><h2>Đợt kiểm kê đã chốt</h2><p>Vui lòng chờ quản trị viên tạo đợt mới.</p><button class="btn" data-action="logout">Đăng xuất</button></div>';
  const h=periods.history, s=stats(state.assets);
  const options=[...(!periods.closed && s.total?[{id:'live',name:state.session.name+' (đang kiểm)'}]:[]),...h];
  const select=(id,index)=>`<select id="${id}" class="input">${options.map((p,i)=>`<option value="${esc(p.id)}" ${i===index?'selected':''}>${esc(p.name)}</option>`).join('')}</select>`;
  return `<div class="row between"><h2>Quản lý đợt kiểm kê ${guideButton('period-list')}</h2>${periods.closed?'<button class="btn sm" data-action="logout">Đăng xuất</button>':'<button class="btn sm" data-nav="settings">Cài đặt</button>'}</div>
  <section class="card periodHero">${periods.closed?`<b>Đã chốt · ${esc(h[0]?.name)}</b><p class="muted">Kết quả được lưu riêng. Đợt mới dùng chung tài khoản và bắt đầu với danh mục trống.</p>
    ${periodButton('new','＋ Tạo đợt mới','primary')}`:`
    <div class="muted">ĐANG KIỂM KÊ</div><h3>${esc(state.session.name)}</h3>
    <p>${s.total} tài sản · ${s.done} đã kiểm · ${s.vApproved} đã duyệt</p>
    <div class="row periodWrap"><button class="btn primary" data-nav="inventory">Tiếp tục kiểm kê</button>
    <button class="btn" data-nav="settings">Nhập Excel / Đổi tên</button>
    ${s.total?periodButton('close','Chốt đợt','red'):'<span class="muted">Nhập danh mục trước khi chốt đợt.</span>'+guideButton('period-close')}</div>`}</section>
  <section class="card"><h3>So sánh hai đợt ${guideButton('period-compare')}</h3>${options.length<2?'<p class="muted">Cần hai đợt có tài sản để so sánh. Có thể chọn cả đợt đang kiểm kê.</p>':`
    <div class="grid2"><label>Đợt trước${select('periodA',1)}</label><label>Đợt sau${select('periodB',0)}</label></div>
    ${periodButton('compare','So sánh theo mã tài sản','block primary periodGap')}`}</section>
  <section class="card"><h3>Đã chốt (${h.length}) ${guideButton('period-view')}</h3>${h.map(p=>`<div class="periodRow"><div><b>${esc(p.name)}</b><div class="muted">${fmtTime(p.closedAt)} · ${esc(p.by)} · ${p.count} tài sản · ${p.photos} ảnh</div></div><div class="row">${periodButton('view','Xem','sm primary',p.id)}${periodButton('excel','Xuất Excel','sm',p.id)}</div></div>`).join('')||'<p class="muted">Chưa có đợt nào được chốt.</p>'}</section>`;
}
const periodDept=(p,id)=>p.departments.find(d=>d.id===id)?.name||'—';
const periodStatus=a=>STATUS[a.status]?.label||'Chưa kiểm';
const periodVerify=a=>a.verifyStatus==='approved'?'Đã duyệt':a.verifyStatus==='rejected'?'Trả lại':a.status==='pending'?'Chưa kiểm':'Chờ duyệt';
const periodDest=(p,a)=>a.status==='transfer'?periodDept(p,a.toDept):'';
const periodPlace=(p,a)=>isTransferComplete(a)?periodDest(p,a):periodDept(p,a.dept);
function periodCompare(left,right){
  const index=p=>{
    const map=new Map();
    for(const a of p.assets){
      const key=String(a.code).trim().toUpperCase();
      if(map.has(key)) throw Error('Trùng mã tài sản: '+a.code);
      map.set(key,a);
    }
    return map;
  };
  const x=index(left), y=index(right);
  return [...new Set([...x.keys(),...y.keys()])].map(k=>{
    const a=x.get(k), b=y.get(k), tags=[];
    if(!a) tags.push('Tăng');
    else if(!b) tags.push('Giảm');
    else {
      if(periodPlace(left,a)!==periodPlace(right,b) || (b.status==='transfer' && periodDest(left,a)!==periodDest(right,b))) tags.push('Điều chuyển');
      if(a.qty!==b.qty || (a.actualQty??null)!==(b.actualQty??null)) tags.push('Số lượng');
      if(a.status!==b.status || (a.condition||'')!==(b.condition||'') || (a.verifyStatus||'')!==(b.verifyStatus||'') || (a.receiveStatus||'')!==(b.receiveStatus||'')) tags.push('Tình trạng');
      if(a.name!==b.name) tags.push('Đổi tên');
    }
    if(!tags.length) tags.push('Không đổi');
    const side=(p,v)=>v?[periodDept(p,v.dept),periodDest(p,v),v.qty,v.actualQty??'—',periodStatus(v),v.condition||'',periodVerify(v),v.receiveStatus==='approved'?'Đã duyệt':v.receiveStatus==='checked'?'Chờ duyệt':v.receiveStatus==='rejected'?'Trả lại':v.receiveStatus==='pending'?'Chờ nhận':'',v.name]:[];
    return {code:(b||a).code,name:(b||a).name,tags,a:side(left,a),b:side(right,b)};
  }).sort((a,b)=>Number(a.tags.includes('Không đổi'))-Number(b.tags.includes('Không đổi'))||a.code.localeCompare(b.code));
}
const periodFields=['Bộ phận','Chuyển đến','SL sổ','SL thực tế','Kết quả','Hiện trạng','Duyệt','Duyệt nhận','Tên'];
function periodReview(){
  const d=periods.diff, p=periods.detail;
  const tags=['Tăng','Giảm','Điều chuyển','Số lượng','Tình trạng','Đổi tên','Không đổi'];
  const s=p&&stats(p.assets);
  return `<div class="row between">${periodButton('list','‹ Quản lý đợt','sm')}${d?periodButton('diffexcel','Xuất so sánh','sm primary'):periodButton('excel','Xuất Excel','sm primary',p.id)}</div>
    <h2>${d?esc(d.from)+' → '+esc(d.to):esc(p.session.name)}</h2>
    <section class="card">${d?`<p class="muted">${guideButton('period-filter')} Tăng / giảm là mã xuất hiện / vắng mặt ở đợt sau. Một mã có thể thuộc nhiều nhóm. Dấu — là chưa có số liệu. So sánh không bao gồm giá trị tiền.</p>
    <div class="row periodWrap">${['Tất cả',...tags].map(t=>periodButton('filter',t+' · '+d.rows.filter(r=>t==='Tất cả'||r.tags.includes(t)).length,'sm '+((periods.filter||'Tất cả')===t?'primary':''),t)).join('')}</div>`:
    `<b>Chỉ xem · ${s.total} tài sản · ${s.done} đã kiểm · ${s.vApproved} đã duyệt</b><p class="muted">Chốt bởi ${esc(p.by)} · ${fmtTime(p.closedAt)}</p>
    <details><summary>Phân công (${p.departments.length})</summary>${p.departments.map(dep=>{
      const names=ids=>(ids||[]).map(id=>esc(p.users.find(u=>u.id===id)?.name||'—')).join(', ')||'—';
      return `<p><b>${esc(dep.name)}</b> · Kiểm: ${names(dep.checkers)} · Xác nhận: ${names(dep.verifiers)}</p>`;
    }).join('')}</details>`}
    <input class="input periodGap" id="periodSearch" placeholder="Tìm mã hoặc tên tài sản" value="${esc(periods.search||'')}">
    <div id="periodRows">${periodRows()}</div></section>`;
}
function periodRows(){
  const q=norm(periods.search||''), d=periods.diff,p=periods.detail;
  const rows=(d?d.rows:p.assets).filter(r=>(!d||!periods.filter||periods.filter==='Tất cả'||r.tags.includes(periods.filter))&&norm(r.code+' '+r.name+' '+(r.serial||'')).includes(q));
  const side=v=>v.length?esc([v[0]+(v[1]?' → '+v[1]:''),'SL sổ '+v[2]+' / thực tế '+v[3],...v.slice(4,8)].filter(Boolean).join(' · ')):'Không có mã';
  const page=Math.min(periods.page||0,Math.max(0,Math.ceil(rows.length/30)-1));
  return `<div class="periodRow"><b>${rows.length} mã</b><div class="row">${page?periodButton('page','‹ Trước','sm',String(page-1)):''}${(page+1)*30<rows.length?periodButton('page','Tiếp ›','sm',String(page+1)):''}</div></div>`+
    rows.slice(page*30,page*30+30).map(r=>`<div class="periodRow"><div><b>${esc(r.code)} · ${esc(r.name)}</b>${d?`
      <div class="periodTags">${r.tags.join(' · ')}</div>
      <div>Trước · ${side(r.a)}${r.tags.includes('Đổi tên')?' · '+esc(r.a[8]):''}</div><div>Sau · ${side(r.b)}</div>`:
      `<div class="muted">${esc(periodDept(p,r.dept))} · ${periodStatus(r)} · ${periodVerify(r)}</div>`}</div>${d?'':periodButton('asset','Chi tiết','sm',r.code)}</div>`).join('');
}

async function readPeriod(id) {
  if(id==='live' && !periods.closed) return structuredClone(state);
  const entry=periods.history.find(p=>p.id===id);
  if(!entry) throw Error('Không tìm thấy đợt.');
  toast('Đang đọc bản lưu…',1500);
  const data=await window.Cloud.archive(id,entry.parts);
  if(data.assets.length!==entry.count) throw Error('Bản lưu chưa đầy đủ.');
  return {...data,...entry};
}
function periodDiffExcel(d) {
  if(!window.XLSX) throw Error('Cần kết nối để tải thư viện Excel.');
  const wb=XLSX.utils.book_new();
  const rows=d.rows.map(r=>[r.code,r.name,r.tags.join(', '),...periodFields.map((_,i)=>r.a[i]??''),...periodFields.map((_,i)=>r.b[i]??'')]);
  const sheet=XLSX.utils.aoa_to_sheet([['Đợt trước',d.from],['Đợt sau',d.to],['Mã tài sản','Tên tài sản','Thay đổi',...['Trước','Sau'].flatMap(x=>periodFields.map(y=>x+' · '+y))],...rows]);
  sheet['!cols']=Array.from({length:21},(_,i)=>({wch:i===1?42:24}));
  XLSX.utils.book_append_sheet(wb,sheet,'So sánh');
  XLSX.writeFile(wb,'so_sanh_kiem_ke.xlsx');
}
async function periodAsset(code) {
  const p=periods.detail,a=p.assets.find(x=>x.code===code);
  if(!a) return;
  const fields=[['Bộ phận',periodDept(p,a.dept)],['Chuyển đến',periodDest(p,a)],['SL sổ sách',a.qty],['SL thực tế',a.actualQty],['Kết quả',periodStatus(a)],['Hiện trạng',a.condition],['Người kiểm',a.checkedBy],['Ngày kiểm',fmtTime(a.checkedAt)],['Duyệt',periodVerify(a)],['Người duyệt',a.verifiedBy],['Ngày duyệt',fmtTime(a.verifiedAt)],['Vị trí',a.location],['Mã HC',a.codeHC],['Mã Lab',a.codeLab],['Số S/N',a.serial],['Ngày mua',a.buyDate],['Phân riêng',p.users.find(u=>u.id===a.assignedTo)?.name],['Người nhận',a.receivedBy],['Thời gian nhận',fmtTime(a.receivedAt)],['Duyệt nhận',a.receiveApprovedBy],['Ngày duyệt nhận',fmtTime(a.receiveApprovedAt)],['Ghi chú',a.note],['Lý do trả lại',a.verifyNote||a.receiveNote]];
  if(Array.isArray(a.money)&&p.departments.some(d=>(d.id===a.dept||d.id===a.toDept)&&d.verifiers?.includes(currentUser().id))){
    fields.push(['Nguyên giá',a.money[0]?.toLocaleString('vi-VN')],['Giá trị còn lại',a.money[1]?.toLocaleString('vi-VN')]);
  }
  openModal(`<button class="btn sm" data-action="close-modal">Đóng</button><h3>${esc(a.code)} · ${esc(a.name)}</h3>
    ${fields.filter(([,v])=>v!==''&&v!=null).map(([k,v])=>`<div class="periodRow"><span class="muted">${k}</span><b>${esc(v)}</b></div>`).join('')}
    ${a.hasPhoto?'<div id="periodPhoto">Đang tải ảnh…</div>':''}
    ${(a.history||[]).map(h=>`<p>${fmtTime(h.t)} · ${esc(h.by)} · ${esc(h.text)}</p>`).join('')}`);
  if(a.hasPhoto){
    const box=$('#periodPhoto');
    try{
      const src=await window.Cloud.archivedPhoto(p.id,code);
      if(!/^data:image\/(jpeg|png|webp);base64,/i.test(src)) throw Error();
      const img=new Image(); img.alt=a.code; img.style.width='100%'; img.src=src; box.replaceChildren(img);
    }catch{box.textContent='Không tải được ảnh. Hãy kiểm tra kết nối.'}
  }
}
function resetReview(){
  Object.assign(periods,{detail:null,diff:null,filter:'',page:0,search:''});
}
async function periodAction(act,id){
  if(!isAdmin()||periods.busy) return;
  if(!periods.ready||!cloud.ready) return toast('Đang kết nối Firebase. Vui lòng thử lại.');
  const user=currentUser();
  try{
    if(act==='list'){resetReview();go('periods');return}
    if(act==='page'||act==='filter'){
      if(act==='filter'){periods.filter=id;periods.page=0;render()}
      else{periods.page=Number(id);$('#periodRows').innerHTML=periodRows()}
      return;
    }
    if(act==='diffexcel') return periodDiffExcel(periods.diff);
    if(act==='asset') return await periodAsset(id);
    if(act==='new'&&periods.closed){
      openModal(`<h2>Tạo đợt kiểm kê</h2><label class="lbl">Tên đợt</label><input id="roundName" class="input" maxlength="120" placeholder="Ví dụ: Kiểm kê cuối năm 2027">
        <label class="lbl">Năm</label><input id="roundYear" type="number" class="input" value="${new Date().getFullYear()}">
        <label class="row periodGap"><input type="checkbox" id="roundCopy"> Kế thừa bộ phận và phân công của đợt vừa chốt</label>
        <p class="muted">Giữ tài khoản. Sau khi tạo, vào Cài đặt để nhập Excel. Đợt mới áp dụng cho tất cả thiết bị.</p>
        <div class="row"><button class="btn" data-action="close-modal">Hủy</button>${periodButton('create','Tạo đợt mới','primary')}</div>`);
      return;
    }
    periods.busy=true;
    if(act==='close'&&!periods.closed){
      const s=stats(state.assets);
      if(periods.history.some(p=>norm(p.name)===norm(state.session.name))) throw Error('Tên đợt bị trùng. Hãy đổi tên trong Cài đặt.');
      if(cloud.fromCache && navigator.onLine){toast('Đang đối chiếu dữ liệu với Firebase…');await confirmServerAssets()}
      if(!s.total||!navigator.onLine||cloud.fromCache||cloud.status==='error') throw Error('Cần danh mục tài sản và kết nối Firebase để chốt.');
      if(!confirm('Chốt “'+state.session.name+'” cho tất cả thiết bị?\n'+s.total+' tài sản, '+s.pending+' chưa kiểm, '+(s.total-s.vApproved)+' chưa hoàn tất duyệt.\nHãy đảm bảo mọi máy đã đồng bộ. Đợt đã chốt chỉ xem, không sửa được.')) return;
      toast('Đang lưu đợt và kiểm tra ảnh…',60000);
      await window.Cloud.closePeriod(user.name,s.total,(n,total)=>toast('Đang lưu dữ liệu và ảnh '+n+'/'+total,60000));
      toast('Đã chốt đợt kiểm kê');return;
    }
    if(act==='create'&&periods.closed){
      const name=$('#roundName').value.trim(), year=Number($('#roundYear').value);
      if(!name||!Number.isInteger(year)||year<1900||year>2200) throw Error('Nhập tên đợt và năm hợp lệ.');
      if(!navigator.onLine) throw Error('Cần kết nối để tạo đợt.');
      await window.Cloud.createPeriod(name,year,$('#roundCopy').checked,periods.history[0].id);
      return;
    }
    if(act==='compare'){
      const a=$('#periodA').value,b=$('#periodB').value;
      if(a===b) throw Error('Hãy chọn hai đợt khác nhau.');
      toast('Đang đối chiếu…');
      const [x,y]=await Promise.all([readPeriod(a),readPeriod(b)]);
      if(!isAdmin()||currentUser().id!==user.id) return;
      resetReview();periods.diff={from:x.session.name,to:y.session.name,rows:periodCompare(x,y)};go('review');
    }
    if(act==='view'||act==='excel'){
      const p=periods.detail?.id===id?periods.detail:await readPeriod(id);
      if(!isAdmin()||currentUser().id!==user.id) return;
      if(act==='excel'){
        const live=state;
        try{state={...p,users:live.users};exportExcel(p.users,p.session.name)}finally{state=live}
      }else{resetReview();periods.detail=p;go('review')}
    }
  }catch(e){toast('⚠️ '+e.message,6500)}finally{periods.busy=false}
}
document.addEventListener('input',e=>{
  if(e.target.id==='periodSearch'){periods.search=e.target.value;periods.page=0;$('#periodRows').innerHTML=periodRows()}
});


// Hướng dẫn dùng chung cho chuột, bàn phím và màn hình cảm ứng.
const guides = {
  'period-list':['Quản lý đợt','Xem đợt đang kiểm kê, chốt kết quả và tra cứu các đợt cũ. Sau khi chốt, bạn có thể tạo đợt mới để nhập danh mục riêng.'],
  'period-close':['Chốt đợt','Đợi tất cả thiết bị đồng bộ. Kiểm tra các mã chưa kiểm hoặc chưa duyệt trước khi xác nhận. Sau khi chốt, kết quả, ảnh và nhật ký của đợt này chỉ được xem, không thể sửa trong ứng dụng.'],
  'period-new':['Tạo đợt mới','Giữ các tài khoản và bắt đầu với danh mục trống. Bạn có thể kế thừa bộ phận và phân công. Sau khi tạo, vào Cài đặt để nhập Excel.'],
  'period-create':['Tạo đợt mới','Chọn tên riêng và năm kiểm kê. Khi xác nhận, tất cả thiết bị sẽ chuyển sang đợt mới. Đợt vừa chốt vẫn có trong lịch sử.'],
  inherit:['Kế thừa phân công','Bật để sao chép bộ phận, người kiểm và người xác nhận. Tắt để tạo bộ phận theo file Excel mới. Cả hai cách đều giữ tài khoản và không sao chép tài sản.'],
  'period-compare':['So sánh hai đợt','Chọn đợt trước làm mốc, rồi chọn đợt sau. Ứng dụng ghép theo mã tài sản. Mã chỉ có ở đợt sau là tăng, chỉ có ở đợt trước là giảm. Đổi thứ tự sẽ đảo kết quả tăng và giảm.'],
  'period-view':['Xem đợt đã chốt','Tra cứu kết quả, ảnh, người kiểm và người duyệt mà không thay đổi đợt hiện tại. Chọn Chi tiết cạnh từng mã để xem thêm.'],
  'period-excel':['Xuất Excel đợt đã chốt','Tải báo cáo 11 trang tính của đợt đã chọn, gồm danh mục, kết quả duyệt, điều chuyển và nhật ký. Ảnh xem trong Chi tiết tài sản.'],
  'period-diffexcel':['Xuất so sánh','Tải tất cả mã của hai đợt, kể cả mã đang ẩn do bộ lọc. File có số liệu trước và sau, không bao gồm hai cột tiền.'],
  'period-filter':['Lọc kết quả so sánh','Chọn một nhóm để xem mã liên quan. Một mã có thể vừa chuyển bộ phận vừa thay đổi số lượng, nên tổng các nhóm có thể lớn hơn tổng số mã.'],
  'period-asset':['Chi tiết tài sản','Xem thông tin đã lưu tại thời điểm chốt, gồm ảnh nếu có, người kiểm, người duyệt và lịch sử xử lý.'],
  'save-session':['Lưu thông tin đợt','Cập nhật tên đơn vị và tên đợt hiện tại. Để bắt đầu đợt khác, hãy vào Quản lý đợt và chốt đợt đang làm.'],
  template:['Tải file Excel mẫu','Tải mẫu để xem tên cột và cách nhập. Nhập Số S/N ở định dạng Văn bản để giữ số 0 đầu. Thay dòng ví dụ bằng dữ liệu thật trước khi nhập. Mỗi tài sản cần một mã riêng.'],
  backup:['Sao lưu dữ liệu','Tải file JSON của đợt hiện tại. File có thông tin tài khoản và có thể chứa dữ liệu nhạy cảm. Hãy lưu ở nơi an toàn. Muốn lưu lịch sử từng đợt, dùng Chốt đợt.'],
  restore:['Khôi phục dữ liệu','Dữ liệu trong file JSON sẽ ghi đè đợt hiện tại và có thể thay cả tài khoản. Hãy sao lưu trước. Nếu chỉ muốn xem đợt cũ, chọn Quản lý đợt.'],
  'reset-results':['Làm lại kết quả','Xóa kết quả, ảnh và các mã bổ sung thủ công của đợt đang làm. Tài sản gốc trở về Chưa kiểm. Muốn giữ kết quả để đối chiếu, hãy chốt đợt trước khi tạo đợt mới.'],
  'export-xlsx':['Xuất báo cáo','Tải báo cáo Excel 11 trang tính của đợt đang kiểm kê. Xuất file vẫn cho phép tiếp tục kiểm kê. Để khóa kết quả, dùng Chốt đợt.'],
  'user-depts':['Phân công theo người','Tích tất cả hoặc chọn từng bộ phận cho người này. Quyền kiểm kê và xác nhận được chọn riêng. Bấm Lưu phân công để áp dụng.'],
  'add-user':['Tài khoản người dùng','Chọn vai trò khi tạo tài khoản, sau đó chọn Phân công cạnh tên người dùng để giao một hoặc tất cả bộ phận. Người kiểm ghi nhận kết quả, người xác nhận duyệt hoặc trả lại.'],
  'add-dept':['Bộ phận và phân công','Thêm bộ phận thủ công hoặc nhập mã bộ phận từ Excel. Chọn Phân công tại từng bộ phận để giao người kiểm và người xác nhận.'],
  'assign-dept':['Phân công','Chọn người kiểm và người xác nhận của bộ phận này rồi lưu. Có thể phân riêng từng tài sản trong phần chi tiết.'],
  'save-assign-dept':['Lưu phân công','Áp dụng danh sách người kiểm và người xác nhận đã chọn cho bộ phận này trong đợt hiện tại.'],
  'confirm-all':['Kiểm hàng loạt','Chỉ dùng khi đã đối chiếu thực tế tất cả mã còn lại trong bộ phận. Xử lý riêng các mã thiếu, hư hỏng hoặc điều chuyển trước.'],
  'verify-all':['Duyệt hàng loạt','Duyệt cùng lúc các mã đang chờ mà bạn có quyền duyệt. Hãy trả lại các mã sai trước. Duyệt bộ phận không chốt toàn bộ đợt.'],
  'approve-asset':['Duyệt tài sản','Xác nhận kết quả kiểm của mã này. Với tài sản điều chuyển, cả bên giao và bên nhận đều phải duyệt để hoàn tất.'],
  'reject-asset':['Trả lại','Nhập lý do để người kiểm đối chiếu và gửi lại kết quả.'],
  'receive-check-asset':['Xác nhận nhận','Ghi nhận tài sản đã đến bộ phận nhận. Vẫn cần người xác nhận duyệt ở đầu nhận.'],
  'receive-approve-asset':['Duyệt nhận','Duyệt kết quả của bên nhận. Điều chuyển chỉ hoàn tất sau khi cả hai bên đã duyệt.'],
  'reset-asset':['Hủy kết quả','Đưa mã này về trạng thái chưa kiểm để kiểm lại. Thao tác chỉ áp dụng cho tài sản đang mở.'],
  'pick-old-asset':['Tra cứu mã cũ','Tìm tài sản đã có để điều chuyển hoặc dùng thông tin làm mẫu khi tạo mã mới.'],
  'print-labels-menu':['In tem','Chọn bộ phận trước khi in tem QR. Kiểm tra mã tài sản trên bản xem trước.'],
  scan:['Tự động xác nhận','Khi đã chọn bộ phận, quét mã có thể ghi nhận kiểm hoặc duyệt ngay theo quyền của bạn. Tắt tùy chọn này nếu muốn xem chi tiết trước.']
};
function guideButton(key){
  return '<button type="button" class="actionGuide" data-guide="'+key+'" aria-label="Hướng dẫn '+esc(guides[key][0])+'" aria-expanded="false">?</button>';
}
function attachGuides(root){
  hideGuide();
  if(!root?.querySelectorAll) return;
  const show=new Set(['period-list','period-close','period-new','period-create','period-diffexcel','save-session','template','backup','restore','reset-results','export-xlsx','confirm-all','verify-all','save-assign-dept','print-labels-menu','pick-old-asset','approve-asset','reject-asset','receive-check-asset','receive-approve-asset','reset-asset','period-excel']);
  for(const el of root.querySelectorAll('button[data-action]')){
    const key=el.dataset.action;
    if(!guides[key] || el.closest('.guidedAction')) continue;
    el.dataset.guide=key;
    if(!show.has(key) || (key==='period-excel' && el.closest('.periodRow'))) continue;
    const wrap=document.createElement('div');
    wrap.className='guidedAction'+(el.classList.contains('block')?' guidedBlock':'');
    if(el.style.marginTop){wrap.style.marginTop=el.style.marginTop;el.style.marginTop=''}
    el.before(wrap); wrap.append(el); wrap.insertAdjacentHTML('beforeend',guideButton(key));
  }
  for(const [id,key] of [['roundCopy','inherit'],['autoConfirm','scan']]){
    const label=root.querySelector('#'+id)?.closest('label');
    if(label) label.insertAdjacentHTML('afterend',guideButton(key));
  }
}
let activeGuide=null,guideBox=null,pinnedGuide=false,guideTimer;
function hideGuide(){
  clearTimeout(guideTimer);
  if(activeGuide){
    activeGuide.removeAttribute('aria-describedby');
    if(activeGuide.classList.contains('actionGuide')) activeGuide.setAttribute('aria-expanded','false');
  }
  activeGuide=null;pinnedGuide=false;
  if(guideBox) guideBox.hidden=true;
}
function openGuide(el,pin=false){
  const data=guides[el.dataset.guide]; if(!data) return;
  hideGuide();
  if(!guideBox){
    guideBox=document.createElement('div'); guideBox.className='actionHint';guideBox.id='actionHint';
    guideBox.setAttribute('role','tooltip');document.body.append(guideBox);
    guideBox.addEventListener('pointerenter',()=>clearTimeout(guideTimer));
    guideBox.addEventListener('pointerleave',()=>{if(!pinnedGuide)hideGuide()});
  }
  activeGuide=el;pinnedGuide=pin;
  guideBox.innerHTML='<strong>'+esc(data[0])+'</strong>'+esc(data[1]);
  guideBox.hidden=false;
  el.setAttribute('aria-describedby',guideBox.id);
  if(el.classList.contains('actionGuide')) el.setAttribute('aria-expanded','true');
  const r=el.getBoundingClientRect(),w=guideBox.offsetWidth,h=guideBox.offsetHeight;
  guideBox.style.left=Math.max(10,Math.min(innerWidth-w-10,r.left+(r.width-w)/2))+'px';
  guideBox.style.top=Math.max(8,r.top>=h+16?r.top-h-8:Math.min(innerHeight-h-8,r.bottom+8))+'px';
}
document.addEventListener('pointerover',e=>{
  const el=e.target.closest('[data-guide]');
  if(!el||e.pointerType!=='mouse'||pinnedGuide) return;
  clearTimeout(guideTimer);
  if(el!==activeGuide) openGuide(el);
});
document.addEventListener('pointerout',e=>{
  if(!pinnedGuide&&activeGuide?.contains(e.target)) guideTimer=setTimeout(hideGuide,200);
});
document.addEventListener('focusin',e=>{
  const el=e.target.closest('[data-guide]');
  if(el && el.matches(':focus-visible') && activeGuide!==el) openGuide(el);
  else if(activeGuide!==el) hideGuide();
});
document.addEventListener('click',e=>{
  const el=e.target.closest('.actionGuide');
  if(el){
    hideImportGuides();
    e.preventDefault();e.stopPropagation();
    if(pinnedGuide&&activeGuide===el) hideGuide();else openGuide(el,true);
  }else if(!guideBox?.contains(e.target)) hideGuide();
},true);
document.addEventListener('keydown',e=>{
  if(activeGuide&&e.key==='Escape'){e.stopImmediatePropagation();hideGuide()}
},true);
document.addEventListener('scroll',e=>{if(e.target!==guideBox)hideGuide()},true);
window.addEventListener('resize',hideGuide);
