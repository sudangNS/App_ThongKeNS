// Xác nhận / duyệt sản lượng thống kê đã nhập (tab Pallet Log).
//  Chờ xác nhận → tổ trưởng của tổ xác nhận (mới tính là SL hợp lệ) → kỹ thuật hoặc quản đốc duyệt tổng hợp.
import { num, parseDay, vnNow } from './util.js';
import { canLead, canWrite, logState } from './data.js';
import { cancelledIds } from './domain.js';
import { isTransferNote, CANCEL_PREFIX } from './flow.js';

const MAX_ROWS = 1500;

/** Dòng có thể đưa vào luồng xác nhận / duyệt (bỏ dòng hệ thống: huỷ kiểu cũ, chuyển LSX, đã bị huỷ). */
function reviewable(t) {
  const all = t.pallet_log.all || t.pallet_log.rows;
  const cancelled = cancelledIds(all);
  return all.filter((l) => l.log_id && !String(l.note).startsWith(CANCEL_PREFIX) && !isTransferNote(l.note) && !cancelled.has(l.log_id));
}

/** Ngày làm của 1 dòng (dd/mm/yyyy → yyyy-mm-dd; trống → ngày ghi). */
export const dayOf = (l) => parseDay(l.work_date) || parseDay(l.created_at);

/** Đếm việc chờ của tôi (cho chuông): dòng chờ tôi xác nhận, số NGÀY chờ tôi duyệt. */
export function reviewCounts(acc, t, m) {
  let confirm = 0;
  const days = new Set();
  for (const l of reviewable(t)) {
    const st = logState(l);
    if (st === 'pending') {
      const s = m.steps.get(String(l.mo_route_id || '').trim());
      if (s && canLead(acc, s.team)) confirm++;
    } else if (st === 'confirmed' && acc.approver) days.add(dayOf(l));
  }
  return { confirm, approve: days.size };
}

/** Dòng đã xác nhận, chờ duyệt, của 1 ngày làm (đã thu hẹp theo nhà máy). */
export function confirmedOfDay(t, day) {
  return reviewable(t).filter((l) => logState(l) === 'confirmed' && dayOf(l) === day);
}

/**
 * pending = chờ tôi xác nhận (tổ trưởng / tổ phó); own = dòng tổ tôi đang chờ (thống kê);
 * days = tổng hợp theo NGÀY chờ KT / QĐ duyệt (mỗi ngày tách theo tổ); confirmed = các dòng của ngày `opts.date` (mở ra để sửa).
 */
export function reviewLists(acc, t, m, opts = {}) {
  const palletNo = new Map(t.pallet.rows.map((p) => [p.pallet_id, p.pallet_no]));
  const names = new Map(t.users.rows.map((u) => [String(u.email).trim().toLowerCase(), u.full_name || u.email]));
  const who = (e) => names.get(String(e || '').trim().toLowerCase()) || e || '';
  // Tổng SL đã tính của công đoạn TRƯỚC dòng này (các dòng tính SL ghi trước nó trên Sheet) và SAU khi cộng dòng này.
  const counted = new Map(); // mo_route_id → [[dòng Sheet, SL]]
  for (const l of t.pallet_log.rows) {
    const id = String(l.mo_route_id || '').trim();
    if (!id) continue;
    if (!counted.has(id)) counted.set(id, []);
    counted.get(id).push([l._row, num(l.qty)]);
  }
  const totals = (l, s) => {
    const list = counted.get(s.id) || [];
    let before = 0;
    let all = 0;
    for (const [row, q] of list) { all += q; if (row < l._row) before += q; }
    before += Math.max(0, s.qtyDone - all); // SL nhập tay ở cột qty_done của MO Routing (nếu nhiều hơn tổng Pallet Log)
    return { before, after: before + num(l.qty) };
  };
  const view = (l, s, st) => {
    const p = s.part;
    const cum = p.level === 'CT' && p.parent?.level === 'CUM' ? p.parent : null;
    return {
      cumName: cum?.name || '', required: s.required, ...totals(l, s),
      id: l.log_id, state: st, team: s.team, teamName: m.teamName(s.team),
      stage: s.stage, stepNo: s.no, count: !!s.count,
      partRef: p.ref, partName: p.name, level: p.level, moNo: p.moNo, lsxStt: p.lsxStt, product: p.product,
      code: `${p.ref}-${s.team}`, pallet_id: l.pallet_id, pallet: palletNo.get(l.pallet_id) || '',
      date: parseDay(l.work_date) || parseDay(l.created_at), qty: num(l.qty), ng: num(l.qty_ng), m3: num(l.qty) * p.m3f,
      worker: l.worker || '', note: l.note || '', by: who(l.created_by), at: l.created_at,
      confirmedBy: who(l.confirmed_by), confirmedAt: l.confirmed_at || '',
      updatedBy: who(l.updated_by), updatedAt: l.updated_at || '', editNote: l.edit_note || '', reviewNote: l.review_note || '',
      canEdit: !!acc.tech, // kỹ thuật sửa trực tiếp dòng tổ trưởng đã xác nhận (có lý do, ghi lịch sử)
    };
  };
  const pending = [];
  const confirmed = [];
  const dayMap = new Map();
  const own = []; // thống kê: dòng của tổ mình còn chờ tổ trưởng xác nhận (để theo dõi / sửa khi bị trả về)
  for (const l of reviewable(t)) {
    const st = logState(l);
    if (st !== 'pending' && st !== 'confirmed') continue;
    const s = m.steps.get(String(l.mo_route_id || '').trim());
    if (!s) continue;
    if (st === 'pending' && !acc.admin && canWrite(acc, s.team)) own.push(view(l, s, st));
    if (st === 'pending' && canLead(acc, s.team)) pending.push(view(l, s, st));
    else if (st === 'confirmed' && acc.approver) {
      const v = view(l, s, st);
      if (opts.date && v.date === opts.date) confirmed.push(v);
      let d = dayMap.get(v.date);
      if (!d) dayMap.set(v.date, (d = { date: v.date, lines: 0, qty: 0, qtyCount: 0, m3: 0, edited: 0, teams: new Map() }));
      let tm = d.teams.get(v.team);
      if (!tm) d.teams.set(v.team, (tm = { team: v.team, teamName: v.teamName, lines: 0, qty: 0, qtyCount: 0, m3: 0, edited: 0 }));
      for (const o of [d, tm]) {
        o.lines++; o.qty += v.qty;
        if (v.count) { o.qtyCount += v.qty; o.m3 += v.m3; }
        if (v.updatedBy) o.edited++;
      }
    }
  }
  const order = new Map(m.teams.map((x, i) => [x.code, i]));
  const days = [...dayMap.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((d) => ({ ...d, teams: [...d.teams.values()].sort((a, b) => (order.get(a.team) ?? 99) - (order.get(b.team) ?? 99)) }));
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || a.team.localeCompare(b.team) || a.partName.localeCompare(b.partName) || a.stepNo - b.stepNo;
  pending.sort(byDate);
  own.sort(byDate);
  confirmed.sort(byDate);
  return {
    pending: pending.slice(0, MAX_ROWS), pendingMore: Math.max(0, pending.length - MAX_ROWS),
    days, date: opts.date || '', confirmed,
    own: own.slice(0, MAX_ROWS),
    canApprove: !!acc.approver,
    canEdit: !!acc.tech,
    hasNg: t.pallet_log.header.includes('qty_ng'),
    today: vnNow().iso,
  };
}
