// Chuyển đổi dữ liệu Pallet Log cũ sang luồng xác nhận / duyệt (xem api/_lib/migrate.js).
// GET  /api/migrate            → chạy thử: số dòng sẽ đổi (không ghi)
// POST /api/migrate { apply: true, expect } → ghi; expect = số dòng thấy ở bước chạy thử (lệch → 409, chạy thử lại)
// Chỉ kỹ thuật (hoặc quản trị). Dự phòng cho scripts/deploy-once.mjs (tự chạy khi build Production) – xoá cùng script đó ở lần deploy sau.
import { handler, send, readBody, HttpError } from './_lib/util.js';
import { requireUser } from './_lib/session.js';
import { planLegacy, applyLegacy } from './_lib/migrate.js';

async function guard(req) {
  const { acc } = await requireUser(req);
  if (!acc.tech) throw new HttpError(403, 'Chỉ kỹ thuật được chuyển đổi dữ liệu cũ');
  return acc;
}

export default handler({
  async GET(req, res) {
    await guard(req);
    const plan = await planLegacy();
    send(res, 200, { summary: plan.summary });
  },
  async POST(req, res) {
    const body = await readBody(req);
    await guard(req);
    if (body.apply !== true) throw new HttpError(400, 'Thiếu xác nhận apply');
    const plan = await planLegacy();
    if (Number(body.expect) !== plan.summary.rows) {
      throw new HttpError(409, `Dữ liệu vừa thay đổi (${plan.summary.rows} dòng cần đổi, bạn đã xem ${body.expect}) – chạy thử lại`);
    }
    const calls = await applyLegacy(plan);
    const after = await planLegacy();
    send(res, 200, { ok: true, written: plan.summary, ranges: calls, remaining: after.summary.rows });
  },
});
