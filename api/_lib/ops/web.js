// API cho giao diện máy tính (/web/ – trước là project Thong_Ke_NSCN trên Cloudflare Pages).
// Dùng chung service account, cache bảng (data.js), đăng nhập Google và phân quyền nhà máy với app điện thoại
// → không cần cấu hình khoá riêng; Sheet không cần chia sẻ công khai.
//
//   GET /api/me                 → { email, name, perms, factory, factories }
//   GET /api/sheet/:name[?refresh=1]  (header X-Factory) → CSV của 1 bảng, đã thu hẹp theo nhà máy được phép
import { handler, send, HttpError } from '../util.js';
import { requireUser } from '../session.js';
import { cachedAt } from '../data.js';

// Tên bảng phía web → tên bảng trong data.js
export const WEB_TABLES = {
  mo_routing: 'mo_routing',
  mo: 'mo',
  mo_detail: 'mo_detail',
  product: 'product',
  bom_wood: 'bom_wood',
  pallet_log: 'pallet_log',
  works_list: 'works',
  to: 'to',
};
// Luôn đọc cùng 1 bộ bảng → các request song song của 1 lần tải trang gộp chung 1 lần gọi Google (data.js → inflight)
const ALL = [...new Set(Object.values(WEB_TABLES))];
const MIN_FORCE_INTERVAL = 30_000; // "Làm mới" chỉ đọc lại Google nếu bản trong cache cũ hơn 30 giây (tránh 429)

/** Tab web nào được hiện: báo cáo + phiếu cho mọi tài khoản đang active; kiểm tra dữ liệu cho kỹ thuật / quản trị. */
export function webPerms(acc) {
  const p = ['report', 'phieu'];
  if (acc.admin || acc.tech) p.push('audit');
  return p;
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Bảng (header + rows object) → CSV. Pallet Log trả mọi dòng (kể cả chờ xác nhận / đã xoá) – web tự lọc theo status. */
export function toCsv(tb) {
  const header = tb.header.filter(Boolean);
  const rows = tb.all || tb.rows;
  return [header, ...rows.map((r) => header.map((h) => r[h]))].map((r) => r.map(csvCell).join(',')).join('\n');
}

export const me = handler({
  async GET(req, res) {
    const { acc } = await requireUser(req);
    send(res, 200, { email: acc.email, name: acc.name, perms: webPerms(acc), factory: acc.factory, factories: acc.factories });
  },
});

export const sheet = handler({
  async GET(req, res) {
    const u = new URL(req.url || '/', 'http://x');
    const name = u.searchParams.get('name') || u.pathname.split('/').filter(Boolean).pop();
    const table = WEB_TABLES[name];
    if (!table) throw new HttpError(404, `Không có bảng "${name}"`);

    let fresh = [];
    if (u.searchParams.get('refresh') === '1') {
      const oldest = Math.min(...ALL.map(cachedAt));
      if (Date.now() - oldest > MIN_FORCE_INTERVAL) fresh = ALL;
    }
    const hit = cachedAt(table);
    // requireUser kiểm cookie trước khi đọc Sheet; t = đã thu hẹp theo nhà máy (X-Factory, chỉ nhận nhà máy được phép)
    const { t } = await requireUser(req, ALL, fresh);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Fetched-At', String(cachedAt(table) || Date.now()));
    res.setHeader('X-Cache', fresh.length ? 'REFRESH' : cachedAt(table) === hit ? 'HIT' : 'MISS');
    res.end(toCsv(t[table]));
  },
});
