// Đồng bộ sản xuất: đủ bộ, lệch bộ, phần thiếu nằm ở tổ / công đoạn nào.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { model } from '../api/_lib/flow.js';
import { syncView } from '../api/_lib/sync.js';

const tbl = (rows) => ({ header: rows.length ? Object.keys(rows[0]) : [], rows });
const SP = 'S-01-SP'; const CUM = 'S-01-W001'; const A = 'S-01-W002'; const B = 'S-01-W003'; const R = 'S-01-W004';
const step = (ref, level, cum, no, stage, group, per = 1) => ({
  mo_route_id: `${ref}-S0${no}`, mo_id: 'S', detail_id: 'S-01', part_ref: ref, part_name: ref, level, part_kind: level,
  cum_ref: cum, sp_ref: SP, step_no: String(no), stage, stage_group: group, qty_per_unit: String(per),
  qty_required: String(100 * per), qty_done: '0', bom_line_id: ref,
});
const ROUTING = [
  step(SP, 'SP', '', 1, 'Ráp thành phẩm', 'Lắp ráp'),
  step(SP, 'SP', '', 2, 'Đóng gói', 'Đóng gói'),
  step(CUM, 'CUM', CUM, 1, 'Lắp ráp', 'Lắp ráp'),
  step(CUM, 'CUM', CUM, 2, 'Nhúng dầu', 'Dầu'),
  ...[A, B].flatMap((ref) => [
    step(ref, 'CT', CUM, 1, 'Cắt thô', 'Sơ chế', ref === A ? 2 : 1),
    step(ref, 'CT', CUM, 2, 'Chà nhám', 'Tinh chế', ref === A ? 2 : 1),
    step(ref, 'CT', CUM, 3, 'Cán dầu', 'Dầu', ref === A ? 2 : 1),
  ]),
  step(R, 'CT', '', 1, 'Cắt thô', 'Sơ chế'), // chi tiết rời, ráp thẳng vào SP
  step(R, 'CT', '', 2, 'Chà nhám', 'Tinh chế'),
];
const TO = ['SC', 'TC', 'LR', 'DM', 'DG'].map((c) => ({ team_id: `T-${c}`, team_name: `Tổ ${c}` }));
let n = 0;
const log = (ref, no, qty) => ({ log_id: String(++n), pallet_id: 'p', mo_route_id: `${ref}-S0${no}`, work_date: '20/11/2026', qty: String(qty), note: '', created_by: '', created_at: `20/11/2026 08:00:${String(n).padStart(2, '0')}` });

function tables(logs) {
  return {
    mo_routing: tbl(ROUTING), works: tbl([]), to: tbl(TO), bom_wood: tbl([]), mo_detail: tbl([]), mo: tbl([]),
    pallet: tbl([]), pallet_log: tbl(logs),
  };
}

test('cụm: lệch bộ → nghẽn khi tổ ráp đã dùng hết bộ, chỉ ra chi tiết thiếu và nơi đang nằm', () => {
  const t = tables([
    log(A, 3, 40), log(A, 2, 60),           // A (2/cụm): 40 đã về = 20 bộ, 20 cái chờ Cán dầu
    log(B, 1, 30), log(B, 2, 15), log(B, 3, 12), // B (1/cụm): 12 bộ; 3 chờ Cán dầu, 15 chờ Chà nhám
    log(CUM, 1, 12),                         // đã ráp 12 cụm
  ]);
  const { lr } = syncView(t, model(t));
  const c = lr.find((p) => p.ref === CUM);
  assert.equal(c.kit, 12);
  assert.equal(c.best, 20);
  assert.equal(c.gap, 8);
  assert.equal(c.ready, 0);
  assert.equal(c.status, 'block');
  const b = c.kids.find((k) => k.ref === B);
  assert.equal(b.bottleneck, true);
  assert.equal(b.short, 8);
  // Gần xong trước: 3 cái đã qua Chà nhám chờ Cán dầu (DM), 5 cái còn chờ Chà nhám (TC)
  assert.deepEqual(b.where.map((w) => [w.team, w.stage, w.qty]), [['DM', 'Cán dầu', 3], ['TC', 'Chà nhám', 5]]);
  const a = c.kids.find((k) => k.ref === A);
  assert.equal(a.short, 0);
  assert.equal(a.extra, 16); // 40 − 12 bộ × 2 nằm chờ vì thiếu B
});

test('cụm đủ bộ / lệch bộ còn ráp được; SP thiếu cụm thì phần thiếu nằm ở công đoạn của cụm', () => {
  const t = tables([log(A, 3, 20), log(B, 3, 10), log(CUM, 1, 4), log(CUM, 2, 2), log(R, 2, 6)]);
  const { lr, dg } = syncView(t, model(t));
  const c = lr.find((p) => p.ref === CUM);
  assert.equal(c.status, 'ok'); // 10 bộ, đã ráp 4 → ráp được ngay 6
  assert.equal(c.ready, 6);
  const sp = dg.find((p) => p.ref === SP);
  assert.equal(sp.kit, 2);
  assert.equal(sp.gap, 4); // R có 6 bộ
  assert.equal(sp.status, 'skew');
  const cum = sp.kids.find((k) => k.ref === CUM);
  assert.equal(cum.short, 4);
  // 2 cụm đã ráp chờ Nhúng dầu, 2 cụm chưa ráp (bước đầu của cụm)
  assert.deepEqual(cum.where.map((w) => [w.stage, w.qty, w.start]), [['Nhúng dầu', 2, false], ['Lắp ráp', 2, true]]);
  assert.deepEqual(sp.steps.map((s) => [s.stage, s.done]), [['Ráp thành phẩm', 0], ['Đóng gói', 0]]);
  assert.deepEqual(sp.pack, { wait: 0, done: 0 });
});

test('chưa có hàng về → idle; ráp đủ SL đơn → done', () => {
  const t = tables([log(CUM, 1, 100)]);
  const { lr, dg } = syncView(t, model(t));
  assert.equal(lr.find((p) => p.ref === CUM).status, 'done');
  assert.equal(dg.find((p) => p.ref === SP).status, 'idle'); // cụm chưa nhúng dầu, R chưa có → chưa có gì về
});
