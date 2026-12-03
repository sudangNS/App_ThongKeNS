// Chế độ bảo trì: kỹ thuật bật (bắt buộc giờ kết thúc) → mọi request khác 503 + thông tin trang bảo trì; kỹ thuật vẫn dùng được.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { SHEETS, P, installFakeFetch, setupEnv, idToken } from './fake-google.js';
// health / maintenance / migrate chạy chung function api/admin.js (giới hạn 12 function của Vercel Hobby)
const viaAdmin = (op) => async (req, res) => {
  const admin = (await import('../api/admin.js')).default;
  const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  return admin({ ...req, url: `/api/${op}${q}` }, res);
};

let h;
before(async () => {
  installFakeFetch();
  setupEnv();
  h = {};
  for (const n of ['auth', 'scan', 'maintenance', 'health']) h[n] = (['migrate', 'maintenance', 'health'].includes(n) ? viaAdmin(n) : (await import(`../api/${n}.js`)).default);
});
async function call(name, { method = 'GET', url = '/', body, cookie } = {}) {
  const req = { method, url, headers: { host: 'app.test', origin: 'https://app.test', cookie: cookie || '' }, body };
  const res = { statusCode: 200, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } };
  await h[name](req, res);
  return { status: res.statusCode, json: JSON.parse(res.body), headers: res.headers };
}
async function as(email) {
  const r = await call('auth', { method: 'POST', body: { credential: idToken(email) } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.headers['set-cookie'].split(';')[0];
}
const scan = (cookie) => call('scan', { url: `/api/scan?code=${P}-W002`, cookie });

test('bảo trì: bật / chặn / kỹ thuật vẫn vào / tắt', async () => {
  const kt = await as('admin@ns.vn');   // Kỹ thuật
  const tk = await as('tk.sc@ns.vn');   // Thống kê
  assert.equal((await scan(tk)).status, 200);
  assert.equal((await call('maintenance')).json.maintenance.on, false);

  // Chỉ kỹ thuật bật được; bắt buộc giờ kết thúc trong tương lai
  const until = new Date(Date.now() + 2 * 3600_000).toISOString();
  assert.equal((await call('maintenance', { method: 'POST', cookie: tk, body: { on: true, until } })).status, 403);
  assert.equal((await call('maintenance', { method: 'POST', cookie: kt, body: { on: true } })).status, 400);
  assert.equal((await call('maintenance', { method: 'POST', cookie: kt, body: { on: true, until: new Date(Date.now() - 60_000).toISOString() } })).status, 400);
  const on = await call('maintenance', { method: 'POST', cookie: kt, body: { on: true, until, note: 'Nâng cấp duyệt SL' } });
  assert.equal(on.status, 200, JSON.stringify(on.json));
  assert.equal(on.json.maintenance.on, true);
  assert.equal(on.json.maintenance.until, until);
  assert.equal(on.json.maintenance.by, 'admin@ns.vn');
  assert.deepEqual(SHEETS.Maintenance[0], ['on', 'until', 'note', 'updated_by', 'updated_at']);

  // Người dùng thường: 503 + thông tin cho trang bảo trì (không lộ người bật)
  const blocked = await scan(tk);
  assert.equal(blocked.status, 503);
  assert.deepEqual(blocked.json.maintenance, { on: true, until, note: 'Nâng cấp duyệt SL', source: 'sheet' });
  // Chưa đăng nhập: auth GET trả trạng thái bảo trì; trang công khai cũng vậy
  assert.equal((await call('auth')).json.maintenance.on, true);
  assert.equal((await call('maintenance')).json.maintenance.until, until);
  // Vẫn đăng nhập được (để kỹ thuật vào), app tự hiện trang bảo trì cho người không phải kỹ thuật
  const login = await call('auth', { method: 'POST', body: { credential: idToken('tk.sc@ns.vn') } });
  assert.equal(login.status, 200);
  assert.equal(login.json.maintenance.on, true);
  assert.equal(login.json.user.tech, false);
  // Kỹ thuật dùng app bình thường
  assert.equal((await scan(kt)).status, 200);
  // Kiểm tra cấu hình vẫn mở
  assert.equal((await call('health')).status, 200);

  // Tắt → dùng lại ngay (máy chủ ghi đọc lại không chờ cache)
  const off = await call('maintenance', { method: 'POST', cookie: kt, body: { on: false } });
  assert.equal(off.json.maintenance.on, false);
  assert.equal((await scan(tk)).status, 200);
});

test('bảo trì bằng biến môi trường (khi Sheet hỏng): chặn, không tắt được từ app', async () => {
  const kt = await as('admin@ns.vn');
  const tk = await as('tk.sc@ns.vn');
  process.env.MAINTENANCE = '1';
  process.env.MAINTENANCE_UNTIL = '2026-12-31T10:00:00Z';
  try {
    const r = await scan(tk);
    assert.equal(r.status, 503);
    assert.equal(r.json.maintenance.source, 'env');
    assert.equal(r.json.maintenance.until, '2026-12-31T10:00:00.000Z');
    assert.equal((await call('maintenance', { method: 'POST', cookie: kt, body: { on: false } })).status, 409);
  } finally {
    delete process.env.MAINTENANCE;
    delete process.env.MAINTENANCE_UNTIL;
  }
  assert.equal((await scan(tk)).status, 200);
});
