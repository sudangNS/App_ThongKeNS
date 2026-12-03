// Chuyển đổi dữ liệu Pallet Log CŨ (trước khi có luồng xác nhận / duyệt) – chạy 1 lần sau lần deploy đầu.
//  Dòng có status trống:
//   - cặp huỷ kiểu cũ (dòng gốc đã bị huỷ + dòng âm "HUỶ <log_id>") → "Đã xoá" (tổng không đổi vì 2 dòng triệt tiêu)
//   - dòng chuyển LSX ("CHUYỂN …")                                    → "Đã duyệt" (không phải sản lượng, OEE bỏ qua)
//   - còn lại                                                          → "Đã xác nhận" (confirmed_by = "Dữ liệu cũ"),
//     để kỹ thuật / quản đốc duyệt theo TỔNG NGÀY trên màn Duyệt sản lượng trước khi sang OEE.
//  Cột nha_may trống → theo nhà máy của LSX (MO.nha_may; trống = nhà máy mặc định NS1).
//  Chạy lại nhiều lần an toàn: chỉ đụng dòng còn trống status / factory.
import { textCell, parseDay } from './util.js';
import { load, ensureColumns, invalidate, LOG_COLUMNS, LOG_ST } from './data.js';
import { updateRanges } from './google.js';
import { CANCEL_PREFIX, isTransferNote } from './flow.js';
import { inFactory, FACTORIES, DEFAULT_FACTORY, FCOL } from './factory.js';
import { colLetter } from './util.js';

export const LEGACY_BY = 'Dữ liệu cũ';

/** Kế hoạch chuyển đổi (không ghi dữ liệu). ensure = false: không thêm cột thiếu (chạy thử thuần). */
export async function planLegacy({ ensure = true } = {}) {
  if (ensure) await ensureColumns('pallet_log', LOG_COLUMNS);
  const t = await load(['pallet_log', 'mo', 'mo_routing'], ['pallet_log']);
  const rows = t.pallet_log.all || t.pallet_log.rows;
  const moFactory = new Map(t.mo.rows.map((r) => [r.mo_id, FACTORIES.find((f) => inFactory(r[FCOL], f)) || DEFAULT_FACTORY]));
  const routeMo = new Map(t.mo_routing.rows.map((r) => [String(r.mo_route_id).trim(), r.mo_id]));
  const factoryOf = (l) => moFactory.get(routeMo.get(String(l.mo_route_id || '').trim())) || DEFAULT_FACTORY;
  const cancelled = new Set(rows.filter((l) => String(l.note).startsWith(CANCEL_PREFIX))
    .map((l) => String(l.note).slice(CANCEL_PREFIX.length).split(/\s/)[0]));

  const changes = []; // { row, set: { col: value } }
  const sum = { total: rows.length, confirmed: 0, deleted: 0, transfer: 0, factoryOnly: 0, byFactory: {}, days: new Set(), from: '', to: '' };
  for (const l of rows) {
    const set = {};
    if (!String(l.status || '').trim()) {
      const note = String(l.note || '');
      if (note.startsWith(CANCEL_PREFIX) || cancelled.has(l.log_id)) {
        Object.assign(set, { status: LOG_ST.DELETED, edit_note: textCell(note.startsWith(CANCEL_PREFIX) ? 'Dòng âm huỷ kiểu cũ – chuyển đổi dữ liệu' : 'Đã huỷ kiểu cũ (dòng âm) – chuyển đổi dữ liệu', 300) });
        sum.deleted++;
      } else if (isTransferNote(note)) {
        Object.assign(set, { status: LOG_ST.APPROVED, edit_note: textCell('Chuyển LSX – chuyển đổi dữ liệu', 300) });
        sum.transfer++;
      } else {
        Object.assign(set, { status: LOG_ST.CONFIRMED, confirmed_by: LEGACY_BY, confirmed_at: l.created_at || '' });
        sum.confirmed++;
        const d = parseDay(l.work_date) || parseDay(l.created_at);
        if (d) {
          sum.days.add(d);
          if (!sum.from || d < sum.from) sum.from = d;
          if (!sum.to || d > sum.to) sum.to = d;
        }
      }
    }
    if (!String(l[FCOL] || '').trim()) {
      set[FCOL] = factoryOf(l);
      if (!set.status) sum.factoryOnly++;
    }
    const f = set[FCOL] || String(l[FCOL]).trim().toUpperCase();
    if (set.status) sum.byFactory[f] = (sum.byFactory[f] || 0) + 1;
    if (Object.keys(set).length) changes.push({ row: l._row, set });
  }
  return { header: t.pallet_log.header, changes, summary: { ...sum, days: sum.days.size, rows: changes.length } };
}

/** Ghi kế hoạch: mỗi cột ghi theo các đoạn dòng liên tiếp (ít lệnh gọi, không đụng dòng khác). */
export async function applyLegacy(plan) {
  const data = [];
  for (const col of ['status', 'confirmed_by', 'confirmed_at', 'edit_note', FCOL]) {
    const ci = plan.header.indexOf(col);
    if (ci < 0) continue;
    const rows = plan.changes.filter((c) => col in c.set).sort((a, b) => a.row - b.row);
    for (let i = 0; i < rows.length;) {
      let j = i;
      while (j + 1 < rows.length && rows[j + 1].row === rows[j].row + 1) j++;
      const L = colLetter(ci);
      data.push({ range: `${L}${rows[i].row}:${L}${rows[j].row}`, values: rows.slice(i, j + 1).map((c) => [c.set[col]]) });
      i = j + 1;
    }
  }
  for (let i = 0; i < data.length; i += 200) await updateRanges('Pallet Log', data.slice(i, i + 200));
  invalidate('pallet_log');
  return data.length;
}
