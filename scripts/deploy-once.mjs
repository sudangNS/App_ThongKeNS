// ==========================================================================================
//  SCRIPT CHẠY 1 LẦN cho bản cập nhật "xác nhận / duyệt sản lượng + NS1/NS2".
//  ⚠ XOÁ Ở LẦN DEPLOY SAU: xoá file này + dòng "vercel-build" trong package.json
//    (cùng lúc có thể xoá api/_lib/ops/migrate.js + op "migrate" trong api/admin.js / vercel.json, api/_lib/migrate.js, thẻ "Chuyển đổi dữ liệu cũ" – migrateCard() trong public/views.js).
// ------------------------------------------------------------------------------------------
//  Vercel tự chạy khi build (package.json → "vercel-build"), CHỈ ở bản Production; preview bỏ qua.
//  Chạy lúc build = trước khi bản mới nhận request → không tranh chấp ghi với app đang chạy.
//  Lỗi (thiếu khoá, mạng…) chỉ ghi cảnh báo vào build log, KHÔNG làm hỏng deploy:
//  app vẫn tự thêm cột Pallet Log khi ghi lần đầu, kỹ thuật chuyển đổi dữ liệu cũ ở Thêm → "Chuyển đổi dữ liệu cũ".
//
//  Việc làm (chạy lại nhiều lần an toàn – chỉ thêm cột còn thiếu, chỉ đổi dòng còn trống):
//   1. Thêm cột nha_may (cuối bảng, chỉ dòng tiêu đề) vào MO, Users, To, Works List.
//      Ô để trống: MO / Users / To trống = NS1, Works List trống = dùng chung mọi nhà máy → dữ liệu hiện có giữ nguyên.
//   2. Thêm 10 cột trạng thái vào Pallet Log, tạo tab "Pallet Log History".
//   3. Chuyển đổi dòng Pallet Log cũ (xem api/_lib/migrate.js).
//
//  Chạy tay trên máy (đọc .env.local):
//    node scripts/deploy-once.mjs           → chạy thử, chỉ in việc sẽ làm (không ghi)
//    node scripts/deploy-once.mjs --apply   → ghi vào Sheet
// ==========================================================================================
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Thực hiện (apply = true) hoặc chạy thử. Trả về báo cáo. */
export async function deployOnce({ apply = false } = {}) {
  const { load, ensureColumns, TABLES, LOG_COLUMNS, HIST_COLUMNS } = await import('../api/_lib/data.js');
  const { sheetTitles } = await import('../api/_lib/google.js');
  const { FCOL } = await import('../api/_lib/factory.js');
  const { planLegacy, applyLegacy } = await import('../api/_lib/migrate.js');

  const want = [
    ['mo', [FCOL]], ['users', [FCOL]], ['to', [FCOL]], ['works', [FCOL]],
    ['pallet_log', LOG_COLUMNS], ['log_hist', HIST_COLUMNS],
  ];
  const titles = await sheetTitles();
  const columns = [];
  for (const [name, cols] of want) {
    const sheet = TABLES[name].sheet;
    let missing = cols;
    if (titles.includes(sheet)) {
      const { header } = (await load([name], [name]))[name];
      missing = cols.filter((c) => !header.includes(c));
    } else if (name !== 'log_hist') {
      columns.push({ sheet, missing: [], note: 'không có tab – bỏ qua' });
      continue;
    }
    if (missing.length && apply) await ensureColumns(name, cols);
    columns.push({ sheet, missing, note: missing.length ? (titles.includes(sheet) ? 'thêm cột' : 'tạo tab') : 'đã đủ' });
  }

  const plan = await planLegacy({ ensure: false });
  let ranges = 0;
  let remaining = plan.summary.rows;
  if (apply && plan.summary.rows) {
    const fresh = await planLegacy(); // header mới (đã có cột trạng thái)
    ranges = await applyLegacy(fresh);
    remaining = (await planLegacy()).summary.rows;
  }
  return { apply, columns, legacy: plan.summary, ranges, remaining };
}

function print(r) {
  console.log(`[deploy-once] ${r.apply ? 'GHI' : 'CHẠY THỬ (không ghi)'}`);
  for (const c of r.columns) console.log(`  ${c.sheet.padEnd(20)} ${c.note}${c.missing.length ? `: ${c.missing.join(', ')}` : ''}`);
  const s = r.legacy;
  console.log(`  Pallet Log cũ: ${s.total} dòng, cần đổi ${s.rows}`
    + ` → xác nhận ${s.confirmed} (${s.days} ngày${s.from ? ` ${s.from} … ${s.to}` : ''}), xoá ${s.deleted}, chuyển LSX ${s.transfer}, chỉ điền nhà máy ${s.factoryOnly}`);
  if (r.apply) console.log(`  Đã ghi ${r.ranges} vùng ô. Còn lại cần đổi: ${r.remaining}`);
}

async function main() {
  for (const f of ['.env.local', '.env']) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  const onVercel = !!process.env.VERCEL;
  if (onVercel && process.env.VERCEL_ENV !== 'production') {
    console.log(`[deploy-once] Bỏ qua (môi trường ${process.env.VERCEL_ENV || '?'} – chỉ chạy ở Production).`);
    return;
  }
  // Vercel gọi "vercel-build" 1 lần cho MỖI function (12 lần / build) → chỉ chạy lần đầu, tránh bị Google giới hạn tần suất.
  const mark = path.join(os.tmpdir(), `deploy-once-${process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'local'}.done`);
  if (onVercel && fs.existsSync(mark)) return;
  if (onVercel) fs.writeFileSync(mark, new Date().toISOString());
  try {
    print(await deployOnce({ apply: onVercel || process.argv.includes('--apply') }));
  } catch (e) {
    console.warn(`[deploy-once] ⚠ KHÔNG chạy được: ${e.message}`);
    console.warn('  Deploy vẫn tiếp tục. Kỹ thuật vào app → Thêm → "Chuyển đổi dữ liệu cũ", hoặc chạy tay: node scripts/deploy-once.mjs --apply');
    if (!onVercel) process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
