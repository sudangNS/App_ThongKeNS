'use strict';
/* Các tab: Việc của tôi (giao nhận) · Trên chuyền · Sản lượng · Thêm · Chuyển LSX.
   Dùng chung tiện ích trong app.js ($, esc, fmt, api, ask, toast, show, goTab, …). */

const fmt3 = (n) => (Number(n) || 0).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const loading = (v) => { v.innerHTML = '<div class="center"><div class="spinner" aria-label="Đang tải"></div></div>'; };
const failBox = (e) => `<div class="card"><p class="msg">${esc(e.message)}</p></div>`;
const levelName = { CT: 'chi tiết', CUM: 'cụm', SP: 'SP' };

/* ---------------- Pallet (dùng chung) ---------------- */

/** 1 dòng pallet. opts: { deliver, receive } → hiện nút. */
function palletItem(f, opts = {}) {
  const age = f.ageDays >= 3 ? `<span class="badge warn">${f.ageDays} ngày</span>` : f.ageDays ? `<span class="small muted">${f.ageDays} ngày</span>` : '';
  return `<li class="pal">
    <button class="item" data-open="${esc(f.code)}">
      <div class="row gap">${lvTag(f.level)}<b class="grow">Pallet ${esc(f.no)} · ${esc(f.partName)}</b>${age}</div>
      <div class="small muted">${esc(f.moNo)}${f.lsxStt ? ` · dòng ${esc(f.lsxStt)}` : ''} · ${esc(f.product)}</div>
      <div class="small">${esc(f.teamName)} · ${esc(f.state === 'waiting' ? f.exitStage : f.stage)}
        ${f.dest ? ` → <b>${esc(f.dest.teamName)}</b>${f.dest.kind === 'parent' ? ` (${esc(f.dest.partName)})` : ''}` : ''}</div>
      <div class="small"><b>${fmt(f.state === 'waiting' ? f.qtyOut : f.pieces)}</b> ${levelName[f.level] || ''} · ${fmt3(f.m3)} m³
        ${f.state === 'waiting' ? ` · giao ${esc(f.delivered_at)}` : ''}</div>
      ${f.returned ? `<div class="notice small" style="margin-top:4px">${esc(f.note)}</div>` : ''}
    </button>
    ${opts.receive || opts.deliver ? `<div class="row gap wrap" style="margin-top:8px">
      ${opts.receive ? `<button class="btn sm primary" data-receive="${esc(f.id)}" data-q="${f.qtyOut}">Nhận đủ ${fmt(f.qtyOut)}</button>
        <button class="btn sm danger" data-return="${esc(f.id)}">Trả lại</button>` : ''}
      ${opts.deliver ? `<button class="btn sm primary" data-deliver="${esc(f.id)}" data-q="${f.qtyOut}" data-to="${esc(f.dest?.teamName || '')}">Giao ${fmt(f.qtyOut)} cho ${esc(f.dest?.teamName || '')}</button>` : ''}
    </div>` : ''}
  </li>`;
}

/** Gắn nút Giao / Nhận / Trả lại / mở mã trong `root`; `after(r)` chạy sau khi thao tác thành công. */
function bindHandover(root, after) {
  $$('[data-open]', root).forEach((b) => b.addEventListener('click', () => go(b.dataset.open, false)));
  $$('[data-deliver]', root).forEach((b) => b.addEventListener('click', async () => {
    const to = b.dataset.to || b.textContent.replace(/^.* cho /, '');
    if (!await ask('Giao pallet?', `<p>Giao <b>${fmt(b.dataset.q || '')}</b> cho <b>${esc(to)}</b>. Pallet sẽ khoá nhập cho tới khi tổ sau nhận hoặc trả lại.</p>`, 'Giao')) return;
    handover(b.dataset.deliver, 'deliver', '', after);
  }));
  $$('[data-receive]', root).forEach((b) => b.addEventListener('click', async () => {
    if (!await ask('Nhận đủ pallet?', `<p>Xác nhận đã nhận đủ <b>${fmt(b.dataset.q)}</b>. Thiếu hoặc lỗi thì bấm <b>Trả lại</b>.</p>`, 'Nhận đủ')) return;
    handover(b.dataset.receive, 'receive', '', after);
  }));
  $$('[data-return]', root).forEach((b) => b.addEventListener('click', async () => {
    const ok = await ask('Trả lại pallet', `<p>Pallet về lại tổ giao để thống kê sửa số rồi giao lại.</p>
      <label class="field">Lý do (bắt buộc)<input id="ret-reason" maxlength="200" placeholder="VD: thiếu 5 cây, lỗi kích thước"></label>`, 'Trả lại');
    if (!ok) return;
    const reason = $('#ret-reason')?.value.trim() || '';
    if (reason.length < 3) return toast('Cần nhập lý do trả lại', true);
    handover(b.dataset.return, 'return', reason, after);
  }));
}

async function handover(id, action, reason, after) {
  try {
    const r = await api('/api/handover', { method: 'POST', body: { action, pallet_id: id, reason } });
    toast(r.message);
    setBadge(r.inboxCount);
    after?.(r);
  } catch (e) { if (e.status !== 401) toast(e.message, true); }
}

/* ---------------- Việc của tôi ---------------- */

async function showWork(data) {
  show('v-work');
  const v = $('#v-work');
  if (!data) {
    loading(v);
    try { data = await api('/api/handover'); } catch (e) { if (e.status !== 401) v.innerHTML = failBox(e); return; }
  }
  setBadge(data.inboxCount);
  const sec = (title, list, opts, empty) => `<div class="card${opts.attn && list.length ? ' attn' : ''}">
    <h2>${title} <span class="badge${list.length ? '' : ' off'}">${list.length}</span></h2>
    ${list.length ? `<ul class="list">${list.map((f) => palletItem(f, opts)).join('')}</ul>` : `<p class="muted small">${empty}</p>`}</div>`;
  const u = state.user;
  const parts = [];
  if (isLead()) {
    parts.push(sec('Cần nhận', data.inbox, { receive: true, attn: true }, 'Không có pallet nào chờ tổ bạn nhận.'));
    parts.push(sec('Cần giao', data.toDeliver, { deliver: true }, 'Chưa có pallet nào xong công đoạn ra tổ.'));
    parts.push(sec('Đã giao, chờ tổ sau nhận', data.sent, {}, 'Không có.'));
  }
  if (data.returned.length) parts.push(sec('Bị trả lại', data.returned, {}, ''));
  if (u.statTeams?.length && !u.admin) parts.push(sec('Pallet đang mở của tổ', data.open, {}, 'Không có pallet đang mở.'));
  if (!parts.length) parts.push('<div class="card"><p class="muted">Bạn không phụ trách tổ nào. Quyền tổ trưởng/thống kê cấp trong tab <b>To</b> của Sheet.</p></div>');
  v.innerHTML = `<h1 class="page-title">Việc của tôi</h1>${parts.join('')}`;
  bindHandover(v, (r) => showWork(r));
}

/* ---------------- Trên chuyền ---------------- */

const wipState = { team: store.get('wipTeam', ''), data: null };

const fmtQ = (n) => fmt(Math.round(Number(n) || 0));

function tiles(sum, pallets) {
  return `<div class="tiles">
    <div class="tile"><b>${fmt3(sum.m3)}</b><span>m³ gỗ tồn</span></div>
    <div class="tile"><b>${fmtQ(sum.ct)}</b><span>chi tiết</span></div>
    <div class="tile"><b>${fmtQ(sum.cum)}</b><span>cụm</span></div>
    <div class="tile"><b>${fmtQ(sum.sp)}</b><span>SP</span></div>
    <div class="tile"><b>${fmt(pallets)}</b><span>pallet mở</span></div>
  </div>`;
}

function wipItem(x) {
  const age = x.ageDays >= 3 ? `<span class="badge warn">${x.ageDays} ngày</span>` : x.ageDays ? `<span class="small muted">${x.ageDays} ngày</span>` : '';
  return `<li><button class="item" data-open="${esc(x.code)}">
    <div class="row gap">${lvTag(x.level)}<b class="grow">${esc(x.partName)}</b>${age}</div>
    <div class="small muted">${esc(x.moNo)}${x.lsxStt ? ` · dòng ${esc(x.lsxStt)}` : ''} · ${esc(x.product)}</div>
    <div class="small"><b>${fmtQ(x.qty)}</b> ${levelName[x.level] || ''} · ${fmt3(x.m3)} m³</div>
  </button></li>`;
}

async function showWip(reload) {
  show('v-wip');
  const v = $('#v-wip');
  if (!wipState.data || reload) {
    loading(v);
    try { wipState.data = await api('/api/wip'); } catch (e) { if (e.status !== 401) v.innerHTML = failBox(e); return; }
  }
  const d = wipState.data;
  const teams = d.teams.filter((x) => !wipState.team || x.code === wipState.team);
  const sum = wipState.team ? (teams[0]?.sum || d.total) : d.total;
  const pallets = d.pallets.filter((f) => !wipState.team || f.team === wipState.team);
  v.innerHTML = `<div class="row gap"><h1 class="page-title grow">Trên chuyền</h1><button class="btn sm" id="wip-sync">Đồng bộ</button><button class="btn sm" id="wip-reload">Tải lại</button></div>
    <div class="chips" role="group" aria-label="Lọc tổ">
      <button class="fchip" data-team="" aria-pressed="${!wipState.team}">Tất cả</button>
      ${d.teams.map((x) => `<button class="fchip" data-team="${esc(x.code)}" aria-pressed="${wipState.team === x.code}">${esc(x.name.replace(/^Tổ /, ''))} <small>${fmt3(x.sum.m3)}</small></button>`).join('')}
    </div>
    ${tiles(sum, pallets.length)}
    ${sum.old ? `<p class="notice small">${fmt(sum.old)} dòng hàng tồn ≥ ${d.ageWarn} ngày</p>` : ''}
    ${teams.filter((x) => x.sum.lines).map((x) => `<div class="card">
      <h2>${esc(x.name)} <span class="small muted">· ${fmt3(x.sum.m3)} m³ · ${fmtQ(x.sum.ct)} CT · ${fmtQ(x.sum.cum)} cụm · ${fmtQ(x.sum.sp)} SP</span></h2>
      ${x.stages.map((s) => `<details${s.kind === 'wait' ? ' class="waiting"' : ''}>
        <summary><span class="grow">${esc(s.stage)}</span>
          <span class="small">${fmtQ(s.sum.ct + s.sum.cum + s.sum.sp)} · ${fmt3(s.sum.m3)} m³</span></summary>
        <ul class="list">${s.items.map(wipItem).join('')}</ul>
        ${s.more ? `<p class="small muted">… và ${fmt(s.more)} dòng khác (đã hiện ${s.items.length} dòng tồn lâu nhất)</p>` : ''}
      </details>`).join('')}
    </div>`).join('') || '<div class="card"><p class="muted">Không có hàng tồn trên chuyền.</p></div>'}
    ${pallets.length ? `<div class="card"><h2>Pallet đang mở / chờ nhận <span class="badge">${pallets.length}</span></h2>
      <ul class="list">${pallets.map((f) => palletItem(f)).join('')}</ul></div>` : ''}
    <p class="small muted">Tồn = số công đoạn trước đã xong − số công đoạn sau đã làm (giống báo cáo Thống kê NSCN). Hàng đã nhận nhưng tổ sau chưa khai báo nằm ở “Chờ làm” của tổ sau; hàng đã giao chưa bấm nhận vẫn ở tổ giao.</p>`;
  $$('[data-team]', v).forEach((b) => b.addEventListener('click', () => { wipState.team = b.dataset.team; store.set('wipTeam', wipState.team); showWip(); }));
  $('#wip-reload', v).addEventListener('click', () => showWip(true));
  $('#wip-sync', v).addEventListener('click', () => goTab('sync'));
  bindHandover(v);
}

/* ---------------- Sản lượng ---------------- */

const repState = { period: store.get('repPeriod', 'day'), date: '', open: '' };

function shiftDate(iso, period, dir) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (period === 'month') d.setUTCMonth(d.getUTCMonth() + dir, 1);
  else d.setUTCDate(d.getUTCDate() + dir * (period === 'week' ? 7 : 1));
  return d.toISOString().slice(0, 10);
}

function periodLabel(r) {
  if (r.period === 'day') return fmtDate(r.from);
  if (r.period === 'week') return `${fmtDate(r.from).slice(0, 5)} – ${fmtDate(r.to)}`;
  return `Tháng ${r.from.slice(5, 7)}/${r.from.slice(0, 4)}`;
}

function delta(cur, prev) {
  if (!prev && !cur) return '';
  if (!prev) return '<span class="delta up">mới</span>';
  const p = Math.round(((cur - prev) / prev) * 100);
  return `<span class="delta ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`;
}

/** Cột m³ theo ngày (1 chuỗi, 1 màu, chạm để xem số). */
function bars(series, days) {
  if (days.length < 2) return '';
  const max = Math.max(...series, 0);
  if (!max) return '<p class="small muted">Chưa có sản lượng trong kỳ.</p>';
  return `<div class="bars" role="img" aria-label="m³ theo ngày">
    ${series.map((v, i) => `<button class="b" data-tip="${esc(fmtDate(days[i]))}: ${fmt3(v)} m³" style="--h:${Math.max(v ? 3 : 0, (v / max) * 100)}%"><i></i></button>`).join('')}
  </div><div class="bars-x small muted"><span>${esc(fmtDate(days[0]).slice(0, 5))}</span><span>${esc(fmtDate(days.at(-1)).slice(0, 5))}</span></div>`;
}

async function showReport() {
  show('v-report');
  const v = $('#v-report');
  loading(v);
  let r;
  try {
    r = await api(`/api/report?period=${repState.period}${repState.date ? `&date=${repState.date}` : ''}`);
  } catch (e) { if (e.status !== 401) v.innerHTML = failBox(e); return; }
  repState.date = r.date;
  store.set('repPeriod', r.period);
  const f = r.factory;
  v.innerHTML = `<div class="row gap"><h1 class="page-title grow">Sản lượng</h1><button class="btn sm" id="rep-log">Nhật ký</button></div>
    <div class="seg" role="group" aria-label="Kỳ">
      ${[['day', 'Ngày'], ['week', 'Tuần'], ['month', 'Tháng']].map(([k, n]) => `<button data-period="${k}" aria-pressed="${r.period === k}">${n}</button>`).join('')}
    </div>
    <div class="row gap datebar">
      <button class="btn sm" data-shift="-1" aria-label="Kỳ trước">◀</button>
      <label class="grow center-text"><b>${esc(periodLabel(r))}</b><input type="date" id="rep-date" value="${esc(r.date)}" max="${esc(r.today)}" aria-label="Chọn ngày"></label>
      <button class="btn sm" data-shift="1" aria-label="Kỳ sau" ${r.to >= r.today ? 'disabled' : ''}>▶</button>
    </div>
    <div class="card hero">
      <div class="sec-label">Toàn nhà máy · SP đóng gói</div>
      <div class="row gap"><span class="big">${fmt(f.cur.sp)}</span><span class="muted">SP</span>${delta(f.cur.sp, f.prev.sp)}</div>
      <div class="muted">${fmt3(f.cur.m3)} m³ thành phẩm · kỳ trước ${fmt(f.prev.sp)} SP</div>
      ${bars(f.series, r.days)}
    </div>
    ${r.teams.map((x) => `<div class="card team-card">
      <button class="item" data-open-team="${esc(x.code)}" aria-expanded="${repState.open === x.code}">
        <div class="row gap"><h2 class="grow" style="margin:0">${esc(x.name)}</h2>${delta(x.cur.m3, x.prev.m3)}</div>
        <div class="row gap"><span class="big">${fmt3(x.cur.m3)}</span><span class="muted">m³</span></div>
        <div class="small muted">${fmt(x.cur.ct)} chi tiết · ${fmt(x.cur.cum)} cụm · ${fmt(x.cur.sp)} SP · kỳ trước ${fmt3(x.prev.m3)} m³</div>
      </button>
      ${bars(x.series, r.days)}
      ${repState.open === x.code ? (x.stages.length ? `<div class="rep-stages">${x.stages.map((s) => `<details data-stage="${esc(s.stage)}" data-team="${esc(x.code)}">
          <summary><span class="grow">${esc(s.stage)}<span class="small muted rep-sub">${fmt(s.qty)} cái${s.cm3 ? ` · cuối tổ ${s.cm3 === s.m3 ? 'toàn bộ' : `${fmt3(s.cm3)} m³`}` : ''}</span></span>
            <b class="small">${fmt3(s.m3)} m³</b></summary>
          <div class="rep-detail"></div>
        </details>`).join('')}</div>
        <p class="small muted">Bấm vào công đoạn để xem các chi tiết đã chạy qua trong kỳ, nhóm theo LSX → sản phẩm. “Cuối tổ” = phần SL mà công đoạn này là công đoạn cuối cùng của tổ <b>đối với chính chi tiết đó</b> trong quy trình – chỉ phần này cộng vào sản lượng tổ.</p>` : '<p class="small muted">Không có số liệu.</p>') : ''}
    </div>`).join('')}
    <p class="small muted">SL tổ = cộng theo từng chi tiết / cụm / SP: số thống kê đã nhập ở công đoạn CUỐI CÙNG thuộc tổ trong quy trình công đoạn của chính nó (hàng hoàn thành, rời tổ), theo ngày làm. Mỗi chi tiết có công đoạn cuối riêng (VD chi tiết này kết thúc TC ở Chà nhám, chi tiết khác ở Khoan). Tổ còn công đoạn phía sau trên cụm/SP cha (VD Dầu màu: Cán dầu → Lắp ráp → Nhúng dầu) thì chỉ tính công đoạn sau cùng. Không tự suy diễn. m³ tinh theo BOM.</p>`;
  $('#rep-log', v).addEventListener('click', () => goTab('log', repState.period === 'day' && repState.date ? `&date=${repState.date}` : ''));
  $$('[data-period]', v).forEach((b) => b.addEventListener('click', () => { repState.period = b.dataset.period; showReport(); }));
  $$('[data-shift]', v).forEach((b) => b.addEventListener('click', () => { repState.date = shiftDate(repState.date, repState.period, Number(b.dataset.shift)); showReport(); }));
  $('#rep-date', v).addEventListener('change', (e) => { if (e.target.value) { repState.date = e.target.value; showReport(); } });
  $$('[data-open-team]', v).forEach((b) => b.addEventListener('click', () => { repState.open = repState.open === b.dataset.openTeam ? '' : b.dataset.openTeam; showReport(); }));
  $$('.bars .b', v).forEach((b) => b.addEventListener('click', () => toast(b.dataset.tip)));
  $$('.rep-stages details', v).forEach((d) => d.addEventListener('toggle', () => { if (d.open) loadStageDetail(d, r); }));
}

/** Chi tiết đã chạy qua 1 công đoạn trong kỳ đang xem, nhóm LSX → sản phẩm (tải khi mở). */
async function loadStageDetail(d, r) {
  const box = $('.rep-detail', d);
  if (box.dataset.loaded) return;
  box.dataset.loaded = '1';
  loading(box);
  let x;
  try {
    x = await api(`/api/report?period=${r.period}&date=${r.date}&team=${encodeURIComponent(d.dataset.team)}&stage=${encodeURIComponent(d.dataset.stage)}`);
  } catch (e) { delete box.dataset.loaded; if (e.status !== 401) box.innerHTML = failBox(e); return; }
  box.innerHTML = x.groups.length ? x.groups.map((mo) => `<div class="rep-mo">
      <div class="row gap rep-mo-h"><b class="grow">${esc(mo.moNo)}</b><span class="small">${fmt3(mo.m3)} m³</span></div>
      ${mo.products.map((pr) => `<div class="rep-sp">
        <div class="row gap small"><span class="grow">${pr.lsxStt ? `Dòng ${esc(pr.lsxStt)} · ` : ''}<b>${esc(pr.product)}</b></span><span class="muted">${fmt3(pr.m3)} m³</span></div>
        <ul class="rep-parts">${pr.parts.map((p) => `<li class="row gap">
          ${lvTag(p.level)}<span class="grow">${esc(p.name)}${p.count ? ' <span class="badge">cuối tổ</span>' : ''}</span>
          <span class="small right-text">${fmt(p.qty)}${p.required ? `<span class="muted">/${fmt(p.required)}</span>` : ''}<br><span class="muted">${fmt3(p.m3)} m³</span></span>
        </li>`).join('')}</ul>
      </div>`).join('')}
    </div>`).join('') : '<p class="small muted">Không có chi tiết.</p>';
}

/* ---------------- Nhật ký thống kê (dòng thời gian) ---------------- */

const logState = { team: store.get('logTeam', ''), type: '' };
const LOG_TYPE = {
  add: ['Nhập SL', ''], fill: ['Ghi bù CĐ', ''], cancel: ['Huỷ dòng', 'bad'], transfer: ['Chuyển LSX', 'off'],
  deliver: ['Giao pallet', 'info'], receive: ['Nhận pallet', 'info'], return: ['Trả lại', 'warn'],
};
const LOG_FILTER = [['', 'Tất cả'], ['sl', 'Nhập SL'], ['hand', 'Giao nhận']];

function logEvent(e) {
  const [label, cls] = LOG_TYPE[e.type] || [e.type, ''];
  const hand = ['deliver', 'receive', 'return'].includes(e.type);
  const what = hand
    ? `${esc(e.teamName)} · ${esc(e.stage)} → <b>${esc(e.toTeamName || '—')}</b>${e.toStage ? ` · ${esc(e.toStage)}` : ''}`
    : `${esc(e.teamName)} · ${e.stepNo ? `${e.stepNo}. ` : ''}${esc(e.stage)}${e.count ? ' <span class="badge">tính SL</span>' : ''}`;
  return `<li class="tl-item tl-${esc(e.type)}">
    <div class="tl-time">${esc(e.time.slice(0, 5))}</div>
    <button class="item tl-body" data-open="${esc(e.code)}">
      <div class="row gap"><span class="badge ${cls}">${label}</span><b class="grow">${esc(e.partName)}</b>
        <span class="tl-q${e.qty < 0 ? ' neg' : ''}">${e.qty > 0 && !hand ? '+' : ''}${fmt(e.qty)}</span></div>
      <div class="small">${what}</div>
      <div class="small muted">${lvTag(e.level)} ${esc(e.moNo)}${e.lsxStt ? ` · dòng ${esc(e.lsxStt)}` : ''}${e.pallet ? ` · pallet ${esc(e.pallet)}` : ''}${e.ng ? ` · NG ${fmt(e.ng)}` : ''}</div>
      <div class="small muted">${esc(e.by)}${e.worker ? ` · CN: ${esc(e.worker)}` : ''}${e.workDate ? ` · <span class="badge warn">ngày làm ${esc(fmtDate(e.workDate))}</span>` : ''}</div>
      ${e.note && e.type !== 'fill' ? `<div class="small muted">“${esc(e.note)}”</div>` : ''}
    </button>
  </li>`;
}

async function showLog() {
  show('v-log');
  const v = $('#v-log');
  const q = new URLSearchParams(location.search);
  const date = q.get('date') || '';
  loading(v);
  let r;
  try {
    r = await api(`/api/log?${new URLSearchParams({ ...(date ? { date } : {}), ...(logState.team ? { team: logState.team } : {}) })}`);
  } catch (e) { if (e.status !== 401) v.innerHTML = failBox(e); return; }
  const pick = (e) => !logState.type || (logState.type === 'hand' ? ['deliver', 'receive', 'return'].includes(e.type) : !['deliver', 'receive', 'return'].includes(e.type));
  const list = r.events.filter(pick);
  // Nhóm theo giờ để dễ dò theo ca
  const groups = [];
  for (const e of list) {
    const h = e.time.slice(0, 2) || '--';
    if (!groups.length || groups.at(-1).h !== h) groups.push({ h, items: [] });
    groups.at(-1).items.push(e);
  }
  v.innerHTML = `<div class="row gap"><h1 class="page-title grow">Nhật ký thống kê</h1><button class="btn sm" id="log-back">Sản lượng</button></div>
    <div class="row gap datebar">
      <button class="btn sm" data-shift="-1" aria-label="Ngày trước">◀</button>
      <label class="grow center-text"><b>${esc(fmtDate(r.date))}${r.date === r.today ? ' · hôm nay' : ''}</b><input type="date" id="log-date" value="${esc(r.date)}" max="${esc(r.today)}" aria-label="Chọn ngày"></label>
      <button class="btn sm" data-shift="1" aria-label="Ngày sau" ${r.date >= r.today ? 'disabled' : ''}>▶</button>
    </div>
    <div class="chips" role="group" aria-label="Lọc tổ">
      <button class="fchip" data-team="" aria-pressed="${!logState.team}">Tất cả tổ</button>
      ${r.teams.map((x) => `<button class="fchip" data-team="${esc(x.code)}" aria-pressed="${logState.team === x.code}">${esc(x.name.replace(/^Tổ /, ''))}</button>`).join('')}
    </div>
    <div class="seg" role="group" aria-label="Loại">
      ${LOG_FILTER.map(([k, n]) => `<button data-type="${k}" aria-pressed="${logState.type === k}">${n}</button>`).join('')}
    </div>
    <div class="tiles">
      <div class="tile"><b>${fmt(r.sum.lines)}</b><span>dòng nhập SL</span></div>
      <div class="tile"><b>${fmt(r.sum.counted)}</b><span>SL ở CĐ tính SL</span></div>
      <div class="tile"><b>${fmt3(r.sum.m3)}</b><span>m³ (theo dòng nhập)</span></div>
      <div class="tile"><b>${fmt(r.sum.people)}</b><span>người nhập</span></div>
    </div>
    ${groups.length ? groups.map((g) => `<div class="card tl">
      <div class="sec-label">${esc(g.h)}:00 – ${esc(g.h)}:59 · ${g.items.length} ghi nhận</div>
      <ul class="list tl-list">${g.items.map(logEvent).join('')}</ul></div>`).join('')
    : '<div class="card"><p class="muted">Không có ghi nhận nào trong ngày này.</p></div>'}
    ${r.more ? `<p class="small muted">… và ${fmt(r.more)} ghi nhận cũ hơn trong ngày (lọc theo tổ để xem hết).</p>` : ''}
    <p class="small muted">Theo giờ bấm lưu trên app (mới nhất ở trên). “Ngày làm” khác ngày đang xem = nhập lùi ngày. Sản lượng tổ trong báo cáo được suy diễn từ các dòng này (công đoạn bỏ qua tự bù), nên có thể chênh với tổng ở đây.</p>`;
  const goDate = (d) => goTab('log', `&date=${d}`);
  $$('[data-shift]', v).forEach((b) => b.addEventListener('click', () => goDate(shiftDate(r.date, 'day', Number(b.dataset.shift)))));
  $('#log-date', v).addEventListener('change', (e) => { if (e.target.value) goDate(e.target.value); });
  $$('[data-team]', v).forEach((b) => b.addEventListener('click', () => { logState.team = b.dataset.team; store.set('logTeam', logState.team); showLog(); }));
  $$('[data-type]', v).forEach((b) => b.addEventListener('click', () => { logState.type = b.dataset.type; showLog(); }));
  $('#log-back', v).addEventListener('click', () => goTab('report'));
  $$('[data-open]', v).forEach((b) => b.addEventListener('click', () => go(b.dataset.open, false)));
}

/* ---------------- Đồng bộ sản xuất ----------------
   Cho Lắp ráp: cụm ← chi tiết (xong Tinh chế / Cán dầu).  Cho Đóng gói: SP ← cụm (xong Lắp ráp + Nhúng dầu) + CT rời.
   Theo LSX → SP: cụm/SP nào nghẽn, thiếu chi tiết nào.  Cần dí theo tổ: tổ nào đang giữ phần thiếu, ở công đoạn nào. */

const syncState = { view: store.get('syncView', 'lr'), mode: store.get('syncMode', 'mo'), mo: '', team: store.get('syncTeam', ''), all: false, data: null, focus: '' };
const SYNC_ST = { block: ['Nghẽn', 'bad'], skew: ['Lệch bộ', 'warn'], ok: ['Đủ bộ', ''], idle: ['Chưa về', 'off'], done: ['Đã xong', 'off'] };
const SYNC_RANK = { block: 0, skew: 1, ok: 2, idle: 3, done: 4 };
const SYNC_VIEW = { lr: ['Cho Lắp ráp', 'cụm ← chi tiết'], dg: ['Cho Đóng gói', 'SP ← cụm, CT rời'] };

const stBadge = (s) => { const [n, c] = SYNC_ST[s] || [s, 'off']; return `<span class="badge ${c}">${n}</span>`; };
/** Nơi đang giữ phần thiếu: "Tinh chế · Chà nhám 5". Bước đầu chưa làm = chưa vào chuyền (CT) / chưa ráp (cụm). */
const whereText = (w, level) => w.start
  ? (level === 'CT' ? `chưa vào chuyền (${w.stage})` : `${w.teamName.replace(/^Tổ /, '')} · chưa ${w.stage.toLowerCase()}`)
  : `${w.teamName.replace(/^Tổ /, '')} · ${w.stage}`;

function syncKid(k, p) {
  const tgt = Math.max(p.best, 1);
  return `<li class="sk${k.bottleneck ? ' neck' : ''}">
    <button class="item" data-open="${esc(k.code)}">
      <div class="row gap">${lvTag(k.level)}<b class="grow">${esc(k.name)}</b>${k.ratio !== 1 ? `<span class="small muted">×${fmt(k.ratio)}/bộ</span>` : ''}
        <span class="sk-sets"><b>${fmt(k.sets)}</b> bộ</span></div>
      <div class="bar${k.bottleneck ? ' neck' : ''}"><i style="width:${pct(k.sets, tgt)}%"></i></div>
      <div class="small muted">Đã về ${fmtQ(k.arrived)}/${fmtQ(k.need)} (xong ${esc(k.lastStage)})${k.extra ? ` · ${fmtQ(k.extra)} cái chờ lệch bộ` : ''}</div>
      ${k.short ? `<div class="small sk-short"><b>Thiếu ${fmt(k.short)}</b> để cân bộ → ${k.where.map((w) => `<span class="wchip${w.start ? ' start' : ''}">${esc(whereText(w, k.level))} <b>${fmtQ(w.qty)}</b></span>`).join(' ')}</div>` : ''}
    </button>
    ${k.level === 'CUM' && k.short ? `<button class="btn sm" data-sync-cum="${esc(k.ref)}" data-mo="${esc(p.moNo)}">Xem đồng bộ chi tiết của cụm này</button>` : ''}
  </li>`;
}

function syncParent(p) {
  const necks = p.kids.filter((k) => k.bottleneck);
  const after = p.steps.length > 1 ? `<div class="small muted">${p.steps.map((s) => `${esc(s.stage)} ${fmtQ(s.done)}`).join(' → ')}${p.pack?.wait ? ` · <b>chờ đóng gói ${fmtQ(p.pack.wait)}</b>` : ''}</div>` : '';
  const open = p.status === 'block' || p.ref === syncState.focus;
  return `<details class="sp st-${p.status}" ${open ? 'open' : ''} data-ref="${esc(p.ref)}">
    <summary><div class="grow">
      <div class="row gap wrap">${stBadge(p.status)}${lvTag(p.level)}<b class="grow">${esc(p.name)}</b>
        <span class="sp-ready"><b>${fmt(p.ready)}</b> <small>bộ ráp ngay</small></span></div>
      <div class="small">Đã ${esc(p.consumer.stage.toLowerCase())} <b>${fmtQ(p.done)}</b>/${fmt(p.need)} · đủ bộ ${fmt(p.kit)}${p.gap ? ` · <b class="neg">lệch ${fmt(p.gap)} bộ</b>` : ''}${p.extraM3 > 0.0005 ? ` · ${fmt3(p.extraM3)} m³ chờ` : ''}</div>
      ${necks.length ? `<div class="small sk-short">Dí: ${necks.map((k) => `<b>${esc(k.name)}</b> ${fmt(k.short)}`).join(', ')}</div>` : ''}
    </div></summary>
    ${after}
    <ul class="list sk-list">${p.kids.map((k) => syncKid(k, p)).join('')}</ul>
    <button class="btn sm" data-open="${esc(p.code)}">Mở ${esc(LV_NAME[p.level] || '')} ${esc(p.name)} (${esc(p.consumer.teamName)})</button>
  </details>`;
}

function syncByMo(list) {
  if (!list.length) return '<div class="card"><p class="muted">Không có cụm / SP nào đang có hàng về. Bấm “Hiện cả chưa về / đã xong” để xem toàn bộ.</p></div>';
  const mos = new Map();
  for (const p of list) {
    if (!mos.has(p.moNo)) mos.set(p.moNo, { moNo: p.moNo, due: p.due, lines: new Map() });
    const mo = mos.get(p.moNo);
    const key = p.detailId || p.product;
    if (!mo.lines.has(key)) mo.lines.set(key, { lsxStt: p.lsxStt, product: p.product, due: p.due, items: [] });
    mo.lines.get(key).items.push(p);
  }
  return [...mos.values()].map((mo) => `<div class="sync-mo">
    <div class="row gap sync-mo-h"><b class="grow">LSX ${esc(mo.moNo)}</b>${mo.due ? `<span class="small muted">hạn ${esc(fmtDate(mo.due))}</span>` : ''}</div>
    ${[...mo.lines.values()].map((ln) => {
      ln.items.sort((a, b) => SYNC_RANK[a.status] - SYNC_RANK[b.status] || b.gap - a.gap);
      return `<div class="card sync-line">
        <div class="row gap"><span class="grow"><span class="sec-label">${ln.lsxStt ? `Dòng ${esc(ln.lsxStt)}` : 'Sản phẩm'}</span> <b>${esc(ln.product)}</b></span>
          ${ln.due && ln.due !== mo.due ? `<span class="small muted">hạn ${esc(fmtDate(ln.due))}</span>` : ''}</div>
        ${ln.items.map(syncParent).join('')}
      </div>`;
    }).join('')}
  </div>`).join('');
}

function syncChase(list, teams) {
  const by = new Map();
  for (const p of list) {
    if (p.status !== 'block' && p.status !== 'skew') continue;
    for (const k of p.kids) {
      for (const w of k.where) {
        if (!by.has(w.team)) by.set(w.team, { team: w.team, name: w.teamName, qty: 0, items: [] });
        const g = by.get(w.team);
        g.qty += w.qty;
        g.items.push({ p, k, w });
      }
    }
  }
  const order = teams.map((x) => x.code);
  const groups = [...by.values()].sort((a, b) => (order.indexOf(a.team) + 1 || 99) - (order.indexOf(b.team) + 1 || 99));
  const chips = `<div class="chips" role="group" aria-label="Lọc tổ">
    <button class="fchip" data-chase-team="" aria-pressed="${!syncState.team}">Tất cả tổ</button>
    ${groups.map((g) => `<button class="fchip" data-chase-team="${esc(g.team)}" aria-pressed="${syncState.team === g.team}">${esc(g.name.replace(/^Tổ /, ''))} <small>${g.items.length}</small></button>`).join('')}
  </div>`;
  const shown = groups.filter((g) => !syncState.team || g.team === syncState.team);
  if (!shown.length) return `${chips}<div class="card"><p class="muted">Không có gì cần dí – các cụm / SP đang có hàng đều đủ bộ.</p></div>`;
  return chips + shown.map((g) => {
    g.items.sort((a, b) => SYNC_RANK[a.p.status] - SYNC_RANK[b.p.status] || (a.p.due || '9999').localeCompare(b.p.due || '9999') || b.w.qty - a.w.qty);
    return `<div class="card">
      <h2>${esc(g.name)} <span class="small muted">· ${g.items.length} việc · ${fmtQ(g.qty)} cái</span></h2>
      <ul class="list">${g.items.map(({ p, k, w }) => `<li><button class="item" data-open="${esc(`${k.ref}-${w.team}`)}">
        <div class="row gap">${stBadge(p.status)}${lvTag(k.level)}<b class="grow">${esc(k.name)}</b><span class="tl-q">dí ${fmtQ(w.qty)}</span></div>
        <div class="small">${esc(whereText(w, k.level))}</div>
        <div class="small muted">→ cho ${esc(LV_NAME[p.level] || '')} <b>${esc(p.name)}</b> (${esc(p.consumer.teamName)}${p.status === 'block' ? ' đang chờ' : `, còn ${fmt(p.ready)} bộ`})</div>
        <div class="small muted">LSX ${esc(p.moNo)}${p.lsxStt ? ` · dòng ${esc(p.lsxStt)}` : ''} · ${esc(p.product)}${p.due ? ` · hạn ${esc(fmtDate(p.due))}` : ''}</div>
      </button></li>`).join('')}</ul>
    </div>`;
  }).join('');
}

async function showSync(reload) {
  show('v-sync');
  const v = $('#v-sync');
  if (!syncState.data || reload) {
    loading(v);
    try { syncState.data = await api(`/api/sync${syncState.all ? '?all=1' : ''}`); } catch (e) { if (e.status !== 401) v.innerHTML = failBox(e); return; }
  }
  const d = syncState.data;
  const cur = d[syncState.view];
  const mos = [...new Set(cur.parents.map((p) => p.moNo))];
  if (syncState.mo && !mos.includes(syncState.mo)) syncState.mo = '';
  const list = cur.parents.filter((p) => !syncState.mo || p.moNo === syncState.mo);
  const n = (s) => list.filter((p) => p.status === s).length;
  const readySum = list.reduce((s, p) => s + (p.status === 'done' ? 0 : p.ready), 0);
  const m3 = list.reduce((s, p) => s + (p.status === 'done' ? 0 : p.extraM3), 0);
  const unit = syncState.view === 'lr' ? 'cụm' : 'SP';
  v.innerHTML = `<div class="row gap"><h1 class="page-title grow">Đồng bộ sản xuất</h1><button class="btn sm" id="sync-reload">Tải lại</button></div>
    <div class="seg two" role="group" aria-label="Điểm đồng bộ">
      ${Object.entries(SYNC_VIEW).map(([k, [name, sub]]) => `<button data-sync-view="${k}" aria-pressed="${syncState.view === k}">${name}${d[k].counts.block ? ` <span class="badge bad">${d[k].counts.block}</span>` : ''}<small>${sub}</small></button>`).join('')}
    </div>
    <div class="tiles sync-tiles">
      <div class="tile t-bad"><b>${fmt(n('block'))}</b><span>${unit} nghẽn</span></div>
      <div class="tile t-warn"><b>${fmt(n('skew'))}</b><span>${unit} lệch bộ</span></div>
      <div class="tile"><b>${fmt(readySum)}</b><span>bộ ráp được ngay</span></div>
      <div class="tile"><b>${fmt3(m3)}</b><span>m³ chờ lệch bộ</span></div>
    </div>
    <div class="seg two" role="group" aria-label="Cách xem">
      <button data-sync-mode="mo" aria-pressed="${syncState.mode === 'mo'}">Theo LSX / SP</button>
      <button data-sync-mode="chase" aria-pressed="${syncState.mode === 'chase'}">Cần dí theo tổ</button>
    </div>
    ${mos.length > 1 ? `<div class="chips" role="group" aria-label="Lọc LSX">
      <button class="fchip" data-sync-mo="" aria-pressed="${!syncState.mo}">Tất cả LSX</button>
      ${mos.map((mo) => { const b = cur.parents.filter((p) => p.moNo === mo && p.status === 'block').length; return `<button class="fchip" data-sync-mo="${esc(mo)}" aria-pressed="${syncState.mo === mo}">${esc(mo)}${b ? ` <small class="neg">${b} nghẽn</small>` : ''}</button>`; }).join('')}
    </div>` : ''}
    ${syncState.mode === 'chase' ? syncChase(list, d.teams || []) : syncByMo(list)}
    <label class="ack small"><input type="checkbox" id="sync-all" ${syncState.all ? 'checked' : ''}> Hiện cả ${unit} chưa về / đã xong</label>
    <p class="small muted"><b>Nghẽn</b>: tổ ${syncState.view === 'lr' ? 'Lắp ráp' : 'sau'} đã dùng hết bộ đủ, còn hàng về nhưng thiếu thành phần khác nên không ráp tiếp được. <b>Lệch bộ</b>: vẫn còn bộ để ráp nhưng các thành phần về không đều.
      Bộ của 1 thành phần = SL đã xong công đoạn cuối ÷ SL cần cho 1 ${unit}; đủ bộ = thành phần ít bộ nhất. “Thiếu … để cân bộ” = phần còn thiếu để bằng thành phần về nhiều nhất (không vượt SL đơn),
      chia theo nơi hàng đang nằm, gần xong trước. Số liệu theo SL thống kê đã nhập (suy diễn như Trên chuyền) – tổ chưa nhập SL thì app sẽ hiểu là còn thiếu.</p>`;
  $('#sync-reload', v).addEventListener('click', () => showSync(true));
  $$('[data-sync-view]', v).forEach((b) => b.addEventListener('click', () => { syncState.view = b.dataset.syncView; syncState.focus = ''; store.set('syncView', syncState.view); showSync(); }));
  $$('[data-sync-mode]', v).forEach((b) => b.addEventListener('click', () => { syncState.mode = b.dataset.syncMode; store.set('syncMode', syncState.mode); showSync(); }));
  $$('[data-sync-mo]', v).forEach((b) => b.addEventListener('click', () => { syncState.mo = b.dataset.syncMo; showSync(); }));
  $$('[data-chase-team]', v).forEach((b) => b.addEventListener('click', () => { syncState.team = b.dataset.chaseTeam; store.set('syncTeam', syncState.team); showSync(); }));
  $$('[data-sync-cum]', v).forEach((b) => b.addEventListener('click', () => {
    Object.assign(syncState, { view: 'lr', mode: 'mo', mo: b.dataset.mo, focus: b.dataset.syncCum });
    showSync();
    $(`details[data-ref="${CSS.escape(b.dataset.syncCum)}"]`, v)?.scrollIntoView({ block: 'start' });
  }));
  $('#sync-all', v).addEventListener('change', (e) => { syncState.all = e.target.checked; showSync(true); });
  $$('[data-open]', v).forEach((b) => b.addEventListener('click', () => go(b.dataset.open, false)));
}

/* ---------------- Thêm ---------------- */

function showMore() {
  show('v-more');
  const u = state.user;
  const names = (codes) => (codes || []).join(', ') || '—';
  $('#v-more').innerHTML = `<h1 class="page-title">Thêm</h1>
    <div class="card">
      <p class="title" style="font-size:18px">${esc(u.name)}</p>
      <div class="muted">${esc(u.email)}</div>
      <dl class="kv">
        <dt>Vai trò</dt><dd>${esc(u.role || '—')}</dd>
        <dt>Nhập SL tổ</dt><dd>${esc(u.admin ? 'tất cả' : names(u.statTeams))}</dd>
        <dt>Tổ trưởng</dt><dd>${esc(u.admin ? 'tất cả (quản lý)' : names(u.leadTeams))}</dd>
      </dl>
    </div>
    <div class="card">
      <h2>Giao diện</h2>
      <div class="seg" role="group" aria-label="Giao diện sáng tối" id="theme-seg">
        ${THEMES.map(([k, n]) => `<button type="button" data-theme-set="${k}" aria-pressed="${store.get('theme', 'auto') === k}">${n}</button>`).join('')}
      </div>
      <p class="small muted">"Theo máy" tự đổi sáng/tối theo cài đặt của điện thoại.</p>
    </div>
    <div class="card menu">
      <button class="item" data-go-tab="sync">Đồng bộ sản xuất<span class="small muted">Chi tiết → Lắp ráp, cụm → Đóng gói: thiếu gì, dí tổ nào</span></button>
      ${canTransfer() ? '<button class="item" data-go-tab="transfer">Chuyển chi tiết giữa LSX<span class="small muted">Cùng BOM, có nhật ký</span></button>' : ''}
      <button class="item" data-go-tab="log">Nhật ký thống kê<span class="small muted">Dòng thời gian nhập SL, giao nhận</span></button>
      <button class="item" data-go-tab="work">Pallet bị trả lại / việc của tôi</button>
      ${installEvt ? '<button class="item" id="more-install">Cài app vào điện thoại</button>' : ''}
      <button class="item danger" id="more-logout">Đăng xuất</button>
    </div>`;
  $$('[data-theme-set]', $('#v-more')).forEach((b) => b.addEventListener('click', () => {
    setTheme(b.dataset.themeSet);
    $$('[data-theme-set]', $('#v-more')).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  $$('[data-go-tab]', $('#v-more')).forEach((b) => b.addEventListener('click', () => goTab(b.dataset.goTab)));
  $('#more-install')?.addEventListener('click', () => $('#btn-install').click());
  $('#more-logout').addEventListener('click', logout);
}

/* ---------------- Chuyển LSX ---------------- */

async function showTransfer() {
  show('v-transfer');
  const v = $('#v-transfer');
  const ref = new URLSearchParams(location.search).get('ref') || '';
  if (!canTransfer()) { v.innerHTML = '<div class="card"><p class="muted">Chỉ thống kê hoặc quản lý được chuyển LSX.</p></div>'; return; }
  const head = `<h1 class="page-title">Chuyển chi tiết giữa LSX</h1>
    <form class="card row gap" id="tr-find" autocomplete="off">
      <input id="tr-ref" class="grow" value="${esc(ref)}" placeholder="Mã chi tiết: LSX-…-W002 (hoặc quét mã phiếu)" aria-label="Mã chi tiết">
      <button class="btn" type="submit">Tìm</button>
    </form>`;
  if (!ref) {
    v.innerHTML = `${head}<p class="small muted">Chỉ chuyển được sang LSX có cùng BOM (cùng chi tiết, cùng routing). Hệ thống ghi −SL ở LSX nguồn và +SL ở LSX đích cho từng công đoạn; sản lượng ngày không bị tính thêm. Muốn hoàn tác: chuyển ngược lại.</p><div id="tr-hist"></div>`;
    bindFind(v);
    try {
      const h = await api('/api/transfer');
      $('#tr-hist', v).innerHTML = h.history === null ? '<p class="notice small">Sheet chưa có tab "Transfer".</p>' : historyCard(h.history);
    } catch { /* bỏ qua */ }
    return;
  }
  loading(v);
  let d;
  try { d = await api(`/api/transfer?ref=${encodeURIComponent(ref.replace(/-(T-)?(SC|TC|LR|DM|DG)$/i, ''))}`); } catch (e) {
    if (e.status === 401) return;
    v.innerHTML = head + failBox(e); bindFind(v); return;
  }
  const p = d.part;
  const lastLogged = [...p.steps].reverse().find((s) => s.logged > 0);
  v.innerHTML = `${head}
    <div class="card">
      <div class="sec-label">Từ LSX</div>
      <p class="title" style="font-size:18px">${esc(p.name)}</p>
      <div class="muted">${esc(p.moNo)}${p.lsxStt ? ` · dòng ${esc(p.lsxStt)}` : ''} · ${esc(p.product)}</div>
      <div class="code">${esc(p.ref)}</div>
      <div class="route">${p.steps.map((s) => `<span class="chip"><b>${s.no}. ${esc(s.stage)}</b> ${fmt(s.logged)}/${fmt(s.required)}</span>`).join('')}</div>
    </div>
    ${!d.allowed ? '<div class="card"><p class="notice">Giai đoạn này chỉ chuyển được chi tiết (không chuyển cụm/SP).</p></div>'
    : !d.candidates.length ? '<div class="card"><p class="muted">Không có LSX nào khác dùng cùng BOM chi tiết này.</p></div>'
    : `<div class="card" id="tr-form">
      <div class="sec-label">Sang LSX (cùng BOM)</div>
      <div class="list">${d.candidates.map((c, i) => `<label class="opt"><input type="radio" name="tr-to" value="${esc(c.ref)}" ${i === 0 ? 'checked' : ''}>
        <span><b>${esc(c.moNo)}</b>${c.lsxStt ? ` · dòng ${esc(c.lsxStt)}` : ''} · ${esc(c.product)}
        <span class="small muted" style="display:block">${c.steps.map((s) => `${esc(s.stage)} ${fmt(s.logged)}/${fmt(s.required)}`).join(' · ')}</span></span></label>`).join('')}</div>
      <div class="grid2">
        <label class="field">Đến công đoạn<select id="tr-upto">${p.steps.map((s) => `<option value="${s.no}" ${s === lastLogged ? 'selected' : ''}>${s.no}. ${esc(s.stage)} (đã ghi ${fmt(s.logged)})</option>`).join('')}</select></label>
        <label class="field">SL chuyển<input type="number" id="tr-qty" inputmode="numeric" min="1" step="1"></label>
      </div>
      <label class="field" style="margin-top:8px">Lý do<input id="tr-reason" maxlength="200" placeholder="VD: ưu tiên giao LSX 02/1826"></label>
      <p class="small muted">Chuyển SL ở mọi công đoạn từ 1 đến công đoạn đã chọn.</p>
      <p id="tr-msg" class="msg" role="alert"></p>
      <button class="btn primary big" id="tr-go">Chuyển</button>
    </div>`}`;
  bindFind(v);
  $('#tr-go', v)?.addEventListener('click', () => doTransfer(v, p, false));
}

function bindFind(v) {
  $('#tr-find', v).addEventListener('submit', (e) => {
    e.preventDefault();
    const ref = extractCode($('#tr-ref', v).value).trim();
    if (ref) goTab('transfer', `&ref=${encodeURIComponent(ref)}`);
  });
}

function historyCard(rows) {
  if (!rows.length) return '<div class="card"><h2>Lịch sử chuyển</h2><p class="muted small">Chưa có.</p></div>';
  return `<div class="card"><h2>Lịch sử chuyển</h2><ul class="list">${rows.map((x) => `<li>
    <div><b>${fmt(x.qty)}</b> · ${esc(x.from_part_ref)} → ${esc(x.to_part_ref)}</div>
    <div class="small muted">Đến CĐ ${esc(x.up_to_step)} · ${esc(x.reason)} · ${esc(x.created_by)} · ${esc(x.created_at)}</div></li>`).join('')}</ul></div>`;
}

async function doTransfer(v, p, confirm) {
  const msg = $('#tr-msg', v);
  msg.textContent = '';
  const to = $('input[name="tr-to"]:checked', v)?.value;
  const body = { from: p.ref, to, qty: Number($('#tr-qty', v).value), up_to: Number($('#tr-upto', v).value), reason: $('#tr-reason', v).value, confirm };
  if (!to) { msg.textContent = 'Chọn LSX đích'; return; }
  if (!Number.isInteger(body.qty) || body.qty < 1) { msg.textContent = 'Nhập SL chuyển'; return; }
  if (body.reason.trim().length < 3) { msg.textContent = 'Nhập lý do'; return; }
  if (!confirm && !await ask('Chuyển LSX?', `<p>Chuyển <b>${fmt(body.qty)}</b> ${esc(p.name)} từ <b>${esc(p.moNo)}</b> sang <b>${esc(to)}</b>, công đoạn 1 → ${body.up_to}.</p>`, 'Chuyển')) return;
  const btn = $('#tr-go', v);
  btn.disabled = true;
  try {
    const r = await api('/api/transfer', { method: 'POST', body });
    if (r.status === 409) {
      btn.disabled = false;
      if (await ask('Kiểm tra lại', `<ul>${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul><p>Vẫn chuyển?</p>`, 'Vẫn chuyển')) return doTransfer(v, p, true);
      return;
    }
    toast(r.message);
    showTransfer();
  } catch (e) {
    btn.disabled = false;
    if (e.status !== 401) msg.textContent = e.message;
  }
}
