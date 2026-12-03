// POST /api/output
//   { action: "add", code, pallet_id | new_pallet:{no, lot_go, lot_dau}, work_date:"YYYY-MM-DD",
//     worker, note, entries:[{ id: mo_route_id, qty, ng }], confirm, fill_skipped }
//   fill_skipped=true: ghi bù SL cho các công đoạn trong tổ bị bỏ trống phía trước (ghi chú "Bù CĐ bỏ qua").
//   { action: "edit", code, log_id, qty, ng, worker, work_date, note, reason }  sửa 1 dòng
//   { action: "delete", code, log_id, reason }   ("cancel" = tên cũ) xoá 1 dòng: đặt status = "Đã xoá", không xoá khỏi Sheet
//   Mỗi lần sửa / xoá ghi 1 dòng tab "Pallet Log History" (cũ → mới). Dòng đã xác nhận / đã duyệt: bắt buộc lý do.
// Dòng mới luôn ở trạng thái "Chờ xác nhận": chưa tính sản lượng cho tới khi tổ trưởng xác nhận.
// Sửa / xoá: trước khi tổ trưởng xác nhận → thống kê của tổ; sau khi xác nhận → chỉ kỹ thuật.
// Ghi vào tab Pallet Log (và Pallet khi tạo pallet mới). Chỉ nhận công đoạn của chi tiết
// thuộc đúng tổ trong mã QR → không thể nhập lẫn nhiều tổ trong 1 lần.
import { handler, send, readBody, HttpError, newId, vnNow, textCell, norm, num, parseDay, isoToVn, daysBetween, env, colLetter } from './_lib/util.js';
import { load, appendObjects, invalidate, ensureColumns, logState, canEditLog, LOG_ST, LOG_COLUMNS, HIST_COLUMNS } from './_lib/data.js';
import { updateCells } from './_lib/google.js';
import { FCOL } from './_lib/factory.js';
import { requireUser, loadScoped } from './_lib/session.js';
import { buildContext, SCAN_TABLES, CANCEL_PREFIX } from './_lib/domain.js';
import { isTransferNote, SKIP_NOTE } from './_lib/flow.js';

const MAX_QTY = 100_000;
const BACKDATE = () => Number(env('MAX_BACKDATE_DAYS') || 7);

export default handler({
  async POST(req, res) {
    const body = await readBody(req);
    let { acc, t } = await requireUser(req, SCAN_TABLES, ['pallet', 'pallet_log']);
    // Sheet cũ chưa có cột trạng thái → thêm cột trước khi ghi
    if (await ensureColumns('pallet_log', LOG_COLUMNS)) ({ acc, t } = await requireUser(req, SCAN_TABLES, ['pallet', 'pallet_log']));
    const ctx = buildContext(t, acc, body.code);
    if (!ctx.team) throw new HttpError(400, 'Mã QR thiếu mã tổ, không thể nhập sản lượng');

    if (body.action === 'cancel' || body.action === 'delete') await remove(body, ctx, acc, t);
    else if (body.action === 'edit') await edit(body, ctx, acc, t);
    else if (body.action === 'add') {
      if (!ctx.canWrite) throw new HttpError(403, `Bạn không có quyền nhập sản lượng cho ${ctx.team.name}`);
      const r = await add(body, ctx, acc, t);
      if (r) return send(res, 409, r); // cần xác nhận cảnh báo
    } else throw new HttpError(400, 'action không hợp lệ');

    const t2 = await loadScoped(acc, SCAN_TABLES, ['pallet', 'pallet_log']);
    send(res, 200, { ok: true, context: buildContext(t2, acc, body.code) });
  },
});

function toInt(v, label) {
  if (v === '' || v === null || v === undefined) return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_QTY) throw new HttpError(400, `${label}: số lượng phải là số nguyên từ 0 đến ${MAX_QTY}`);
  return n;
}

async function add(body, ctx, acc, t) {
  // ----- Công đoạn & số lượng -----
  const stepById = new Map(ctx.teamSteps.map((s) => [s.id, s]));
  const seen = new Set();
  const entries = [];
  for (const e of Array.isArray(body.entries) ? body.entries : []) {
    const s = stepById.get(e?.id);
    if (!s) throw new HttpError(400, `Công đoạn "${e?.id}" không thuộc ${ctx.part.name} tại ${ctx.team.name}`);
    if (seen.has(s.id)) throw new HttpError(400, `Công đoạn ${s.stage} bị lặp`);
    seen.add(s.id);
    const qty = toInt(e.qty, s.stage);
    const ng = toInt(e.ng, `${s.stage} (NG)`);
    if (ng && !ctx.hasNg) throw new HttpError(400, 'Tab Pallet Log chưa có cột qty_ng để ghi hàng NG');
    if (qty || ng) entries.push({ s, qty, ng });
  }
  if (!entries.length) throw new HttpError(400, 'Chưa nhập số lượng cho công đoạn nào');
  entries.sort((a, b) => a.s.no - b.s.no);

  // ----- Ngày làm -----
  const day = workDay(body.work_date, acc);

  // ----- Pallet -----
  let pallet = null;
  let newPallet = null;
  if (body.pallet_id) {
    pallet = ctx.pallets.find((p) => p.id === body.pallet_id);
    if (!pallet) throw new HttpError(400, 'Pallet không thuộc chi tiết/tổ này');
    if (pallet.closed) throw new HttpError(400, `Pallet ${pallet.no} đã đóng (${pallet.status})`);
  } else {
    const no = String(body.new_pallet?.no || '').trim();
    if (!no) throw new HttpError(400, 'Chọn pallet hoặc nhập số pallet mới');
    if (no.length > 30) throw new HttpError(400, 'Số pallet tối đa 30 ký tự');
    const dup = ctx.pallets.find((p) => norm(p.no) === norm(no));
    if (dup) throw new HttpError(400, `Pallet "${no}" đã có${dup.closed ? ' (đã đóng)' : ''} – hãy chọn trong danh sách`);
    newPallet = {
      pallet_id: newId(), mo_route_id: entries[0].s.id, pallet_no: textCell(no, 30),
      lot_go: textCell(body.new_pallet?.lot_go, 50), lot_dau: textCell(body.new_pallet?.lot_dau, 50),
      status: 'Đang làm', note: '', created_by: acc.email, created_at: vnNow().stamp,
    };
  }

  // ----- Công đoạn bị bỏ qua (nhảy cóc) -----
  // Người dùng đồng ý → ghi bù cho các công đoạn trước (cùng tổ, cùng pallet) bị bỏ trống,
  // để SL lũy kế của pallet không giảm dần ngược chiều quy trình.
  if (body.fill_skipped === true) {
    entries.push(...skipFill(ctx.teamSteps, pallet?.perStep || {}, entries).map(({ s, qty }) => ({ s, qty, ng: 0, auto: true })));
    entries.sort((a, b) => a.s.no - b.s.no);
    if (newPallet) newPallet.mo_route_id = entries[0].s.id;
  }

  // ----- Cảnh báo (cần xác nhận) -----
  const batchQty = new Map(entries.map((e) => [e.s.id, e.qty]));
  const warnings = [];
  for (const { s, qty } of entries) {
    const total = s.done + (s.pending || 0) + qty; // tính cả SL đã nhập còn chờ xác nhận
    if (s.required && total > s.required) {
      warnings.push(`${s.stage}: tổng sau khi nhập ${total} > SL yêu cầu ${s.required}`);
    }
    if (s.prevId && qty) {
      const avail = (s.prevDone || 0) + (batchQty.get(s.prevId) || 0);
      if (total > avail) warnings.push(`${s.stage}: tổng ${total} > số đã xong ở công đoạn trước "${s.prevStage}" (${avail})`);
    }
  }
  if (warnings.length && body.confirm !== true) return { error: 'Cần xác nhận', warnings };

  // ----- Ghi -----
  const now = vnNow().stamp;
  const palletId = pallet?.id || newPallet.pallet_id;
  if (newPallet) await appendObjects('pallet', t.pallet.header, [newPallet]);
  // Ghi chú người dùng không được giả dạng dòng huỷ / chuyển
  const note = String(body.note || '').replace(/^\s*(huỷ|chuyển)\s/i, '- ');
  await appendObjects('pallet_log', t.pallet_log.header, entries.map(({ s, qty, ng, auto }) => ({
    log_id: newId(), pallet_id: palletId, mo_route_id: s.id, work_date: isoToVn(day),
    start_time: '', end_time: '', worker: textCell(body.worker, 100), qty, qty_ng: ng || '',
    note: textCell(auto ? `${SKIP_NOTE}${note ? ` – ${note}` : ''}` : note, 300), created_by: acc.email, created_at: now,
    status: LOG_ST.PENDING, [FCOL]: acc.factory,
  })));
  return null;
}

/** Ngày làm hợp lệ (không ở tương lai, không lùi quá MAX_BACKDATE_DAYS trừ quản lý). */
function workDay(raw, acc) {
  const today = vnNow().iso;
  const day = parseDay(raw) || today;
  const back = daysBetween(day, today);
  if (back < 0) throw new HttpError(400, 'Không được nhập cho ngày trong tương lai');
  if (!acc.admin && back > BACKDATE()) throw new HttpError(400, `Chỉ được nhập lùi tối đa ${BACKDATE()} ngày`);
  return day;
}

/** Dòng Pallet Log của chi tiết/tổ đang mở + kiểm tra quyền sửa/xoá. */
function findEditable(body, ctx, acc, t) {
  const ids = new Set(ctx.teamSteps.map((s) => s.id));
  const all = t.pallet_log.all || t.pallet_log.rows;
  const log = all.find((l) => l.log_id && l.log_id === body.log_id && ids.has(l.mo_route_id));
  if (!log) throw new HttpError(404, 'Không tìm thấy dòng nhật ký của chi tiết/tổ này');
  if (String(log.note).startsWith(CANCEL_PREFIX)) throw new HttpError(400, 'Đây là dòng huỷ kiểu cũ, không sửa/xoá được');
  if (isTransferNote(log.note)) throw new HttpError(400, 'Dòng chuyển LSX: muốn hoàn tác hãy chuyển ngược lại');
  if (all.some((l) => String(l.note).startsWith(`${CANCEL_PREFIX}${log.log_id}`))) throw new HttpError(400, 'Dòng này đã được huỷ trước đó');
  const st = logState(log);
  if (st === 'deleted') throw new HttpError(400, 'Dòng này đã bị xoá');
  if (!canEditLog(acc, ctx.team.code, st)) {
    throw new HttpError(403, st === 'pending'
      ? `Chỉ thống kê ${ctx.team.name} được sửa/xoá dòng chưa xác nhận`
      : `Dòng đã được ${st === 'approved' ? 'duyệt' : 'tổ trưởng xác nhận'} – chỉ kỹ thuật được sửa/xoá`);
  }
  return { log, st };
}

const cellsOf = (t, row) => (name, value) => {
  const i = t.pallet_log.header.indexOf(name);
  return i < 0 ? null : { range: `${colLetter(i)}${row}`, value };
};

/** Lý do bắt buộc khi sửa / xoá dòng tổ trưởng đã xác nhận (quyền kỹ thuật). */
function reasonOf(body, st) {
  const reason = String(body.reason || '').trim();
  if (st !== 'pending' && reason.length < 3) throw new HttpError(400, 'Dòng đã xác nhận: nhập lý do sửa / xoá (ghi vào lịch sử)');
  return reason;
}

async function history(acc, log, st, action, changes, reason) {
  await ensureColumns('log_hist', HIST_COLUMNS);
  const h = (await load(['log_hist'], ['log_hist'])).log_hist;
  await appendObjects('log_hist', h.header, [{
    hist_id: newId(), log_id: log.log_id, action, status_before: log.status || '(dòng cũ)',
    changes: textCell(changes, 500), reason: textCell(reason, 300), by: acc.email, at: vnNow().stamp,
  }]);
}

async function edit(body, ctx, acc, t) {
  const { log, st } = findEditable(body, ctx, acc, t);
  const reason = reasonOf(body, st);
  const s = ctx.teamSteps.find((x) => x.id === log.mo_route_id);
  const qty = toInt(body.qty, s.stage);
  const ng = toInt(body.ng, `${s.stage} (NG)`);
  if (ng && !ctx.hasNg) throw new HttpError(400, 'Tab Pallet Log chưa có cột qty_ng để ghi hàng NG');
  if (!qty && !ng) throw new HttpError(400, 'SL đạt và NG đều = 0 – muốn bỏ dòng này hãy bấm Xoá');
  const day = workDay(body.work_date || parseDay(log.work_date), acc);
  // Giữ tiền tố "Bù CĐ bỏ qua" của dòng ghi bù; ghi chú người dùng không được giả dạng dòng huỷ / chuyển
  let note = String(body.note ?? '').replace(/^\s*(huỷ|chuyển)\s/i, '- ').trim();
  if (String(log.note).startsWith(SKIP_NOTE) && !note.startsWith(SKIP_NOTE)) note = `${SKIP_NOTE}${note ? ` – ${note}` : ''}`;
  const worker = String(body.worker ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 100);
  note = note.replace(/[\r\n\t]+/g, ' ').slice(0, 300);
  // Giá trị cũ → mới (để ghi lịch sử)
  const diff = [
    ['SL', num(log.qty), qty], ['NG', num(log.qty_ng), ng], ['Ngày', parseDay(log.work_date), day],
    ['Người làm', String(log.worker || ''), worker], ['Ghi chú', String(log.note || ''), note],
  ].filter(([, a, b]) => String(a) !== String(b));
  if (!diff.length) throw new HttpError(400, 'Không có gì thay đổi');
  const changes = diff.map(([k, a, b]) => `${k}: ${a === '' ? '(trống)' : a} → ${b === '' ? '(trống)' : b}`).join('; ');
  const cell = cellsOf(t, log._row);
  await updateCells('Pallet Log', [
    cell('qty', qty), cell('qty_ng', ng || ''), cell('work_date', isoToVn(day)),
    cell('worker', textCell(worker, 100)), cell('note', textCell(note, 300)),
    cell('updated_by', acc.email), cell('updated_at', vnNow().stamp),
    cell('edit_note', textCell(`${changes}${reason ? ` – ${reason}` : ''}`, 300)),
    ...(st === 'pending' ? [cell('review_note', '')] : []), // thống kê đã sửa theo yêu cầu trả về
  ].filter(Boolean));
  invalidate('pallet_log');
  await history(acc, log, st, 'Sửa', changes, reason);
}

async function remove(body, ctx, acc, t) {
  const { log, st } = findEditable(body, ctx, acc, t);
  const reason = reasonOf(body, st);
  const cell = cellsOf(t, log._row);
  await updateCells('Pallet Log', [
    cell('status', LOG_ST.DELETED), cell('updated_by', acc.email), cell('updated_at', vnNow().stamp),
    cell('edit_note', textCell(`Xoá${reason ? ` – ${reason}` : ''}`, 300)),
  ].filter(Boolean));
  invalidate('pallet_log');
  await history(acc, log, st, 'Xoá', `SL ${num(log.qty)}${num(log.qty_ng) ? `, NG ${num(log.qty_ng)}` : ''} · ngày ${log.work_date}`, reason);
}

export { SKIP_NOTE };

/**
 * Công đoạn trong tổ bị bỏ trống nằm trước công đoạn có nhập → SL cần ghi bù.
 * Đi ngược từ công đoạn cuối: need = max SL lũy kế (pallet + lần nhập) của các công đoạn có nhập phía sau;
 * công đoạn không nhập mà lũy kế < need thì bù phần thiếu. Công đoạn có nhập nhưng ít hơn → không tự sửa (đã có cảnh báo).
 */
export function skipFill(teamSteps, perStep, entries) {
  const got = new Map(entries.map((e) => [e.s?.id ?? e.id, e.qty]));
  const out = [];
  let need = 0;
  for (let i = teamSteps.length - 1; i >= 0; i--) {
    const s = teamSteps[i];
    const cur = (perStep[s.id] || 0) + (got.get(s.id) || 0);
    if (got.has(s.id)) need = Math.max(need, cur);
    else if (need > cur) out.push({ s, qty: need - cur });
  }
  return out.reverse();
}
