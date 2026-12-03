// Xác nhận / duyệt sản lượng.
// GET  /api/review               → { pending (chờ tôi xác nhận), confirmed (chờ tôi duyệt), canApprove }
// GET  /api/review?date=YYYY-MM-DD → thêm các dòng chờ duyệt của ngày đó (mở ra để sửa)
// POST /api/review { action, ids:[log_id…], reason }
//   approve_day { date, expect }: KT / QĐ duyệt TỔNG của 1 ngày làm = mọi dòng đã xác nhận của ngày đó (nhà máy đang chọn).
//            expect = số dòng người duyệt đang thấy; khác số trên Sheet (vừa có người xác nhận / sửa) → 409, tải lại.
//   confirm: tổ trưởng của tổ (hoặc quản lý) – "Chờ xác nhận" → "Đã xác nhận" (từ đây mới tính sản lượng)
//   approve: kỹ thuật / quản đốc – "Đã xác nhận" → "Đã duyệt"
//   reject : trả về cho thống kê sửa, bắt buộc lý do (ghi review_note).
//            Dòng chờ xác nhận (tổ trưởng): chỉ ghi lý do. Dòng đã xác nhận (KT / QĐ): quay về "Chờ xác nhận".
import { handler, send, readBody, HttpError, vnNow, textCell, colLetter } from './_lib/util.js';
import { invalidate, canLead, ensureColumns, logState, LOG_ST, LOG_COLUMNS } from './_lib/data.js';
import { updateCells } from './_lib/google.js';
import { requireUser } from './_lib/session.js';
import { model } from './_lib/flow.js';
import { reviewLists, reviewCounts, confirmedOfDay } from './_lib/review.js';

const TABLES = ['mo_routing', 'mo', 'mo_detail', 'bom_wood', 'pallet', 'pallet_log'];
const MAX_IDS = 1000;

export default handler({
  async GET(req, res) {
    const { acc, t } = await requireUser(req, TABLES);
    const m = model(t);
    const date = new URL(req.url, 'http://x').searchParams.get('date') || '';
    send(res, 200, { ...reviewLists(acc, t, m, { date }), counts: reviewCounts(acc, t, m) });
  },

  async POST(req, res) {
    let body = await readBody(req);
    let { acc, t } = await requireUser(req, TABLES, ['pallet_log']);
    if (await ensureColumns('pallet_log', LOG_COLUMNS)) ({ acc, t } = await requireUser(req, TABLES, ['pallet_log']));
    const m = model(t);
    if (body.action === 'approve_day') {
      if (!acc.approver) throw new HttpError(403, 'Chỉ kỹ thuật hoặc quản đốc được duyệt');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ''))) throw new HttpError(400, 'Ngày không hợp lệ');
      const rows = confirmedOfDay(t, body.date);
      if (!rows.length) throw new HttpError(400, 'Ngày này không còn dòng nào chờ duyệt');
      if (Number(body.expect) !== rows.length) {
        throw new HttpError(409, `Số liệu ngày này vừa thay đổi (${rows.length} dòng, bạn đang xem ${body.expect}) – tải lại rồi kiểm tra trước khi duyệt`);
      }
      body = { ...body, action: 'approve', ids: rows.map((l) => l.log_id) };
    }
    const ids = [...new Set(Array.isArray(body.ids) ? body.ids.map(String) : [])];
    if (!ids.length) throw new HttpError(400, 'Chưa chọn dòng nào');
    if (ids.length > MAX_IDS && body.action !== 'approve') throw new HttpError(400, `Tối đa ${MAX_IDS} dòng mỗi lần`);
    const reason = String(body.reason || '').trim();
    if (body.action === 'reject' && reason.length < 3) throw new HttpError(400, 'Nhập lý do trả về');

    const all = t.pallet_log.all || t.pallet_log.rows;
    const byId = new Map(all.filter((l) => l.log_id).map((l) => [l.log_id, l]));
    const h = t.pallet_log.header;
    const cell = (row, name, value) => {
      const i = h.indexOf(name);
      return i < 0 ? null : { range: `${colLetter(i)}${row}`, value };
    };
    const now = vnNow().stamp;
    const data = [];
    for (const id of ids) {
      const l = byId.get(id);
      if (!l) throw new HttpError(404, `Không tìm thấy dòng ${id}`);
      const s = m.steps.get(String(l.mo_route_id || '').trim());
      const team = s?.team || '';
      const st = logState(l);
      const label = `${s?.stage || l.mo_route_id} · ${l.qty}`;
      if (body.action === 'confirm') {
        if (st !== 'pending') throw new HttpError(400, `${label}: dòng không ở trạng thái chờ xác nhận`);
        if (!canLead(acc, team)) throw new HttpError(403, `${label}: chỉ tổ trưởng ${s ? m.teamName(team) : ''} được xác nhận`);
        data.push(cell(l._row, 'status', LOG_ST.CONFIRMED), cell(l._row, 'confirmed_by', acc.email), cell(l._row, 'confirmed_at', now), cell(l._row, 'review_note', ''));
      } else if (body.action === 'approve') {
        if (!acc.approver) throw new HttpError(403, 'Chỉ kỹ thuật hoặc quản đốc được duyệt');
        if (st !== 'confirmed') throw new HttpError(400, `${label}: chỉ duyệt dòng đã được tổ trưởng xác nhận`);
        data.push(cell(l._row, 'status', LOG_ST.APPROVED), cell(l._row, 'approved_by', acc.email), cell(l._row, 'approved_at', now));
      } else if (body.action === 'reject') {
        const note = textCell(`${acc.name}: ${reason}`, 300);
        if (st === 'pending') {
          if (!canLead(acc, team)) throw new HttpError(403, `${label}: chỉ tổ trưởng của tổ được trả về`);
          data.push(cell(l._row, 'review_note', note));
        } else if (st === 'confirmed') {
          if (!acc.approver) throw new HttpError(403, 'Chỉ kỹ thuật hoặc quản đốc được trả về dòng đã xác nhận');
          data.push(cell(l._row, 'status', LOG_ST.PENDING), cell(l._row, 'confirmed_by', ''), cell(l._row, 'confirmed_at', ''), cell(l._row, 'review_note', note));
        } else throw new HttpError(400, `${label}: dòng đã duyệt / đã xoá không trả về được – kỹ thuật sửa trực tiếp`);
      } else throw new HttpError(400, 'action không hợp lệ');
    }
    await updateCells('Pallet Log', data.filter(Boolean));
    invalidate('pallet_log');

    const { acc: a2, t: t2 } = await requireUser(req, TABLES, ['pallet_log']);
    const m2 = model(t2);
    const verb = { confirm: 'Đã xác nhận', approve: 'Đã duyệt', reject: 'Đã trả về' }[body.action];
    const msg = body.date && body.action === 'approve' ? `Đã duyệt ngày ${body.date.split('-').reverse().join('/')} (${ids.length} dòng)` : `${verb} ${ids.length} dòng`;
    send(res, 200, { ok: true, message: msg, ...reviewLists(a2, t2, m2, { date: body.view_date || '' }), counts: reviewCounts(a2, t2, m2) });
  },
});
