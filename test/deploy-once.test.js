// Script chạy 1 lần khi deploy (scripts/deploy-once.mjs) – XOÁ CÙNG SCRIPT Ở LẦN DEPLOY SAU.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { SHEETS, P, installFakeFetch, setupEnv } from './fake-google.js';

const W2 = `${P}-W002-S01`;
SHEETS['Pallet Log'].push(
  ['a1', '', W2, '01/12/2026', '', '', '', '10', '', 'tk@ns.vn', '01/12/2026 08:00:00'],
  ['a2', '', W2, '01/12/2026', '', '', '', '5', '', 'tk@ns.vn', '01/12/2026 08:10:00'],
  ['a3', '', W2, '01/12/2026', '', '', '', '-5', 'HUỶ a2 – TK', 'tk@ns.vn', '01/12/2026 08:20:00'],
);
const snapshot = (tab) => JSON.stringify(SHEETS[tab]);

let deployOnce;
before(async () => {
  installFakeFetch();
  setupEnv();
  ({ deployOnce } = await import('../scripts/deploy-once.mjs'));
});

test('chạy thử: báo việc sẽ làm, không ghi gì', async () => {
  const before = Object.fromEntries(['MO', 'Users', 'To', 'Works List', 'Pallet Log'].map((t) => [t, snapshot(t)]));
  const r = await deployOnce();
  assert.equal(r.apply, false);
  for (const t of Object.keys(before)) assert.equal(snapshot(t), before[t], `${t} bị ghi khi chạy thử`);
  assert.ok(!('Pallet Log History' in SHEETS));
  const by = Object.fromEntries(r.columns.map((c) => [c.sheet, c]));
  for (const t of ['MO', 'Users', 'To', 'Works List']) assert.deepEqual(by[t].missing, ['nha_may']);
  assert.equal(by['Pallet Log History'].note, 'tạo tab');
  assert.equal(r.legacy.rows, 3);
});

test('ghi: thêm cột nha_may (ô trống), cột trạng thái, tab lịch sử, chuyển đổi dòng cũ; chạy lại không đổi gì', async () => {
  const moRows = SHEETS.MO.length;
  const r = await deployOnce({ apply: true });
  assert.equal(r.remaining, 0);
  for (const t of ['MO', 'Users', 'To', 'Works List']) {
    assert.equal(SHEETS[t][0].at(-1), 'nha_may', t);
    assert.equal(SHEETS[t][0].filter((h) => h === 'nha_may').length, 1);
  }
  assert.equal(SHEETS.MO.length, moRows);
  assert.ok(SHEETS.MO.slice(1).every((row) => !row[SHEETS.MO[0].indexOf('nha_may')]), 'ô nha_may phải để trống (= NS1)');
  const h = SHEETS['Pallet Log'][0];
  const st = (id) => SHEETS['Pallet Log'].find((x) => x[0] === id)[h.indexOf('status')];
  assert.deepEqual(['a1', 'a2', 'a3'].map(st), ['Đã xác nhận', 'Đã xoá', 'Đã xoá']);
  assert.ok(SHEETS['Pallet Log History'][0].includes('hist_id'));

  const all = JSON.stringify(SHEETS);
  const again = await deployOnce({ apply: true });
  assert.equal(JSON.stringify(SHEETS), all, 'chạy lại phải không đổi gì');
  assert.ok(again.columns.every((c) => !c.missing.length));
  assert.equal(again.legacy.rows, 0);
});
