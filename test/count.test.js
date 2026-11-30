// Quy tắc tính sản lượng tổ ở công đoạn cuối cùng + phân công lại công đoạn qua Works List.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamCoder } from '../api/_lib/data.js';
import { model, palletFlow, production, loggedDaily } from '../api/_lib/flow.js';

const tbl = (rows) => ({ header: rows.length ? Object.keys(rows[0]) : [], rows });
const SP = 'L-01-SP'; const CUM = 'L-01-W001'; const CT = 'L-01-W002';
const step = (ref, level, cum, no, stage, group, per = 1) => ({
  mo_route_id: `${ref}-S0${no}`, mo_id: 'L', detail_id: 'L-01', part_ref: ref, part_name: ref, level, part_kind: level,
  cum_ref: cum, sp_ref: SP, step_no: String(no), stage, stage_group: group, qty_per_unit: String(per), qty_required: '100',
  qty_done: '0', bom_line_id: ref,
});
const ROUTING = [
  step(SP, 'SP', '', 1, 'Ráp thành phẩm', 'Lắp ráp'),
  step(SP, 'SP', '', 2, 'Đóng gói', 'Đóng gói'),
  step(CUM, 'CUM', CUM, 1, 'Lắp ráp', 'Lắp ráp'),
  step(CUM, 'CUM', CUM, 2, 'Nguội', 'Lắp ráp'),
  step(CUM, 'CUM', CUM, 3, 'Nhúng dầu 1', 'Dầu'),
  step(CUM, 'CUM', CUM, 4, 'Chà nhám', 'Dầu'),
  step(CUM, 'CUM', CUM, 5, 'Nhúng dầu 2', 'Dầu'),
  step(CT, 'CT', CUM, 1, 'Cắt thô', 'Sơ chế', 2),
  step(CT, 'CT', CUM, 2, 'Bào 4 mặt', 'Tinh chế', 2),
  step(CT, 'CT', CUM, 3, 'Cắt tinh', 'Tinh chế', 2),
  step(CT, 'CT', CUM, 4, 'Chà nhám', 'Tinh chế', 2),
  step(CT, 'CT', CUM, 5, 'Cán dầu', 'Dầu', 2),
];
const WORKS = [
  { work_id: 'SC01', work_name: 'Cắt thô', team_id: 'T-SC' },
  { work_id: 'TC01', work_name: 'Bào 4 mặt', team_id: 'T-SC' }, // phân công lại sang Sơ chế
  { work_id: 'TC14', work_name: 'Chà nhám', team_id: 'T-TC' },
  { work_id: 'DM01', work_name: 'Cán dầu', team_id: 'T-DM' },
];
const TO = ['SC', 'TC', 'LR', 'DM', 'DG'].map((c) => ({ team_id: `T-${c}`, team_name: `Tổ ${c}` }));
const LOG_HEAD = { log_id: '', pallet_id: '', mo_route_id: '', work_date: '', qty: '', note: '', created_by: '', created_at: '' };

function tables(pallets = [], logs = []) {
  return {
    mo_routing: tbl(ROUTING), works: tbl(WORKS), to: tbl(TO), bom_wood: tbl([]), mo_detail: tbl([]), mo: tbl([]),
    pallet: tbl(pallets), pallet_log: logs.length ? tbl(logs) : { header: Object.keys(LOG_HEAD), rows: [] },
  };
}
const byId = (m, ref, no) => m.steps.get(`${ref}-S0${no}`);

test('Works List phân công lại: Bào 4 mặt → SC; "Chà nhám" của Dầu vẫn thuộc DM', () => {
  const code = teamCoder(tables());
  assert.equal(code({ stage: 'Bào 4 mặt', stage_group: 'Tinh chế' }), 'SC');
  assert.equal(code({ stage: 'Chà nhám', stage_group: 'Tinh chế' }), 'TC');
  assert.equal(code({ stage: 'Chà nhám', stage_group: 'Dầu' }), 'DM');
  assert.equal(code({ stage: 'Cắt tinh', stage_group: 'Tinh chế' }), 'TC');
  assert.equal(code({ stage: 'Cán dầu', stage_group: '' }), 'DM'); // không có stage_group → tra Works List
});

test('chỉ công đoạn cuối cùng của tổ trong quy trình được tính sản lượng', () => {
  const m = model(tables());
  const counted = [...m.steps.values()].filter((s) => s.count).map((s) => `${s.part.level}:${s.stage}`).sort();
  assert.deepEqual(counted, [
    'CT:Bào 4 mặt',     // SC: công đoạn cuối của Sơ chế
    'CT:Chà nhám',      // TC
    'CUM:Nhúng dầu 2',  // DM: Cán dầu (CT), Nhúng dầu 1, Chà nhám (cụm) đều chưa tính
    'SP:Ráp thành phẩm', // LR: Lắp ráp/Nguội ở cụm chưa tính vì còn Ráp thành phẩm
    'SP:Đóng gói',
  ].sort());
  // Bước rời tổ (giao pallet) vẫn giữ nguyên: Cán dầu là bước giao sang Lắp ráp
  assert.equal(byId(m, CT, 5).exit, true);
  assert.equal(byId(m, CT, 5).count, false);
});

test('sản lượng ngày chỉ cộng ở bước tính SL; Cán dầu không tạo sản lượng cho DM', () => {
  const logs = [
    { ...LOG_HEAD, log_id: 'a', pallet_id: 'p', mo_route_id: `${CT}-S05`, work_date: '20/11/2026', qty: '40', created_at: '20/11/2026 08:00:00' },
  ];
  const t = tables([], logs);
  const m = model(t);
  const { daily } = production(t, m);
  const dm = [...daily.get('2026-11-20')].filter(([id, q]) => q && m.steps.get(id).team === 'DM' && m.steps.get(id).count);
  assert.equal(dm.length, 0);
  // SC được tính ở Bào 4 mặt (suy diễn từ công đoạn sau) = 40
  assert.equal(daily.get('2026-11-20').get(`${CT}-S02`), 40);
});

test('pallet mở trước khi đổi phân công: pallet TC bắt đầu ở Bào 4 mặt vẫn thuộc TC', () => {
  const pallets = [
    { pallet_id: 'old', mo_route_id: `${CT}-S02`, pallet_no: '1', status: 'Đang làm', created_at: '19/11/2026 08:00:00' },
    { pallet_id: 'only', mo_route_id: `${CT}-S02`, pallet_no: '2', status: 'Đang làm', created_at: '19/11/2026 08:00:00' },
  ];
  const logs = [
    { ...LOG_HEAD, log_id: '1', pallet_id: 'old', mo_route_id: `${CT}-S02`, work_date: '19/11/2026', qty: '50', created_at: '19/11/2026 08:00:00' },
    { ...LOG_HEAD, log_id: '2', pallet_id: 'old', mo_route_id: `${CT}-S03`, work_date: '19/11/2026', qty: '50', created_at: '19/11/2026 09:00:00' },
    { ...LOG_HEAD, log_id: '3', pallet_id: 'only', mo_route_id: `${CT}-S02`, work_date: '19/11/2026', qty: '30', created_at: '19/11/2026 08:00:00' },
  ];
  const t = tables(pallets, logs);
  const flow = palletFlow(t, model(t));
  const old = flow.find((f) => f.id === 'old');
  assert.equal(old.team, 'TC');
  assert.equal(old.stepId, `${CT}-S03`);
  assert.equal(old.exitStage, 'Chà nhám');
  // Pallet chỉ mới có Bào 4 mặt → nay là pallet SC đã xong, chờ giao cho TC
  const only = flow.find((f) => f.id === 'only');
  assert.equal(only.team, 'SC');
  assert.equal(only.qtyOut, 30);
  assert.equal(only.dest.team, 'TC');
});

test('báo cáo sản lượng dùng SL đã nhập, không suy diễn cho công đoạn / chi tiết con chưa nhập', () => {
  const logs = [
    { ...LOG_HEAD, log_id: 'a', pallet_id: 'p', mo_route_id: `${CUM}-S01`, work_date: '23/11/2026', qty: '10', created_at: '23/11/2026 08:00:00' },
    { ...LOG_HEAD, log_id: 'b', pallet_id: 'q', mo_route_id: `${CT}-S04`, work_date: '23/11/2026', qty: '7', created_at: '23/11/2026 09:00:00' },
    { ...LOG_HEAD, log_id: 'c', pallet_id: 'q', mo_route_id: `${CT}-S04`, work_date: '23/11/2026', qty: '-2', note: 'HUỶ b – x', created_at: '23/11/2026 10:00:00' },
    { ...LOG_HEAD, log_id: 'd', pallet_id: 'q', mo_route_id: `${CT}-S04`, work_date: '23/11/2026', qty: '5', note: 'CHUYỂN t1 sang …', created_at: '23/11/2026 11:00:00' },
  ];
  const t = tables([], logs);
  const day = loggedDaily(t, model(t)).get('2026-11-23');
  assert.equal(day.get(`${CT}-S04`), 5); // 7 − 2 huỷ, bỏ dòng chuyển LSX
  assert.equal(day.get(`${CT}-S02`), undefined); // Bào 4 mặt không tự sinh từ Chà nhám / Lắp ráp cụm
  assert.equal(day.size, 2);
});

test('công đoạn cuối của tổ xác định theo từng chi tiết, không theo tên công đoạn + chi tiết theo công đoạn nhóm LSX → SP', async () => {
  const CT2 = 'L-01-W003';
  const rows = [...ROUTING,
    step(CT2, 'CT', CUM, 1, 'Cắt thô', 'Sơ chế'),
    step(CT2, 'CT', CUM, 2, 'Bào 4 mặt', 'Tinh chế'),
    step(CT2, 'CT', CUM, 3, 'Cắt tinh', 'Tinh chế'), // chi tiết này không có Chà nhám → TC kết thúc ở Cắt tinh
  ];
  const logs = [
    { ...LOG_HEAD, log_id: 'a', pallet_id: 'p', mo_route_id: `${CT}-S03`, work_date: '23/11/2026', qty: '8', created_at: '23/11/2026 08:00:00' },
    { ...LOG_HEAD, log_id: 'b', pallet_id: 'q', mo_route_id: `${CT2}-S03`, work_date: '23/11/2026', qty: '6', created_at: '23/11/2026 09:00:00' },
  ];
  const t = { ...tables([], logs), mo_routing: tbl(rows) };
  const m = model(t);
  assert.equal(m.steps.get(`${CT}-S03`).count, false); // CT còn Chà nhám
  assert.equal(m.steps.get(`${CT2}-S03`).count, true); // CT2: Cắt tinh là công đoạn cuối của TC
  const { stageDetail } = await import('../api/report.js');
  const g = stageDetail(m, loggedDaily(t, m), { from: '2026-11-23', to: '2026-11-23' }, 'TC', 'Cắt tinh');
  assert.equal(g.length, 1);
  const parts = g[0].products[0].parts;
  assert.deepEqual(parts.map((p) => [p.ref, p.qty, p.count]), [[CT, 8, false], [CT2, 6, true]]);
});
