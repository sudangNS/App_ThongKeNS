'use strict';
/* Các tab: Việc của tôi (giao nhận) · Trên chuyền · Sản lượng · Thêm · Chuyển LSX.
   Dùng chung tiện ích trong app.js ($, esc, fmt, api, ask, toast, show, goTab, …). */

const fmt3 = (n) => (Number(n) || 0).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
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

/* ----- Xác nhận (tổ trưởng) / duyệt (KT, QĐ) dòng sản lượng ----- */

/** 1 dòng SL trong danh sách xác nhận / duyệt. opts: { pick, reject, edit } */
function rvLine(x, opts = {}) {
  return `<li class="rv-line">
    ${opts.pick ? `<input type="checkbox" class="rv-ck" data-id="${esc(x.id)}" aria-label="Chọn dòng">` : ''}
    <div class="grow">
      <div class="row gap"><b class="grow">${x.stepNo}. ${esc(x.stage)}${x.count ? ' <span class="badge">tính SL</span>' : ''}</b>
        <b class="rv-q">${fmt(x.qty)}</b>${x.ng ? `<span class="small" style="color:var(--bad)">NG ${fmt(x.ng)}</span>` : ''}</div>
      <div class="small muted">Pallet ${esc(x.pallet || '–')} · ngày làm ${esc(fmtDate(x.date))}${x.worker ? ` · CN: ${esc(x.worker)}` : ''} · TK: ${esc(x.by)} ${esc(String(x.at).slice(11, 16))}</div>
      ${x.confirmedBy ? `<div class="small muted">XN: ${esc(x.confirmedBy)} · ${esc(x.confirmedAt)}</div>` : ''}
      ${x.note ? `<div class="small muted">“${esc(x.note)}”</div>` : ''}
      ${x.updatedBy ? `<div class="small rv-edited">Đã sửa: ${esc(x.updatedBy)} · ${esc(x.updatedAt)}${x.editNote ? ` · ${esc(x.editNote)}` : ''}</div>` : ''}
      ${x.reviewNote ? `<div class="notice small">Trả về: ${esc(x.reviewNote)}</div>` : ''}
    </div>
    <div class="rv-act">
      <button class="btn sm" data-open="${esc(x.code)}" title="Mở chi tiết">Mở</button>
      ${opts.edit ? `<button class="btn sm" data-rv-edit="${esc(x.id)}">Sửa</button>` : ''}
      ${opts.reject ? `<button class="btn sm danger" data-reject="${esc(x.id)}">Trả về</button>` : ''}
    </div>
  </li>`;
}

/** Nhóm dòng theo khoá, giữ thứ tự xuất hiện. */
function groupBy(list, key) {
  const m = new Map();
  for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return [...m.entries()];
}

function rvGroups(list, key, head, opts = {}) {
  return groupBy(list, key).map(([k, xs]) => `<div class="rv-grp">
    <label class="rv-gh">${opts.pick ? `<input type="checkbox" class="rv-gck" data-grp="${esc(k)}" aria-label="Chọn cả nhóm">` : ''}<span class="grow">${head(xs)}</span><span class="badge">${xs.length}</span></label>
    <ul class="list" data-grp-list="${esc(k)}">${xs.map((x) => rvLine(x, opts)).join('')}</ul>
  </div>`).join('');
}

const sumQ = (xs) => xs.reduce((a, x) => a + x.qty, 0);
const sumCount = (xs) => xs.filter((x) => x.count).reduce((a, x) => a + x.qty, 0);
const sumM3 = (xs) => xs.filter((x) => x.count).reduce((a, x) => a + x.m3, 0);

/* ---------------- Việc của tôi: xác nhận SL (tổ trưởng / tổ phó) ---------------- */

function reviewCards(rv) {
  const out = [];
  if (rv.canApprove) {
    const n = rv.counts?.approve || 0;
    out.push(`<button class="card item rv-link${n ? ' attn' : ''}" data-go-tab="approve">
      <b>Duyệt sản lượng → đo lường OEE</b> <span class="badge${n ? ' warn' : ' off'}">${fmt(n)} ngày chờ duyệt</span>
      <span class="small muted">Màn hình riêng của kỹ thuật / quản đốc</span></button>`);
  }
  if (isLead()) {
    const list = rv.pending;
    out.push(`<div class="card${list.length ? ' attn' : ''}" data-rv="confirm">
      <h2>Chờ tổ trưởng xác nhận SL <span class="badge${list.length ? '' : ' off'}">${list.length}</span></h2>
      ${list.length ? `<p class="small muted">Thống kê đã nhập, chưa tính vào sản lượng. Kiểm tra với phiếu pallet rồi xác nhận; sai thì <b>Trả về</b> kèm lý do để thống kê sửa.</p>
        <div class="rv-bar"><label><input type="checkbox" class="rv-all"> Chọn tất cả</label><span class="grow"></span>
          <button class="btn sm primary" data-rv-do="confirm" disabled>Xác nhận <span class="rv-n">0</span> dòng</button></div>
        ${rvGroups(list, (x) => `${x.team}|${x.pallet_id}|${x.partRef}`,
          (xs) => `${lvTag(xs[0].level)} <b>${esc(xs[0].partName)}</b> · Pallet ${esc(xs[0].pallet || '–')}<div class="small muted">${esc(xs[0].teamName)} · ${esc(xs[0].moNo)}${xs[0].lsxStt ? ` · dòng ${esc(xs[0].lsxStt)}` : ''} · ${esc(xs[0].product)}</div>`,
          { pick: true, reject: true })}
        ${rv.pendingMore ? `<p class="small muted">… và ${fmt(rv.pendingMore)} dòng khác.</p>` : ''}`
        : '<p class="muted small">Không có dòng nào chờ bạn xác nhận.</p>'}
    </div>`);
  }
  if (rv.own?.length) {
    const back = rv.own.filter((x) => x.reviewNote).length;
    out.push(`<details class="card${back ? ' attn' : ''}" ${back ? 'open' : ''}>
      <summary><span class="grow">SL tổ tôi đã nhập, chờ tổ trưởng xác nhận${back ? ` · <b>${back} bị trả về</b>` : ''}</span><span class="badge">${rv.own.length}</span></summary>
      <p class="small muted">Còn sửa / xoá được: bấm <b>Mở</b> → Nhật ký nhập SL.</p>
      ${rvGroups(rv.own, (x) => `${x.team}|${x.pallet_id}|${x.partRef}`, (xs) => `<b>${esc(xs[0].partName)}</b> · Pallet ${esc(xs[0].pallet || '–')} <span class="small muted">· ${esc(xs[0].teamName)}</span>`)}
    </details>`);
  }
  return out.join('');
}

/** Gắn chọn dòng / chọn nhóm / nút xác nhận-duyệt / trả về / sửa. `after(r)` chạy với kết quả /api/review. */
function bindReview(v, after, rows = []) {
  for (const card of $$('[data-rv]', v)) {
    const action = card.dataset.rv;
    const btn = $('[data-rv-do]', card);
    const sync = () => {
      const n = $$('.rv-ck:checked', card).length;
      if (btn) { btn.disabled = !n; $('.rv-n', btn).textContent = n; }
      $$('.rv-gck', card).forEach((g) => {
        const cks = $$('.rv-ck', $(`[data-grp-list="${CSS.escape(g.dataset.grp)}"]`, card));
        g.checked = cks.length > 0 && cks.every((c) => c.checked);
        g.indeterminate = !g.checked && cks.some((c) => c.checked);
      });
      const all = $('.rv-all', card);
      if (all) { const c = $$('.rv-ck', card); all.checked = c.length > 0 && c.every((x) => x.checked); }
    };
    $$('.rv-ck', card).forEach((c) => c.addEventListener('change', sync));
    $$('.rv-gck', card).forEach((g) => g.addEventListener('change', () => {
      $$('.rv-ck', $(`[data-grp-list="${CSS.escape(g.dataset.grp)}"]`, card)).forEach((c) => { c.checked = g.checked; });
      sync();
    }));
    $('.rv-all', card)?.addEventListener('change', (e) => { $$('.rv-ck', card).forEach((c) => { c.checked = e.target.checked; }); sync(); });
    btn?.addEventListener('click', async () => {
      const ids = $$('.rv-ck:checked', card).map((c) => c.dataset.id);
      if (!ids.length) return;
      const verb = action === 'confirm' ? 'Xác nhận' : 'Duyệt';
      const note = action === 'confirm'
        ? 'Sau khi xác nhận, SL được tính vào sản lượng tổ; thống kê không sửa/xoá được nữa (chỉ kỹ thuật).'
        : 'Duyệt = xác nhận số liệu chuyển sang chương trình đo lường OEE.';
      if (!await ask(`${verb} ${ids.length} dòng?`, `<p class="small muted">${note}</p>`, verb)) return;
      reviewPost({ action, ids }, after);
    });
  }
  $$('[data-reject]', v).forEach((b) => b.addEventListener('click', async () => {
    const ok = await ask('Trả về cho thống kê', `<p class="small muted">Thống kê thấy lý do này trên dòng SL để sửa lại.</p>
      <label class="field">Lý do (bắt buộc)<input id="rv-reason" maxlength="200" placeholder="VD: phiếu ghi 80, không phải 100"></label>`, 'Trả về');
    if (!ok) return;
    const reason = $('#rv-reason')?.value.trim() || '';
    if (reason.length < 3) return toast('Cần nhập lý do trả về', true);
    reviewPost({ action: 'reject', ids: [b.dataset.reject], reason }, after);
  }));
  $$('[data-go-tab]', v).forEach((b) => b.addEventListener('click', () => goTab(b.dataset.goTab)));
}

async function reviewPost(body, after) {
  try {
    const r = await api('/api/review', { method: 'POST', body });
    toast(r.message);
    after(r);
  } catch (e) { if (e.status !== 401) toast(e.message, true); }
}

async function showWork(data, rv) {
  show('v-work');
  const v = $('#v-work');
  if (!data || !rv) {
    loading(v);
    try {
      [data, rv] = await Promise.all([data || api('/api/handover'), rv || api('/api/review')]);
    } catch (e) { if (e.status !== 401) v.innerHTML = failBox(e); return; }
  }
  setBadge({ inbox: data.inboxCount, ...(rv.counts || {}) });
  const sec = (title, list, opts, empty) => `<div class="card${opts.attn && list.length ? ' attn' : ''}">
    <h2>${title} <span class="badge${list.length ? '' : ' off'}">${list.length}</span></h2>
    ${list.length ? `<ul class="list">${list.map((f) => palletItem(f, opts)).join('')}</ul>` : `<p class="muted small">${empty}</p>`}</div>`;
  const u = state.user;
  const parts = [reviewCards(rv)];
  if (isLead()) {
    parts.push(sec('Cần nhận', data.inbox, { receive: true, attn: true }, 'Không có pallet nào chờ tổ bạn nhận.'));
    parts.push(sec('Cần giao', data.toDeliver, { deliver: true }, 'Chưa có pallet nào xong công đoạn ra tổ.'));
    parts.push(sec('Đã giao, chờ tổ sau nhận', data.sent, {}, 'Không có.'));
  }
  if (data.returned.length) parts.push(sec('Bị trả lại', data.returned, {}, ''));
  if (u.statTeams?.length && !u.admin) parts.push(sec('Pallet đang mở của tổ', data.open, {}, 'Không có pallet đang mở.'));
  if (!parts.some(Boolean)) parts.push('<div class="card"><p class="muted">Bạn không phụ trách tổ nào. Quyền tổ trưởng/thống kê cấp trong tab <b>To</b> của Sheet.</p></div>');
  v.innerHTML = `<h1 class="page-title">Việc của tôi</h1>${parts.join('')}`;
  bindHandover(v, (r) => showWork(r));
  bindReview(v, (r) => showWork(null, r));
}

/* ---------------- Duyệt sản lượng (kỹ thuật / quản đốc) → chuyển sang đo lường OEE ----------------
   Duyệt theo TỔNG NGÀY (tách theo tổ để đối chiếu), không duyệt từng dòng. Tổng sai → "Mở các dòng":
   mở TRANG RIÊNG của ngày đó (?tab=approve&date=…) – trang danh sách giữ nguyên, Quay lại về đúng chỗ cũ.
   Kỹ thuật sửa trực tiếp (bắt buộc lý do, ghi tab Pallet Log History); KT / QĐ trả về cho thống kê. */

const apvState = { team: '' };

/** Bảng tổng 1 ngày, tách theo tổ. */
function apvTable(d) {
  return `<table class="apv-tbl">
      <thead><tr><th>Tổ</th><th>Dòng</th><th>SL tính tổ</th><th>m³</th></tr></thead>
      <tbody>${d.teams.map((x) => `<tr><td>${esc(x.teamName)}${x.edited ? ' <span class="rv-edited small">• sửa</span>' : ''}</td><td>${fmt(x.lines)}</td><td>${fmt(x.qtyCount)}</td><td>${fmt3(x.m3)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Tổng ngày</td><td>${fmt(d.lines)}</td><td>${fmt(d.qtyCount)}</td><td>${fmt3(d.m3)}</td></tr></tfoot>
    </table>`;
}

function apvDay(d) {
  return `<section class="apv-day" data-day="${esc(d.date)}">
    <header><b class="grow">${esc(fmtDate(d.date))}</b>
      <span class="small muted">${fmt(d.lines)} dòng${d.edited ? ` · <span class="rv-edited">${fmt(d.edited)} dòng đã sửa</span>` : ''}</span></header>
    ${apvTable(d)}
    <div class="apv-foot">
      <button class="btn primary" data-apv-ok="${esc(d.date)}">Duyệt tổng ngày ${esc(fmtDate(d.date).slice(0, 5))}</button>
      <button class="btn" data-apv-open="${esc(d.date)}">Tổng sai? Mở các dòng →</button>
    </div>
  </section>`;
}

/** 1 dòng SL khi mở ngày: đủ thông tin để đối chiếu phiếu – chi tiết / cụm / SP / LSX, tổng công đoạn trước → sau dòng này. */
function apvLine(x, rv) {
  const over = x.required && x.after > x.required;
  const lvl = String(x.level || '').toUpperCase();
  return `<li class="apv-line">
    <div class="row gap">${lvTag(x.level)}<b class="grow">${esc(x.partName)}</b>
      <span class="apv-q"><b>${fmt(x.qty)}</b>${x.ng ? ` <span class="small" style="color:var(--bad)">NG ${fmt(x.ng)}</span>` : ''}</span></div>
    <dl class="apv-kv small">
      ${lvl === 'CT' ? `<dt>Cụm</dt><dd>${x.cumName ? esc(x.cumName) : '<span class="muted">Chi tiết rời</span>'}</dd>` : ''}
      ${lvl === 'SP' ? '' : `<dt>Sản phẩm</dt><dd>${esc(x.product || '–')}</dd>`}
      <dt>Lệnh SX</dt><dd>${esc(x.moNo)}${x.lsxStt ? ` · dòng ${esc(x.lsxStt)}` : ''}</dd>
      <dt>Công đoạn</dt><dd>${x.stepNo}. ${esc(x.stage)}${x.count ? ' <span class="badge">tính SL</span>' : ''} · Pallet ${esc(x.pallet || '–')}</dd>
      <dt>Tổng CĐ</dt><dd class="apv-tot${over ? ' over' : ''}">trước <b>${fmt(x.before)}</b> → sau <b>${fmt(x.after)}</b>${x.required ? ` <span class="muted">/ cần ${fmt(x.required)}</span>` : ''}${over ? ' <span class="badge warn">vượt SL cần</span>' : ''}</dd>
      <dt>Người nhập</dt><dd>${esc(x.by)} · ${esc(x.at)}${x.worker ? ` · CN: ${esc(x.worker)}` : ''}</dd>
      ${x.confirmedBy ? `<dt>Xác nhận</dt><dd>${esc(x.confirmedBy)} · ${esc(x.confirmedAt)}</dd>` : ''}
      ${x.note ? `<dt>Ghi chú</dt><dd>“${esc(x.note)}”</dd>` : ''}
      ${x.updatedBy ? `<dt class="rv-edited">Đã sửa</dt><dd class="rv-edited">${esc(x.updatedBy)} · ${esc(x.updatedAt)}${x.editNote ? ` · ${esc(x.editNote)}` : ''}</dd>` : ''}
    </dl>
    <div class="row gap wrap apv-act">
      <button class="btn sm" data-open="${esc(x.code)}">Mở chi tiết</button>
      ${rv.canEdit ? `<button class="btn sm" data-rv-edit="${esc(x.id)}">Sửa</button>` : ''}
      <button class="btn sm danger" data-reject="${esc(x.id)}">Trả về</button>
    </div>
  </li>`;
}

async function showApprove(rv) {
  show('v-approve');
  const v = $('#v-approve');
  if (!state.user?.approver) {
    v.innerHTML = `<div class="page-head">${backBtn('work')}<h1 class="page-title grow">Duyệt sản lượng</h1></div><div class="card"><p class="muted">Chỉ kỹ thuật hoặc quản đốc được duyệt sản lượng.</p></div>`;
    return;
  }
  const date = new URLSearchParams(location.search).get('date') || '';
  if (!rv) {
    loading(v);
    try { rv = await api(`/api/review${date ? `?date=${encodeURIComponent(date)}` : ''}`); } catch (e) { if (e.status !== 401) v.innerHTML = failBox(e); return; }
  }
  setBadge(rv.counts || {});
  if (date) return renderApproveDay(v, rv, date);
  const days = rv.days || [];
  const tot = days.reduce((a, d) => ({ lines: a.lines + d.lines, q: a.q + d.qtyCount, m3: a.m3 + d.m3 }), { lines: 0, q: 0, m3: 0 });
  v.innerHTML = `<div class="page-head">${backBtn('work')}<h1 class="page-title grow">Duyệt sản lượng · ${esc(state.user.factory || '')}</h1><button class="btn sm" id="apv-reload">Tải lại</button></div>
    <p class="small muted">Số tổ trưởng đã xác nhận, tổng hợp theo ngày làm. <b>Duyệt</b> = xác nhận số liệu của ngày chuyển sang chương trình đo lường OEE.
      Tổng sai thì mở các dòng của ngày đó để kiểm tra${state.user.tech ? ' và sửa' : ''}.</p>
    <div class="tiles">
      <div class="tile"><b>${fmt(days.length)}</b><span>ngày chờ duyệt</span></div>
      <div class="tile"><b>${fmt(tot.lines)}</b><span>dòng</span></div>
      <div class="tile"><b>${fmt(tot.q)}</b><span>SL tính tổ</span></div>
      <div class="tile"><b>${fmt3(tot.m3)}</b><span>m³</span></div>
    </div>
    ${days.length ? days.map(apvDay).join('') : '<div class="card"><p class="muted">Không có ngày nào chờ duyệt.</p></div>'}`;
  $('#apv-reload', v).addEventListener('click', () => showApprove());
  $$('[data-apv-open]', v).forEach((b) => b.addEventListener('click', () => {
    apvState.team = '';
    goTab('approve', `&date=${encodeURIComponent(b.dataset.apvOpen)}`);
  }));
  bindApproveDay(v, days, false);
}

/** Trang riêng của 1 ngày: tổng theo tổ + từng dòng (lọc theo tổ), sửa / trả về / duyệt ngay tại đây. */
function renderApproveDay(v, rv, date) {
  const d = (rv.days || []).find((x) => x.date === date);
  const head = `<div class="page-head">${backBtn('approve', 'Danh sách ngày')}<h1 class="page-title grow">Ngày ${esc(fmtDate(date))}</h1><button class="btn sm" id="apv-reload">Tải lại</button></div>`;
  if (!d) {
    v.innerHTML = `${head}<div class="card"><p class="muted">Ngày ${esc(fmtDate(date))} không còn dòng nào chờ duyệt (đã duyệt hoặc đã trả về hết).</p></div>`;
    $('#apv-reload', v).addEventListener('click', () => showApprove());
    return;
  }
  const lines = rv.confirmed || [];
  const groups = groupBy(lines, (x) => x.team);
  if (apvState.team && !groups.some(([k]) => k === apvState.team)) apvState.team = '';
  v.innerHTML = `${head}
    <div class="card apv-day apv-one">
      <header><b class="grow">Tổng ngày ${esc(fmtDate(d.date))}</b>
        <span class="small muted">${fmt(d.lines)} dòng${d.edited ? ` · <span class="rv-edited">${fmt(d.edited)} dòng đã sửa</span>` : ''}</span></header>
      ${apvTable(d)}
      <div class="apv-foot"><button class="btn primary grow" data-apv-ok="${esc(d.date)}">Duyệt tổng ngày ${esc(fmtDate(d.date).slice(0, 5))}</button></div>
    </div>
    <p class="small muted">${rv.canEdit ? 'Kỹ thuật: bấm <b>Sửa</b> để chỉnh trực tiếp (bắt buộc lý do, lưu lịch sử). ' : 'Chỉ kỹ thuật được sửa. '}<b>Trả về</b> → dòng quay lại “Chờ xác nhận” cho thống kê sửa.
      <b>Tổng CĐ</b> = SL đã tính của công đoạn đó (cả LSX) trước dòng này → sau khi cộng dòng này.</p>
    ${groups.length > 1 ? `<div class="chips" role="group" aria-label="Lọc tổ">
      <button class="fchip" data-apv-team="" aria-pressed="${!apvState.team}">Tất cả tổ <small>${lines.length}</small></button>
      ${groups.map(([k, xs]) => `<button class="fchip" data-apv-team="${esc(k)}" aria-pressed="${apvState.team === k}">${esc(xs[0].teamName.replace(/^Tổ /, ''))} <small>${xs.length}</small></button>`).join('')}
    </div>` : ''}
    ${groups.map(([k, xs]) => `<section class="card apv-grp" data-apv-grp="${esc(k)}" ${apvState.team && apvState.team !== k ? 'hidden' : ''}>
      <h2>${esc(xs[0].teamName)} <span class="small muted">· ${xs.length} dòng · SL tính tổ ${fmt(sumCount(xs))}</span></h2>
      <ul class="list">${xs.map((x) => apvLine(x, rv)).join('')}</ul>
    </section>`).join('') || '<div class="card"><p class="muted">Không có dòng nào.</p></div>'}`;
  $('#apv-reload', v).addEventListener('click', () => showApprove());
  // Lọc tổ: chỉ ẩn / hiện, không tải lại
  $$('[data-apv-team]', v).forEach((b) => b.addEventListener('click', () => {
    apvState.team = b.dataset.apvTeam;
    $$('[data-apv-team]', v).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $$('[data-apv-grp]', v).forEach((g) => { g.hidden = !!apvState.team && g.dataset.apvGrp !== apvState.team; });
  }));
  $$('[data-open]', v).forEach((b) => b.addEventListener('click', () => go(b.dataset.open, false)));
  bindReview(v, () => showApprove()); // Trả về → tải lại tại chỗ, giữ vị trí
  $$('[data-rv-edit]', v).forEach((b) => b.addEventListener('click', async () => {
    const x = lines.find((r) => r.id === b.dataset.rvEdit);
    if (!x) return;
    const body = await editLogDialog(x, { hasNg: rv.hasNg, today: rv.today });
    if (!body) return;
    try {
      await api('/api/output', { method: 'POST', body: { ...body, code: x.code } });
      toast('Đã sửa dòng – đã ghi lịch sử');
      showApprove();
    } catch (e) { if (e.status !== 401) toast(e.message, true); }
  }));
  bindApproveDay(v, [d], true);
}

/** Nút "Duyệt tổng ngày". inDay = đang ở trang riêng của ngày → duyệt xong quay lại danh sách. */
function bindApproveDay(v, days, inDay) {
  $$('[data-apv-ok]', v).forEach((b) => b.addEventListener('click', async () => {
    const d = days.find((x) => x.date === b.dataset.apvOk);
    if (!d) return;
    if (!await ask(`Duyệt tổng ngày ${fmtDate(d.date)}?`, `<p>${fmt(d.lines)} dòng · SL tính tổ <b>${fmt(d.qtyCount)}</b> · ${fmt3(d.m3)} m³</p>
      <p class="small muted">Số liệu ngày này được chốt và chuyển sang đo lường OEE.</p>`, 'Duyệt')) return;
    try {
      const r = await api('/api/review', { method: 'POST', body: { action: 'approve_day', date: d.date, expect: d.lines } });
      toast(r.message);
      if (inDay) goBack('approve'); else showApprove(r);
    } catch (e) {
      if (e.status === 401) return;
      toast(e.message, true);
      if (e.status === 409) showApprove();
    }
  }));
}

/* ---------------- Chế độ bảo trì (kỹ thuật) ---------------- */

/** Date → giá trị ô datetime-local theo giờ máy ("2026-12-03T17:30"). */
const toLocalInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

async function maintCard(fresh) {
  const box = $('#more-maint');
  if (!box) return;
  let m = state.maint;
  if (!m || fresh) {
    box.innerHTML = '<h2>Chế độ bảo trì</h2><p class="small muted">Đang kiểm tra…</p>';
    try { m = (await api('/api/maintenance')).maintenance; } catch (e) { box.innerHTML = `<h2>Chế độ bảo trì</h2><p class="msg">${esc(e.message)}</p>`; return; }
  }
  const envLock = m.source === 'env';
  const def = m.on && m.until ? new Date(m.until) : new Date(Date.now() + 60 * 60_000);
  const min = toLocalInput(new Date(Date.now() + 2 * 60_000));
  box.innerHTML = `<h2>Chế độ bảo trì ${m.on ? '<span class="badge warn">ĐANG BẬT</span>' : '<span class="badge off">tắt</span>'}</h2>
    ${m.on ? `<p class="small">Dự kiến xong: <b>${esc(fmtTime(m.until) || 'chưa xác định')}</b>${m.by ? ` · bật bởi ${esc(m.by)}${m.at ? ` lúc ${esc(m.at)}` : ''}` : ''}</p>` : ''}
    <p class="small muted">Khi bật, mọi người (trừ kỹ thuật / quản trị) bấm gì cũng thấy trang bảo trì với giờ dự kiến bên dưới; ai đang nhập dở sẽ <b>không lưu được</b> cho tới khi tắt. Có hiệu lực trong ≤ 15 giây. Không tự tắt khi hết giờ – nhớ bấm Tắt.</p>
    ${envLock ? '<p class="small warn-text">Đang bật bằng biến môi trường MAINTENANCE trên Vercel – chỉ tắt được bằng cách xoá biến rồi redeploy.</p>' : `
    <form id="maint-form" class="stack" autocomplete="off">
      <label class="field">Giờ dự kiến kết thúc <input type="datetime-local" id="maint-until" required min="${min}" value="${esc(toLocalInput(def))}"></label>
      <label class="field">Ghi chú hiện trên trang bảo trì (không bắt buộc) <input id="maint-note" maxlength="300" value="${esc(m.note || '')}" placeholder="VD: Nâng cấp phần duyệt sản lượng"></label>
      <div class="row gap">
        <button class="btn ${m.on ? '' : 'primary'}" type="submit">${m.on ? 'Cập nhật giờ / ghi chú' : 'Bật bảo trì'}</button>
        ${m.on ? '<button class="btn primary" type="button" id="maint-off">Tắt bảo trì</button>' : ''}
      </div>
    </form>`}`;
  if (envLock) return;
  const post = async (body, btn) => {
    btn.disabled = true;
    try {
      const r = await api('/api/maintenance', { method: 'POST', body });
      applyMaint(r.maintenance);
      toast(r.message);
      maintCard();
    } catch (e) { btn.disabled = false; if (e.status !== 401) toast(e.message, true); }
  };
  $('#maint-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#maint-until').value;
    const t = new Date(v); // datetime-local = giờ máy (VN) → gửi ISO UTC
    if (!v || Number.isNaN(+t)) return toast('Nhập giờ dự kiến kết thúc', true);
    if (+t < Date.now() + 60_000) return toast('Giờ kết thúc phải sau thời điểm hiện tại', true);
    const note = $('#maint-note').value.trim();
    if (!m.on && !await ask('Bật chế độ bảo trì?', `<p>Mọi người trừ kỹ thuật / quản trị sẽ bị chặn tới khi tắt.</p><p>Dự kiến xong: <b>${esc(fmtTime(t.toISOString()))}</b></p>
      <p class="small muted">Nên báo trước thống kê / tổ trưởng để họ lưu xong phần đang nhập.</p>`, 'Bật bảo trì')) return;
    post({ on: true, until: t.toISOString(), note }, e.submitter || $('#maint-form button[type=submit]'));
  });
  $('#maint-off')?.addEventListener('click', async (e) => {
    if (!await ask('Tắt bảo trì?', '<p>Mọi người dùng lại được app ngay (≤ 15 giây).</p>', 'Tắt bảo trì')) return;
    post({ on: false }, e.target);
  });
}

/* ---------------- Chuyển đổi dữ liệu cũ (kỹ thuật, chạy 1 lần sau deploy) ---------------- */

async function migrateCard() {
  const box = $('#more-migrate');
  if (!box) return;
  box.innerHTML = '<p class="small muted">Đang kiểm tra…</p>';
  let r;
  try { r = await api('/api/migrate'); } catch (e) { box.innerHTML = `<p class="msg">${esc(e.message)}</p>`; return; }
  const s = r.summary;
  if (!s.rows) { box.innerHTML = '<p class="small muted">✓ Không còn dòng Pallet Log cũ cần chuyển đổi.</p>'; return; }
  box.innerHTML = `<p class="small">Còn <b>${fmt(s.rows)}</b> dòng Pallet Log cũ (chưa có trạng thái / nhà máy):</p>
    <ul class="small">
      <li>${fmt(s.confirmed)} dòng → <b>Đã xác nhận</b>, chờ duyệt theo ngày (${fmt(s.days)} ngày${s.from ? `, ${esc(fmtDate(s.from))} – ${esc(fmtDate(s.to))}` : ''})</li>
      <li>${fmt(s.deleted)} dòng huỷ kiểu cũ (dòng gốc + dòng âm) → <b>Đã xoá</b> (tổng không đổi)</li>
      <li>${fmt(s.transfer)} dòng chuyển LSX → <b>Đã duyệt</b> (không phải sản lượng)</li>
      ${s.factoryOnly ? `<li>${fmt(s.factoryOnly)} dòng chỉ điền cột nhà máy</li>` : ''}
      <li>Theo nhà máy: ${Object.entries(s.byFactory).map(([k, n]) => `${esc(k)} ${fmt(n)}`).join(' · ')}</li>
    </ul>
    <button class="btn primary" id="mig-run" data-n="${s.rows}">Chuyển đổi ${fmt(s.rows)} dòng</button>`;
  $('#mig-run').addEventListener('click', async (e) => {
    if (!await ask('Chuyển đổi dữ liệu cũ?', `<p>Ghi trạng thái cho ${fmt(s.rows)} dòng Pallet Log. Chạy lại nhiều lần vẫn an toàn (chỉ đụng dòng còn trống).</p>`, 'Chuyển đổi')) return;
    e.target.disabled = true; e.target.textContent = 'Đang ghi…';
    try {
      const x = await api('/api/migrate', { method: 'POST', body: { apply: true, expect: s.rows } });
      toast(`Đã chuyển đổi ${fmt(x.written.rows)} dòng`);
    } catch (err) { if (err.status !== 401) toast(err.message, true); }
    migrateCard();
  });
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
      <div class="row gap"><span class="badge ${cls}">${label}</span>${e.state === 'pending' ? '<span class="badge warn">chờ XN</span>' : e.state === 'deleted' ? '<span class="badge off">đã xoá</span>' : ''}<b class="grow${e.state === 'deleted' ? ' strike' : ''}">${esc(e.partName)}</b>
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
  v.innerHTML = `<div class="page-head">${backBtn('report')}<h1 class="page-title grow">Nhật ký thống kê</h1></div>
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
      <div class="tile"><b>${fmt(r.sum.lines)}</b><span>dòng nhập SL${r.sum.pending ? ` (${fmt(r.sum.pending)} chờ XN)` : ''}</span></div>
      <div class="tile"><b>${fmt(r.sum.counted)}</b><span>SL ở CĐ tính SL (đã XN)</span></div>
      <div class="tile"><b>${fmt3(r.sum.m3)}</b><span>m³ (theo dòng nhập)</span></div>
      <div class="tile"><b>${fmt(r.sum.people)}</b><span>người nhập</span></div>
    </div>
    ${groups.length ? groups.map((g) => `<div class="card tl">
      <div class="sec-label">${esc(g.h)}:00 – ${esc(g.h)}:59 · ${g.items.length} ghi nhận</div>
      <ul class="list tl-list">${g.items.map(logEvent).join('')}</ul></div>`).join('')
    : '<div class="card"><p class="muted">Không có ghi nhận nào trong ngày này.</p></div>'}
    ${r.more ? `<p class="small muted">… và ${fmt(r.more)} ghi nhận cũ hơn trong ngày (lọc theo tổ để xem hết).</p>` : ''}
    <p class="small muted">Theo giờ bấm lưu trên app (mới nhất ở trên). “Ngày làm” khác ngày đang xem = nhập lùi ngày. Sản lượng tổ trong báo cáo được suy diễn từ các dòng này (công đoạn bỏ qua tự bù), nên có thể chênh với tổng ở đây.</p>`;
  const goDate = (d) => goTab('log', `&date=${d}`, { replace: true }); // đổi ngày = thay trang, Quay lại vẫn về trang trước
  $$('[data-shift]', v).forEach((b) => b.addEventListener('click', () => goDate(shiftDate(r.date, 'day', Number(b.dataset.shift)))));
  $('#log-date', v).addEventListener('change', (e) => { if (e.target.value) goDate(e.target.value); });
  $$('[data-team]', v).forEach((b) => b.addEventListener('click', () => { logState.team = b.dataset.team; store.set('logTeam', logState.team); showLog(); }));
  $$('[data-type]', v).forEach((b) => b.addEventListener('click', () => { logState.type = b.dataset.type; showLog(); }));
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
  v.innerHTML = `<div class="page-head">${backBtn('wip')}<h1 class="page-title grow">Đồng bộ sản xuất</h1><button class="btn sm" id="sync-reload">Tải lại</button></div>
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
        <dt>Nhà máy</dt><dd>${esc(u.factory || '—')}${u.factories?.length > 1 ? ` <span class="small muted">(được vào: ${esc(u.factories.join(', '))} – bấm nút ${esc(u.factory)} trên cùng để đổi)</span>` : ''}</dd>
        <dt>Vai trò</dt><dd>${esc(u.role || '—')}</dd>
        <dt>Nhập SL tổ</dt><dd>${esc(u.admin ? 'tất cả' : names(u.statTeams))}</dd>
        <dt>Tổ trưởng</dt><dd>${esc(u.admin ? 'tất cả (quản lý)' : names(u.leadTeams))}</dd>
        <dt>Duyệt SL</dt><dd>${u.approver ? 'có (kỹ thuật / quản đốc)' : '—'}</dd>
        <dt>Sửa SL đã XN</dt><dd>${u.tech ? 'có (kỹ thuật)' : '—'}</dd>
      </dl>
    </div>
    <div class="card">
      <h2>Giao diện</h2>
      <div class="seg" role="group" aria-label="Giao diện sáng tối" id="theme-seg">
        ${THEMES.map(([k, n]) => `<button type="button" data-theme-set="${k}" aria-pressed="${store.get('theme', 'auto') === k}">${n}</button>`).join('')}
      </div>
      <p class="small muted">"Theo máy" tự đổi sáng/tối theo cài đặt của điện thoại.</p>
    </div>
    ${u.tech ? '<div class="card" id="more-maint"></div>' : ''}
    ${u.tech ? '<div class="card"><h2>Chuyển đổi dữ liệu cũ</h2><div id="more-migrate"></div></div>' : ''}
    <div class="card menu">
      <button class="item" data-go-tab="sync">Đồng bộ sản xuất<span class="small muted">Chi tiết → Lắp ráp, cụm → Đóng gói: thiếu gì, dí tổ nào</span></button>
      ${canTransfer() ? '<button class="item" data-go-tab="transfer">Chuyển chi tiết giữa LSX<span class="small muted">Cùng BOM, có nhật ký</span></button>' : ''}
      <button class="item" data-go-tab="log">Nhật ký thống kê<span class="small muted">Dòng thời gian nhập SL, giao nhận</span></button>
      ${u.approver ? '<button class="item" data-go-tab="approve">Duyệt sản lượng → OEE<span class="small muted">Kỹ thuật / quản đốc duyệt tổng theo ngày; kỹ thuật sửa trực tiếp có lý do</span></button>' : ''}
      <button class="item" data-go-tab="work">Việc của tôi<span class="small muted">Xác nhận SL, giao nhận, pallet bị trả lại</span></button>
      <button class="item" id="more-web">Giao diện máy tính<span class="small muted">Báo cáo sản lượng, in phiếu pallet (màn hình lớn)</span></button>
      ${installEvt ? '<button class="item" id="more-install">Cài app vào điện thoại</button>' : ''}
      <button class="item danger" id="more-logout">Đăng xuất</button>
    </div>`;
  $$('[data-theme-set]', $('#v-more')).forEach((b) => b.addEventListener('click', () => {
    setTheme(b.dataset.themeSet);
    $$('[data-theme-set]', $('#v-more')).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  $$('[data-go-tab]', $('#v-more')).forEach((b) => b.addEventListener('click', () => goTab(b.dataset.goTab)));
  $('#more-web').addEventListener('click', () => { location.href = '/web/?giaodien=web'; });
  $('#more-install')?.addEventListener('click', () => $('#btn-install').click());
  $('#more-logout').addEventListener('click', logout);
  if (u.tech) { maintCard(); migrateCard(); }
}

/* ---------------- Chuyển LSX ---------------- */

async function showTransfer() {
  show('v-transfer');
  const v = $('#v-transfer');
  const ref = new URLSearchParams(location.search).get('ref') || '';
  if (!canTransfer()) { v.innerHTML = `<div class="page-head">${backBtn('more')}</div><div class="card"><p class="muted">Chỉ thống kê hoặc quản lý được chuyển LSX.</p></div>`; return; }
  const head = `<div class="page-head">${backBtn('more')}<h1 class="page-title grow">Chuyển chi tiết giữa LSX</h1></div>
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
