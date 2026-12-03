// Chế độ bảo trì (xem api/_lib/maintenance.js).
// GET  /api/maintenance → { maintenance } – không cần đăng nhập (trang bảo trì hỏi định kỳ xem đã mở lại chưa)
// POST /api/maintenance { on: true, until, note } | { on: false } → chỉ kỹ thuật
import { handler, send, readBody } from './_lib/util.js';
import { requireUser, sessionOf } from './_lib/session.js';
import { maintenanceState, maintView, setMaintenance } from './_lib/maintenance.js';

export default handler({
  async GET(req, res) {
    send(res, 200, { maintenance: maintView(await maintenanceState(), !!sessionOf(req)) });
  },
  async POST(req, res) {
    const body = await readBody(req);
    const { acc } = await requireUser(req);
    const s = await setMaintenance(acc, body);
    send(res, 200, { maintenance: maintView(s, true), message: s.on ? 'Đã bật bảo trì' : 'Đã tắt bảo trì – mọi người dùng lại được' });
  },
});
