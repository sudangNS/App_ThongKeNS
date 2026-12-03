// Test tích hợp các API với Google giả lập (không gọi mạng thật).
// Chạy: node --test test/
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

import { SHEETS, P, installFakeFetch, setupEnv, idToken } from './fake-google.js';

SHEETS.Users.push(['qd@ns.vn', 'Quản đốc A', 'Quản đốc', 'TRUE']);

/* ---------- Gọi handler như Vercel ---------- */
let handlers;
before(async () => {
  installFakeFetch();
  setupEnv();
  handlers = {
    auth: (await import('../api/auth.js')).default,
    scan: (await import('../api/scan.js')).default,
    output: (await import('../api/output.js')).default,
    pallet: (await import('../api/pallet.js')).default,
    handover: (await import('../api/handover.js')).default,
    review: (await import('../api/review.js')).default,
  };
});

async function call(name, { method = 'GET', url = '/', body, cookie } = {}) {
  const req = { method, url, headers: { host: 'app.test', origin: 'https://app.test', cookie: cookie || '' }, body };
  const res = {
    statusCode: 200, headers: {}, body: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = b; },
  };
  await handlers[name](req, res);
  return { status: res.statusCode, json: JSON.parse(res.body), headers: res.headers };
}

async function login(email) {
  const r = await call('auth', { method: 'POST', body: { credential: idToken(email) } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.headers['set-cookie'].split(';')[0];
}

const W2 = `${P}-W002`;

/* ---------- Test ---------- */

test('đăng nhập: chặn email ngoài Users, khoá, token sai aud', async () => {
  assert.equal((await call('auth', { method: 'POST', body: { credential: idToken('la@ns.vn') } })).status, 403);
  assert.equal((await call('auth', { method: 'POST', body: { credential: idToken('off@ns.vn') } })).status, 403);
  assert.equal((await call('auth', { method: 'POST', body: { credential: idToken('admin@ns.vn', { aud: 'khac' }) } })).status, 401);
  const tampered = idToken('tk.lr@ns.vn').replace(/\.[^.]+\./, `.${Buffer.from(JSON.stringify({ email: 'admin@ns.vn' })).toString('base64url')}.`);
  assert.equal((await call('auth', { method: 'POST', body: { credential: tampered } })).status, 401);
  assert.equal((await call('scan', { url: `/api/scan?code=${W2}-SC` })).status, 401);
});

test('GET /api/auth trả quyền theo tab To', async () => {
  const r = await call('auth', { cookie: await login('tk.sc@ns.vn') });
  assert.deepEqual(r.json.user.teams, ['SC']);
  assert.equal(r.json.user.admin, false);
  const a = await call('auth', { cookie: await login('admin@ns.vn') });
  assert.equal(a.json.user.admin, true);
});

test('quét QR: thông tin chi tiết, cụm, sản phẩm và công đoạn đúng tổ', async () => {
  const cookie = await login('tk.sc@ns.vn');
  const r = await call('scan', { url: `/api/scan?code=${W2.toLowerCase()}-sc&log=1`, cookie });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const c = r.json;
  assert.equal(c.team.code, 'SC');
  assert.equal(c.team.name, 'Tổ Sơ chế');
  assert.deepEqual(c.teamSteps.map((s) => s.stage), ['Cắt thô', 'Rong']);
  assert.equal(c.part.code, '165698559-C3S-01-01');
  assert.equal(c.part.size, '30 × 60 × 700 mm');
  assert.equal(c.cum.name, 'Cụm hông');
  assert.equal(c.cum.children.length, 1);
  assert.equal(c.product.name, 'Zamora Lounge Chair (Bohus)');
  assert.equal(c.product.customer, '2 CONNECT / BOHUS');
  assert.equal(c.canWrite, true);
  assert.equal(SHEETS.Scan.length, 2);
  assert.equal(SHEETS.Scan[1][1], `${W2}-S01`);

  const tc = await call('scan', { url: `/api/scan?code=${W2}-TC`, cookie });
  assert.deepEqual(tc.json.teamSteps.map((s) => s.stage), ['Bào 4 mặt', 'Cắt tinh']);
  assert.equal(tc.json.canWrite, false);
  assert.equal(tc.json.teamSteps[0].prevStage, 'Rong');

  const lr = await call('scan', { url: `/api/scan?code=${W2}-LR`, cookie });
  assert.equal(lr.status, 404);
  assert.deepEqual(lr.json.groups.map((g) => g.code), ['SC', 'TC']);
  assert.equal(lr.json.partRef, W2);

  const none = await call('scan', { url: `/api/scan?code=${W2}`, cookie });
  assert.equal(none.json.team, null);
  assert.equal(none.json.groups.length, 2);

  const dm = await call('scan', { url: `/api/scan?code=${P}-W001-DM`, cookie: await login('admin@ns.vn') });
  assert.deepEqual(dm.json.teamSteps.map((s) => s.stage), ['Nhúng dầu']);
});

test('nhập nhiều công đoạn cùng lúc với pallet mới', async () => {
  const cookie = await login('tk.sc@ns.vn');
  const r = await call('output', {
    method: 'POST', cookie,
    body: {
      action: 'add', code: `${W2}-SC`, new_pallet: { no: '1/3', lot_go: '=HACK()' }, worker: 'Tổ A', note: 'ca sáng',
      entries: [{ id: `${W2}-S01`, qty: 100 }, { id: `${W2}-S02`, qty: 100 }],
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(SHEETS.Pallet.length, 2);
  const pal = SHEETS.Pallet[1];
  assert.equal(pal[2], '1/3');           // số pallet giữ dạng chữ
  assert.equal(pal[3], '=HACK()');      // được ghi dạng chữ (có ' phía trước), không chạy công thức
  assert.equal(pal[5], 'Đang làm');
  assert.equal(SHEETS['Pallet Log'].length, 3);
  const log = SHEETS['Pallet Log'][1];
  assert.equal(log[1], pal[0]);
  assert.match(log[3], /^\d{2}\/\d{2}\/\d{4}$/);
  assert.equal(log[7], '100');
  // Sheet cũ chưa có cột trạng thái → app tự thêm cột; dòng mới = Chờ xác nhận, chưa tính
  const hd = SHEETS['Pallet Log'][0];
  for (const c of ['status', 'confirmed_by', 'confirmed_at', 'approved_by', 'approved_at', 'updated_by', 'updated_at', 'review_note']) assert.ok(hd.includes(c), c);
  assert.equal(log[hd.indexOf('status')], 'Chờ xác nhận');
  const ctx = r.json.context;
  assert.deepEqual(ctx.teamSteps.map((s) => s.done), [0, 0]);
  assert.deepEqual(ctx.teamSteps.map((s) => s.pending), [100, 100]);
  assert.equal(ctx.pallets[0].qty, 200);
  assert.equal(ctx.pallets[0].pending, 2);
  // Quản lý (Kỹ thuật = tổ trưởng mọi tổ) xác nhận → tính
  const ids = ctx.logs.filter((l) => l.state === 'pending').map((l) => l.id);
  const c = await call('review', { method: 'POST', cookie: await login('admin@ns.vn'), body: { action: 'confirm', ids } });
  assert.equal(c.status, 200, JSON.stringify(c.json));
  const after = await call('scan', { url: `/api/scan?code=${W2}-SC`, cookie });
  assert.deepEqual(after.json.teamSteps.map((s) => s.done), [100, 100]);
});

test('cảnh báo vượt công đoạn trước cần xác nhận; chặn công đoạn của tổ khác', async () => {
  const cookie = await login('tk.sc@ns.vn');
  const scan = await call('scan', { url: `/api/scan?code=${W2}-SC`, cookie });
  // Mã in trên phiếu dùng team_id: "…-T-SC" phải ra cùng chi tiết + tổ
  const printed = await call('scan', { url: `/api/scan?code=${W2}-T-SC`, cookie });
  assert.equal(printed.status, 200, JSON.stringify(printed.json));
  assert.equal(printed.json.team.code, 'SC');
  assert.deepEqual(printed.json.teamSteps.map((s) => s.id), scan.json.teamSteps.map((s) => s.id));
  const pallet = scan.json.pallets[0].id;
  const body = { action: 'add', code: `${W2}-SC`, pallet_id: pallet, entries: [{ id: `${W2}-S02`, qty: 50 }] };
  const w = await call('output', { method: 'POST', cookie, body });
  assert.equal(w.status, 409);
  assert.match(w.json.warnings[0], /Cắt thô/);
  assert.equal(SHEETS['Pallet Log'].length, 3);
  const ok = await call('output', { method: 'POST', cookie, body: { ...body, confirm: true } });
  assert.equal(ok.status, 200);
  assert.equal(SHEETS['Pallet Log'].length, 4);

  const cross = await call('output', { method: 'POST', cookie, body: { ...body, entries: [{ id: `${W2}-S03`, qty: 5 }] } });
  assert.equal(cross.status, 400);
  const neg = await call('output', { method: 'POST', cookie, body: { ...body, entries: [{ id: `${W2}-S01`, qty: -5 }] } });
  assert.equal(neg.status, 400);
  const future = await call('output', { method: 'POST', cookie, body: { ...body, work_date: '2099-01-01', confirm: true } });
  assert.equal(future.status, 400);
  const dup = await call('output', { method: 'POST', cookie, body: { ...body, pallet_id: undefined, new_pallet: { no: '1/3' } } });
  assert.equal(dup.status, 400);
});

test('không có quyền tổ → không được nhập', async () => {
  const cookie = await login('tk.lr@ns.vn');
  const r = await call('output', { method: 'POST', cookie, body: { action: 'add', code: `${W2}-SC`, new_pallet: { no: '9' }, entries: [{ id: `${W2}-S01`, qty: 1 }] } });
  assert.equal(r.status, 403);
});

test('sửa / xoá: thống kê chỉ trước khi tổ trưởng xác nhận; sau đó chỉ kỹ thuật', async () => {
  const cookie = await login('tk.sc@ns.vn');
  const admin = await login('admin@ns.vn'); // Kỹ thuật
  const qd = await login('qd@ns.vn');       // Quản đốc: duyệt được, không sửa dòng đã xác nhận
  const code = `${W2}-SC`;
  const hd = SHEETS['Pallet Log'][0];
  const rowOf = (id) => SHEETS['Pallet Log'].find((r) => r[hd.indexOf('log_id')] === id);
  let ctx = (await call('scan', { url: `/api/scan?code=${code}`, cookie })).json;
  const pend = ctx.logs.find((l) => l.state === 'pending'); // dòng Rong 50 của test trước
  const conf = ctx.logs.find((l) => l.state === 'confirmed');
  assert.ok(pend.canEdit && pend.canDelete);
  assert.ok(!conf.canEdit && !conf.canDelete);

  // Thống kê sửa dòng chờ xác nhận
  const e = await call('output', { method: 'POST', cookie, body: { action: 'edit', code, log_id: pend.id, qty: 40, worker: 'Tổ B', note: 'sửa', work_date: ctx.today } });
  assert.equal(e.status, 200, JSON.stringify(e.json));
  assert.equal(rowOf(pend.id)[hd.indexOf('qty')], '40');
  assert.equal(rowOf(pend.id)[hd.indexOf('updated_by')], 'tk.sc@ns.vn');
  assert.equal((await call('output', { method: 'POST', cookie, body: { action: 'edit', code, log_id: pend.id, qty: 0 } })).status, 400);
  // Thống kê không sửa / xoá được dòng đã xác nhận; quản đốc cũng không
  assert.equal((await call('output', { method: 'POST', cookie, body: { action: 'edit', code, log_id: conf.id, qty: 1 } })).status, 403);
  assert.equal((await call('output', { method: 'POST', cookie, body: { action: 'delete', code, log_id: conf.id } })).status, 403);
  assert.equal((await call('output', { method: 'POST', cookie: qd, body: { action: 'edit', code, log_id: conf.id, qty: 1 } })).status, 403);
  // Kỹ thuật sửa được dòng đã xác nhận (giữ trạng thái) – bắt buộc lý do, ghi tab lịch sử
  assert.equal((await call('output', { method: 'POST', cookie: admin, body: { action: 'edit', code, log_id: conf.id, qty: 99 } })).status, 400);
  const k = await call('output', { method: 'POST', cookie: admin, body: { action: 'edit', code, log_id: conf.id, qty: 99, reason: 'đếm lại pallet' } });
  assert.equal(k.status, 200, JSON.stringify(k.json));
  assert.equal(rowOf(conf.id)[hd.indexOf('status')], 'Đã xác nhận');
  assert.match(rowOf(conf.id)[hd.indexOf('edit_note')], /SL: 100 → 99/);
  const H = SHEETS['Pallet Log History'];
  assert.ok(H, 'app tự tạo tab Pallet Log History');
  const hh = H[0];
  const last = H.at(-1);
  assert.equal(last[hh.indexOf('log_id')], conf.id);
  assert.equal(last[hh.indexOf('action')], 'Sửa');
  assert.equal(last[hh.indexOf('status_before')], 'Đã xác nhận');
  assert.match(last[hh.indexOf('changes')], /SL: 100 → 99/);
  assert.equal(last[hh.indexOf('reason')], 'đếm lại pallet');
  assert.equal(last[hh.indexOf('by')], 'admin@ns.vn');
  assert.equal(H.filter((r) => r[hh.indexOf('log_id')] === pend.id).length, 1, 'thống kê sửa dòng chờ cũng ghi lịch sử');
  assert.equal((await call('output', { method: 'POST', cookie: admin, body: { action: 'edit', code, log_id: conf.id, qty: 99, reason: 'xx x' } })).status, 400, 'không đổi gì');
  assert.equal(k.json.context.teamSteps.find((s) => s.id === conf.step).done, 99);

  // Thống kê xoá dòng chờ: status = Đã xoá, dòng vẫn còn trong Sheet; xoá lần 2 bị chặn
  const n = SHEETS['Pallet Log'].length;
  const d = await call('output', { method: 'POST', cookie, body: { action: 'delete', code, log_id: pend.id } });
  assert.equal(d.status, 200, JSON.stringify(d.json));
  assert.equal(SHEETS['Pallet Log'].length, n);
  assert.equal(rowOf(pend.id)[hd.indexOf('status')], 'Đã xoá');
  assert.equal((await call('output', { method: 'POST', cookie, body: { action: 'delete', code, log_id: pend.id } })).status, 400);

  // Quản đốc duyệt được; thống kê không
  const ids = d.json.context.logs.filter((l) => l.state === 'confirmed').map((l) => l.id);
  assert.equal((await call('review', { method: 'POST', cookie, body: { action: 'approve', ids } })).status, 403);
  const ap = await call('review', { method: 'POST', cookie: qd, body: { action: 'approve', ids } });
  assert.equal(ap.status, 200, JSON.stringify(ap.json));
  // Dòng đã duyệt: thống kê không sửa được, kỹ thuật xoá được
  assert.equal((await call('output', { method: 'POST', cookie, body: { action: 'edit', code, log_id: ids[0], qty: 5 } })).status, 403);
  assert.equal((await call('output', { method: 'POST', cookie: admin, body: { action: 'delete', code, log_id: ids[0] } })).status, 400);
  assert.equal((await call('output', { method: 'POST', cookie: admin, body: { action: 'delete', code, log_id: ids[0], reason: 'nhập trùng' } })).status, 200);
  assert.equal(SHEETS['Pallet Log History'].at(-1)[SHEETS['Pallet Log History'][0].indexOf('action')], 'Xoá');

  // Đóng pallet: còn tổ sau → phải Giao; dòng chờ chặn giao
  ctx = (await call('scan', { url: `/api/scan?code=${code}`, cookie })).json;
  const pid = ctx.pallets[0].id;
  assert.equal((await call('pallet', { method: 'POST', cookie, body: { code, pallet_id: pid, action: 'close' } })).status, 400);
  const add = await call('output', { method: 'POST', cookie, body: { action: 'add', code, pallet_id: pid, entries: [{ id: `${W2}-S02`, qty: 1 }], confirm: true } });
  assert.equal(add.status, 200, JSON.stringify(add.json));
  assert.equal((await call('handover', { method: 'POST', cookie: admin, body: { action: 'deliver', pallet_id: pid } })).status, 400);
  const newLog = add.json.context.logs.find((l) => l.state === 'pending').id;
  assert.equal((await call('review', { method: 'POST', cookie: admin, body: { action: 'confirm', ids: [newLog] } })).status, 200);
  const dv = await call('handover', { method: 'POST', cookie: admin, body: { action: 'deliver', pallet_id: pid } });
  assert.equal(dv.status, 200, JSON.stringify(dv.json));
  assert.equal(SHEETS.Pallet[1][5], 'Chờ nhận');
  const more = await call('output', { method: 'POST', cookie, body: { action: 'add', code, pallet_id: pid, entries: [{ id: `${W2}-S01`, qty: 1 }] } });
  assert.equal(more.status, 400);
  assert.equal((await call('pallet', { method: 'POST', cookie, body: { code, pallet_id: pid, action: 'reopen' } })).status, 403);
});

test('tổ trưởng nhiều người (tổ trưởng, tổ phó cách nhau dấu phẩy); người kiêm thống kê vẫn phải xác nhận riêng', async () => {
  const to = SHEETS.To.find((r) => r[0] === 'T-LR');
  to[2] = 'tt.lr@ns.vn, tp.lr@ns.vn';
  to[4] = 'tp.lr@ns.vn';
  SHEETS.Users.push(['tt.lr@ns.vn', 'TT LR', 'Tổ trưởng', 'TRUE'], ['tp.lr@ns.vn', 'TP LR', 'Tổ phó', 'TRUE']);
  (await import('../api/_lib/data.js')).invalidate('to'); // tab To cache 2 phút trong function
  const tt = await call('auth', { cookie: await login('tt.lr@ns.vn') });
  assert.deepEqual(tt.json.user.leadTeams, ['LR']);
  const tp = await call('auth', { cookie: await login('tp.lr@ns.vn') });
  assert.deepEqual(tp.json.user.leadTeams, ['LR']);
  assert.deepEqual(tp.json.user.statTeams, ['LR']);
  // Tổ phó kiêm thống kê: nhập xong vẫn "Chờ xác nhận", phải bấm xác nhận riêng
  const ck = await login('tp.lr@ns.vn');
  const code = `${P}-SP-LR`;
  const ctx = (await call('scan', { url: `/api/scan?code=${code}`, cookie: ck })).json;
  assert.equal(ctx.canWrite && ctx.canConfirm, true);
  const a = await call('output', { method: 'POST', cookie: ck, body: { action: 'add', code, new_pallet: { no: 'LR1' }, entries: [{ id: ctx.teamSteps[0].id, qty: 2 }], confirm: true } });
  assert.equal(a.status, 200, JSON.stringify(a.json));
  const line = a.json.context.logs.find((l) => l.state === 'pending');
  assert.ok(line && line.canConfirm);
  const c = await call('review', { method: 'POST', cookie: ck, body: { action: 'confirm', ids: [line.id] } });
  assert.equal(c.status, 200, JSON.stringify(c.json));
});

test('chặn request ghi từ trang khác (CSRF)', async () => {
  const cookie = await login('tk.sc@ns.vn');
  const req = { method: 'POST', url: '/', headers: { host: 'app.test', origin: 'https://evil.test', cookie }, body: {} };
  const res = { statusCode: 0, setHeader() {}, end(b) { this.body = b; } };
  await handlers.output(req, res);
  assert.equal(res.statusCode, 403);
});
