// Test API của giao diện máy tính /web/ (api/_lib/ops/web.js qua api/admin.js) với Google giả lập.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

import { SHEETS, installFakeFetch, setupEnv, idToken } from './fake-google.js';

let auth, admin, toCsv;
before(async () => {
  installFakeFetch();
  setupEnv();
  auth = (await import('../api/auth.js')).default;
  admin = (await import('../api/admin.js')).default;
  ({ toCsv } = await import('../api/_lib/ops/web.js'));
});

async function call(fn, { method = 'GET', url = '/', body, cookie, headers = {} } = {}) {
  const req = { method, url, headers: { host: 'app.test', origin: 'https://app.test', cookie: cookie || '', ...headers }, body };
  const res = {
    statusCode: 200, headers: {}, body: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = b; },
  };
  await fn(req, res);
  const json = String(res.headers['content-type'] || '').includes('json') ? JSON.parse(res.body) : null;
  return { status: res.statusCode, headers: res.headers, body: res.body, json };
}

async function login(email) {
  const r = await call(auth, { method: 'POST', body: { credential: idToken(email) } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.headers['set-cookie'].split(';')[0];
}

test('/api/me: bắt buộc đăng nhập; quyền tab theo vai trò; nhà máy được phép', async () => {
  assert.equal((await call(admin, { url: '/api/admin?op=me' })).status, 401);

  const tk = await call(admin, { url: '/api/admin?op=me', cookie: await login('tk.sc@ns.vn') });
  assert.equal(tk.status, 200, tk.body);
  assert.equal(tk.json.email, 'tk.sc@ns.vn');
  assert.deepEqual(tk.json.perms, ['report', 'phieu']);
  assert.deepEqual(tk.json.factories, ['NS1']);

  const kt = await call(admin, { url: '/api/admin?op=me', cookie: await login('admin@ns.vn') });
  assert.deepEqual(kt.json.perms, ['report', 'phieu', 'audit']);
});

test('/api/sheet/:name: chưa đăng nhập 401, bảng lạ 404, trả CSV đúng tab', async () => {
  assert.equal((await call(admin, { url: '/api/admin?op=sheet&name=mo' })).status, 401);
  const cookie = await login('tk.sc@ns.vn');
  assert.equal((await call(admin, { url: '/api/admin?op=sheet&name=users', cookie })).status, 404);

  const mo = await call(admin, { url: '/api/admin?op=sheet&name=mo', cookie });
  assert.equal(mo.status, 200, mo.body);
  assert.match(mo.headers['content-type'], /text\/csv/);
  assert.ok(Number(mo.headers['x-fetched-at']) > 0);
  const lines = mo.body.split('\n');
  assert.equal(lines[0], SHEETS.MO[0].join(','));
  assert.equal(lines[1], SHEETS.MO[1].join(','));

  // works_list (tên phía web) → tab "Works List"
  const wl = await call(admin, { url: '/api/admin?op=sheet&name=works_list', cookie });
  assert.equal(wl.body.split('\n')[0], SHEETS['Works List'][0].join(','));

  // mọi bảng web đều đọc được
  for (const n of ['mo_routing', 'mo_detail', 'product', 'bom_wood', 'pallet_log', 'to']) {
    assert.equal((await call(admin, { url: `/api/admin?op=sheet&name=${n}`, cookie })).status, 200, n);
  }
});

test('/api/sheet: tài khoản đã khoá → 403', async () => {
  const cookie = await login('tk.lr@ns.vn');
  const u = SHEETS.Users.find((r) => r[0] === 'tk.lr@ns.vn');
  u[3] = 'FALSE';
  (await import('../api/_lib/data.js')).invalidate('users');
  try {
    assert.equal((await call(admin, { url: '/api/admin?op=sheet&name=mo', cookie })).status, 403);
  } finally {
    u[3] = 'TRUE';
    (await import('../api/_lib/data.js')).invalidate('users');
  }
});

test('toCsv: escape dấu phẩy, ngoặc kép, xuống dòng; Pallet Log trả mọi dòng (all)', () => {
  const tb = { header: ['a', '', 'b'], rows: [{ a: '1,5', b: 'x "y"' }], all: [{ a: '1,5', b: 'x "y"' }, { a: 'dòng\nhai', b: '' }] };
  assert.equal(toCsv(tb), 'a,b\n"1,5","x ""y"""\n"dòng\nhai",');
});
