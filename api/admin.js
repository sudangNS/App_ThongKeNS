// Gộp các API ít dùng vào 1 serverless function – gói Vercel Hobby giới hạn 12 function / deploy
// (mỗi file api/*.js = 1 function; test/limits.test.js chặn vượt giới hạn).
// Đường dẫn cũ giữ nguyên nhờ rewrites trong vercel.json:
//   /api/health      → api/_lib/ops/health.js       (kiểm tra cấu hình)
//   /api/maintenance → api/_lib/ops/maintenance.js  (chế độ bảo trì)
//   /api/migrate     → api/_lib/ops/migrate.js      (chuyển đổi dữ liệu cũ – xoá lần deploy sau)
//   /api/me, /api/sheet/:name → api/_lib/ops/web.js (giao diện máy tính /web/)
import { send } from './_lib/util.js';
import health from './_lib/ops/health.js';
import maintenance from './_lib/ops/maintenance.js';
import migrate from './_lib/ops/migrate.js';
import { me, sheet } from './_lib/ops/web.js';

const OPS = { health, maintenance, migrate, me, sheet };

/** Tên thao tác: ?op=… (rewrite) hoặc đoạn cuối đường dẫn (/api/maintenance). */
export function opOf(req) {
  const u = new URL(req.url || '/', 'http://x');
  return u.searchParams.get('op') || u.pathname.split('/').filter(Boolean).pop() || '';
}

export default async function admin(req, res) {
  const fn = OPS[opOf(req)];
  if (!fn) return send(res, 404, { error: 'Không có API này' });
  return fn(req, res);
}
