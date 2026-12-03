// Chế độ bảo trì: khi bật, mọi request (trừ kỹ thuật / quản trị) bị chặn với HTTP 503 → app hiện trang bảo trì.
//  - Trạng thái lưu ở tab "Maintenance" (app tự tạo; dòng 2: on | until | note | updated_by | updated_at).
//  - Mỗi máy chủ đọc lại tối đa 15 giây / lần → bật / tắt có tác dụng với mọi người trong ≤ 15 giây.
//  - Dự phòng khi chính Google Sheet đang hỏng / đang sửa cấu trúc: biến môi trường MAINTENANCE=1
//    (+ MAINTENANCE_UNTIL = giờ kết thúc dạng ISO, MAINTENANCE_NOTE) trên Vercel – có hiệu lực sau khi redeploy,
//    và chỉ tắt được bằng cách xoá biến rồi redeploy.
//  - Không tự tắt khi quá giờ dự kiến: kỹ thuật có thể chưa xong (VD đang chuyển đổi dữ liệu) – mở sớm sẽ ghi lẫn
//    vào dữ liệu đang sửa. Trang bảo trì sẽ báo "đã quá giờ dự kiến" để người dùng biết vẫn đang làm.
import { HttpError, env, isTrue, textCell, vnNow } from './util.js';
import { batchGet, updateRanges, addHeaderColumns, sheetTitles } from './google.js';

export const MAINT_SHEET = 'Maintenance';
export const MAINT_COLUMNS = ['on', 'until', 'note', 'updated_by', 'updated_at'];
const TTL = 15_000;
const MAX_DAYS = 14;
const OFF = Object.freeze({ on: false, until: '', note: '', by: '', at: '', source: 'sheet' });
let cached = null; // { state, at }

function fromEnv() {
  if (!isTrue(env('MAINTENANCE'))) return null;
  const t = Date.parse(env('MAINTENANCE_UNTIL'));
  return { on: true, until: Number.isFinite(t) ? new Date(t).toISOString() : '', note: env('MAINTENANCE_NOTE'), by: '', at: '', source: 'env' };
}

/** Trạng thái bảo trì hiện tại (cache 15 giây). Lỗi đọc / chưa có tab = đang tắt. */
export async function maintenanceState(fresh = false) {
  const e = fromEnv();
  if (e) return e;
  if (!fresh && cached && Date.now() - cached.at < TTL) return cached.state;
  let state = OFF;
  try {
    const [values = []] = await batchGet([MAINT_SHEET]);
    const h = (values[0] || []).map((s) => String(s).trim());
    const r = values[1] || [];
    const g = (c) => (h.includes(c) ? String(r[h.indexOf(c)] ?? '').trim() : '');
    if (isTrue(g('on'))) state = { on: true, until: g('until'), note: g('note'), by: g('updated_by'), at: g('updated_at'), source: 'sheet' };
  } catch { /* tab chưa có / lỗi đọc → coi như tắt (phần còn lại của app cũng sẽ báo lỗi Sheet) */ }
  cached = { state, at: Date.now() };
  return state;
}

/** Thông tin cho trang bảo trì (không lộ email người bật cho người ngoài). */
export function maintView(s, full = false) {
  const v = { on: !!s.on, until: s.until || '', note: s.note || '', source: s.source };
  return full ? { ...v, by: s.by || '', at: s.at || '' } : v;
}

/** Chặn người không phải kỹ thuật khi đang bảo trì. */
export function assertOpen(acc, s) {
  if (s?.on && !acc?.tech) throw new HttpError(503, 'Hệ thống đang bảo trì', { maintenance: maintView(s) });
}

/** Bật / tắt / đổi giờ kết thúc. body = { on: true, until: ISO, note } | { on: false } */
export async function setMaintenance(acc, body) {
  if (!acc?.tech) throw new HttpError(403, 'Chỉ kỹ thuật được bật / tắt bảo trì');
  if (fromEnv()) throw new HttpError(409, 'Đang bảo trì bằng biến môi trường MAINTENANCE trên Vercel – xoá biến đó rồi redeploy để tắt');
  const on = body?.on === true;
  let until = '';
  if (on) {
    const t = Date.parse(body.until);
    if (!Number.isFinite(t)) throw new HttpError(400, 'Nhập giờ dự kiến kết thúc bảo trì');
    if (t < Date.now() + 60_000) throw new HttpError(400, 'Giờ dự kiến kết thúc phải sau thời điểm hiện tại');
    if (t > Date.now() + MAX_DAYS * 86_400_000) throw new HttpError(400, `Giờ dự kiến kết thúc tối đa ${MAX_DAYS} ngày kể từ bây giờ`);
    until = new Date(t).toISOString();
  }
  if (!(await sheetTitles()).includes(MAINT_SHEET)) await addHeaderColumns(MAINT_SHEET, 0, MAINT_COLUMNS);
  await updateRanges(MAINT_SHEET, [{
    range: 'A2:E2',
    values: [[on ? 'TRUE' : 'FALSE', textCell(until), on ? textCell(body.note, 300) : '', acc.email, textCell(vnNow().stamp)]],
  }]);
  return maintenanceState(true);
}
