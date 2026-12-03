// NS1 / NS2 chung 1 Sheet (cột factory) + chuyển đổi dữ liệu Pallet Log cũ.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { SHEETS, P, installFakeFetch, setupEnv, idToken } from './fake-google.js';
// health / maintenance / migrate chạy chung function api/admin.js (giới hạn 12 function của Vercel Hobby)
const viaAdmin = (op) => async (req, res) => {
  const admin = (await import('../api/admin.js')).default;
  const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  return admin({ ...req, url: `/api/${op}${q}` }, res);
};

/* ---------- Dữ liệu: LSX-02-1626 thuộc NS1 (ô nha_may trống), LSX-09-0001 thuộc NS2.
   Cột MO.factory cũ (ghi sai) bị bỏ qua: LSX-09-0001 ghi factory = NS1 nhưng nha_may = NS2 → NS2. ---------- */
const P2 = 'LSX-09-0001-01';
const copy = SHEETS['MO Routing'].slice(1).map((r) => r.map((v) => String(v).replaceAll(P, P2).replace('LSX-02-1626', 'LSX-09-0001')));
SHEETS['MO Routing'].push(...copy);
SHEETS.MO[0].push('factory', 'nha_may');
SHEETS.MO.push(['LSX-09-0001', '09/0001', 'KH NS2', '', '2026-12-30', 'NS1', 'NS2']);
SHEETS['MO Detail'].push([P2, 'LSX-09-0001', '1', 'SP002', '107-900-0003', 'Zamora NS2', 'Cái', '100', '2026-12-30']);
// Phân quyền riêng: tổ SC của NS1 và NS2 có thống kê / tổ trưởng khác nhau
SHEETS.To = [['team_id', 'team_name', 'manager_email', 'note', 'thong_ke_emails', 'nha_may'],
  ['T-SC', 'Tổ Sơ chế', 'tt1@ns.vn', '', 'tk1@ns.vn', ''], ['T-TC', 'Tổ Tinh chế', 'tt1@ns.vn', '', 'tk1@ns.vn', ''],
  ['T-SC', 'Tổ Sơ chế NS2', 'tt2@ns.vn, tp2@ns.vn', '', 'tk2@ns.vn, tk1@ns.vn', 'NS2'], ['T-TC', 'Tổ Tinh chế NS2', 'tt2@ns.vn', '', 'tk2@ns.vn', 'NS2']];
SHEETS.Users = [['email', 'full_name', 'role', 'active', 'note', 'nha_may'],
  ['kt@ns.vn', 'KT', 'Kỹ thuật', 'TRUE', '', 'NS1, NS2'], ['qd@ns.vn', 'QĐ', 'Quản đốc', 'TRUE', '', 'NS1, NS2'],
  ['tk1@ns.vn', 'TK 1', 'Thống kê', 'TRUE', '', ''], ['tk1@ns.vn', 'TK 1', 'Thống kê', 'TRUE', '', 'NS2'],
  ['tt1@ns.vn', 'TT 1', 'Tổ trưởng', 'TRUE', '', ''],
  ['tk2@ns.vn', 'TK 2', 'Thống kê', 'TRUE', '', 'NS2'], ['tt2@ns.vn', 'TT 2', 'Tổ trưởng', 'TRUE', '', 'NS2'], ['tp2@ns.vn', 'TP 2', 'Tổ phó', 'TRUE', '', 'NS2']];
// Pallet Log cũ (chưa có cột trạng thái): 1 dòng thường, 1 cặp huỷ kiểu cũ, 1 cặp chuyển LSX
const W2 = `${P}-W002`;
SHEETS['Pallet Log'].push(
  ['a1', '', `${W2}-S01`, '01/12/2026', '', '', '', '10', '', 'tk1@ns.vn', '01/12/2026 08:00:00'],
  ['a2', '', `${W2}-S01`, '01/12/2026', '', '', '', '5', '', 'tk1@ns.vn', '01/12/2026 08:10:00'],
  ['a3', '', `${W2}-S01`, '01/12/2026', '', '', '', '-5', 'HUỶ a2 – TK 1', 'tk1@ns.vn', '01/12/2026 08:20:00'],
  ['a4', '', `${W2}-S01`, '02/12/2026', '', '', '', '-2', 'CHUYỂN x1 → 02/1826', 'tk1@ns.vn', '02/12/2026 09:00:00'],
  ['b1', '', `${P2}-W002-S01`, '02/12/2026', '', '', '', '7', '', 'tk2@ns.vn', '02/12/2026 09:00:00'],
);

let h;
before(async () => {
  installFakeFetch();
  setupEnv();
  h = {};
  for (const n of ['auth', 'scan', 'output', 'review', 'migrate', 'report']) h[n] = (['migrate', 'maintenance', 'health'].includes(n) ? viaAdmin(n) : (await import(`../api/${n}.js`)).default);
});
async function call(name, { method = 'GET', url = '/', body, cookie, factory } = {}) {
  const headers = { host: 'app.test', origin: 'https://app.test', cookie: cookie || '' };
  if (factory) headers['x-factory'] = factory;
  const req = { method, url, headers, body };
  const res = { statusCode: 200, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } };
  await h[name](req, res);
  return { status: res.statusCode, json: JSON.parse(res.body), headers: res.headers };
}
const cookies = {};
async function as(email) {
  if (cookies[email]) return cookies[email];
  const r = await call('auth', { method: 'POST', body: { credential: idToken(email) } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return (cookies[email] = r.headers['set-cookie'].split(';')[0]);
}
const hd = () => SHEETS['Pallet Log'][0];
const rowOf = (id) => SHEETS['Pallet Log'].find((r) => r[0] === id);
const col = (id, c) => rowOf(id)[hd().indexOf(c)] ?? '';

test('NS1 / NS2: chọn nhà máy theo quyền, dữ liệu và phân quyền tách riêng', async () => {
  const tk1 = await as('tk1@ns.vn');
  const a = await call('auth', { cookie: tk1 });
  assert.deepEqual(a.json.user.factories, ['NS1', 'NS2']);
  assert.equal(a.json.user.factory, 'NS1');                       // mặc định nhà máy đầu
  const b = await call('auth', { cookie: tk1, factory: 'NS2' });
  assert.equal(b.json.user.factory, 'NS2');
  assert.deepEqual(b.json.user.statTeams, ['SC']);                // NS2: tk1 chỉ thống kê SC
  assert.deepEqual(a.json.user.statTeams.sort(), ['SC', 'TC']);   // NS1: SC + TC
  // Người chỉ có quyền NS2 xin NS1 → vẫn NS2
  const tk2 = await as('tk2@ns.vn');
  const c = await call('auth', { cookie: tk2, factory: 'NS1' });
  assert.deepEqual(c.json.user.factories, ['NS2']);
  assert.equal(c.json.user.factory, 'NS2');
  // Tổ trưởng NS1 không đăng nhập được nhà máy NS2
  assert.deepEqual((await call('auth', { cookie: await as('tt1@ns.vn'), factory: 'NS2' })).json.user.factories, ['NS1']);

  // Mã của LSX NS2 không mở được khi đang ở NS1; mở được ở NS2
  assert.equal((await call('scan', { url: `/api/scan?code=${P2}-W002-SC`, cookie: tk1 })).status, 404);
  const s2 = await call('scan', { url: `/api/scan?code=${P2}-W002-SC`, cookie: tk1, factory: 'NS2' });
  assert.equal(s2.status, 200, JSON.stringify(s2.json));
  assert.equal(s2.json.team.name, 'Tổ Sơ chế NS2');
  assert.equal(s2.json.canWrite, true);
  // Nhập ở NS2: dòng ghi factory = NS2; tổ phó NS2 xác nhận được, tổ trưởng NS1 thì không thấy
  const add = await call('output', { method: 'POST', cookie: tk1, factory: 'NS2', body: { action: 'add', code: `${P2}-W002-SC`, new_pallet: { no: 'N2-1' }, entries: [{ id: `${P2}-W002-S01`, qty: 3 }], confirm: true } });
  assert.equal(add.status, 200, JSON.stringify(add.json));
  const line = add.json.context.logs.find((l) => l.state === 'pending');
  assert.equal(col(line.id, 'nha_may'), 'NS2');
  assert.equal((await call('review', { cookie: await as('tt1@ns.vn') })).json.pending.length, 0);
  const tp = await call('review', { cookie: await as('tp2@ns.vn'), factory: 'NS2' });
  assert.ok(tp.json.pending.some((x) => x.id === line.id));
  assert.equal((await call('review', { method: 'POST', cookie: await as('tt1@ns.vn'), body: { action: 'confirm', ids: [line.id] } })).status, 404); // NS1 không thấy dòng NS2
  const ok = await call('review', { method: 'POST', cookie: await as('tp2@ns.vn'), factory: 'NS2', body: { action: 'confirm', ids: [line.id] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
});

test('chuyển đổi dữ liệu cũ: chạy thử, ghi, chạy lại không đổi gì; chỉ kỹ thuật', async () => {
  const kt = await as('kt@ns.vn');
  assert.equal((await call('migrate', { cookie: await as('qd@ns.vn') })).status, 403);
  const dry = await call('migrate', { cookie: kt });
  assert.equal(dry.status, 200, JSON.stringify(dry.json));
  const s = dry.json.summary;
  assert.equal(s.confirmed, 2);       // a1, b1
  assert.equal(s.deleted, 2);         // a2 + dòng âm a3
  assert.equal(s.transfer, 1);        // a4
  assert.equal(s.days, 2);
  assert.equal(col('a1', 'status'), '', 'chạy thử không ghi');
  assert.equal((await call('migrate', { method: 'POST', cookie: kt, body: { apply: true, expect: s.rows + 1 } })).status, 409);
  const run = await call('migrate', { method: 'POST', cookie: kt, body: { apply: true, expect: s.rows } });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  assert.equal(run.json.remaining, 0);
  assert.equal(col('a1', 'status'), 'Đã xác nhận');
  assert.equal(col('a1', 'confirmed_by'), 'Dữ liệu cũ');
  assert.equal(col('a1', 'nha_may'), 'NS1');
  assert.equal(col('a2', 'status'), 'Đã xoá');
  assert.equal(col('a3', 'status'), 'Đã xoá');
  assert.equal(col('a4', 'status'), 'Đã duyệt');
  assert.equal(col('b1', 'nha_may'), 'NS2');
  // Dòng mới đã có trạng thái → không bị đụng
  const again = await call('migrate', { cookie: kt });
  assert.equal(again.json.summary.rows, 0);
  // Sau chuyển đổi: KT thấy ngày 01/12 chờ duyệt ở NS1 (a1), NS2 thấy ngày 02/12 (b1)
  const r1 = await call('review', { cookie: kt });
  assert.ok(r1.json.days.some((d) => d.date === '2026-12-01' && d.lines === 1));
  assert.ok(!r1.json.days.some((d) => d.date === '2026-12-02'));
  const r2 = await call('review', { cookie: kt, factory: 'NS2' });
  assert.ok(r2.json.days.some((d) => d.date === '2026-12-02'));
  const ap = await call('review', { method: 'POST', cookie: kt, body: { action: 'approve_day', date: '2026-12-01', expect: 1 } });
  assert.equal(ap.status, 200, JSON.stringify(ap.json));
  assert.equal(col('a1', 'status'), 'Đã duyệt');
  assert.equal(col('b1', 'status'), 'Đã xác nhận', 'duyệt ngày ở NS1 không đụng NS2');
});
