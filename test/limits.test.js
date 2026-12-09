// Vercel Hobby: tối đa 12 serverless function / deploy – vượt là deploy lỗi
// (exceeded_serverless_functions_per_deployment). Mỗi file api/*.js (không bắt đầu bằng _) = 1 function.
// Cần thêm API → thêm thao tác vào api/admin.js (+ rewrite trong vercel.json) thay vì tạo file mới.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { opOf } from '../api/admin.js';

test('số serverless function ≤ 12 (giới hạn gói Hobby)', () => {
  const fns = fs.readdirSync(new URL('../api/', import.meta.url)).filter((f) => /\.(js|mjs|ts)$/.test(f) && !f.startsWith('_'));
  assert.ok(fns.length <= 12, `${fns.length} function: ${fns.join(', ')}`);
});

test('rewrite trong vercel.json trỏ đúng thao tác của api/admin.js', () => {
  const cfg = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const map = Object.fromEntries((cfg.rewrites || []).map((r) => [r.source, r.destination]));
  for (const op of ['health', 'maintenance', 'migrate']) {
    assert.equal(map[`/api/${op}`], `/api/admin?op=${op}`);
    assert.equal(opOf({ url: map[`/api/${op}`] }), op);
    assert.equal(opOf({ url: `/api/${op}?x=1` }), op);
  }
  // Giao diện máy tính /web/
  assert.equal(map['/api/me'], '/api/admin?op=me');
  assert.equal(map['/api/sheet/:name'], '/api/admin?op=sheet&name=:name');
  assert.equal(opOf({ url: '/api/admin?op=sheet&name=mo&refresh=1' }), 'sheet');
});
