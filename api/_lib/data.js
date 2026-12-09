// Đọc các tab Sheet thành mảng object, có cache trong bộ nhớ function.
import { batchGet, append, addHeaderColumns, sheetTitles } from './google.js';
import { HttpError, norm, isTrue } from './util.js';
import { FCOL } from './factory.js';

// ttl (giây): dữ liệu danh mục đổi ít → cache lâu; Pallet/Log đổi liên tục → cache ngắn.
export const TABLES = {
  mo_routing: { sheet: 'MO Routing', ttl: 120 },
  mo:         { sheet: 'MO', ttl: 600 },
  mo_detail:  { sheet: 'MO Detail', ttl: 600 },
  product:    { sheet: 'Product', ttl: 600 },
  bom_wood:   { sheet: 'BOM Wood', ttl: 600 },
  works:      { sheet: 'Works List', ttl: 600 },
  to:         { sheet: 'To', ttl: 120 },
  users:      { sheet: 'Users', ttl: 60 },
  pallet:     { sheet: 'Pallet', ttl: 10 },
  pallet_log: { sheet: 'Pallet Log', ttl: 10 },
  scan:       { sheet: 'Scan', ttl: 3600 }, // chỉ cần header để ghi
  transfer:   { sheet: 'Transfer', ttl: 10 }, // nhật ký chuyển chi tiết giữa LSX
  log_hist:   { sheet: 'Pallet Log History', ttl: 30 }, // lịch sử sửa / xoá dòng Pallet Log (app tự tạo tab)
};

const cache = new Map();    // name -> { table, at }
const inflight = new Map(); // khoá theo danh sách tên -> Promise

function toTable(values) {
  const header = (values[0] || []).map((h) => String(h).trim());
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const v = values[i];
    if (!v || !v.some((c) => String(c).trim() !== '')) continue;
    const o = { _row: i + 1 };
    header.forEach((h, j) => { if (h) o[h] = v[j] === undefined ? '' : String(v[j]); });
    rows.push(o);
  }
  return { header, rows };
}

/** Lấy các bảng; `fresh` = danh sách bảng bắt buộc đọc lại (trước khi ghi/kiểm tra). */
export async function load(names, fresh = []) {
  const now = Date.now();
  const need = names.filter((n) => {
    const c = cache.get(n);
    return fresh.includes(n) || !c || now - c.at > TABLES[n].ttl * 1000;
  });
  if (need.length) {
    const key = need.slice().sort().join(',');
    if (!inflight.has(key)) {
      inflight.set(key, (async () => {
        const values = await batchGet(need.map((n) => TABLES[n].sheet));
        need.forEach((n, i) => {
          const table = toTable(values[i]);
          // Pallet Log: rows = chỉ dòng HỢP LỆ (được tính sản lượng); all = mọi dòng (kể cả chờ xác nhận / đã xoá)
          if (n === 'pallet_log') { table.all = table.rows; table.rows = table.all.filter(isCounted); }
          cache.set(n, { table, at: Date.now() });
        });
      })().finally(() => inflight.delete(key)));
    }
    await inflight.get(key);
  }
  return Object.fromEntries(names.map((n) => [n, cache.get(n).table]));
}

export function invalidate(...names) { names.forEach((n) => cache.delete(n)); }

/** Thời điểm (ms) bảng được đọc từ Google lần gần nhất trong function này; 0 = chưa có trong cache. */
export const cachedAt = (name) => cache.get(name)?.at || 0;

/* ---------------- Trạng thái dòng Pallet Log (xác nhận / duyệt) ----------------
 * Thống kê nhập → "Chờ xác nhận" (chưa tính) → tổ trưởng xác nhận → "Đã xác nhận" (tính sản lượng)
 * → kỹ thuật / quản đốc duyệt → "Đã duyệt". Xoá = "Đã xoá" (không xoá dòng, giữ lịch sử).
 * Dòng cũ trước khi có cột status (để trống) = hợp lệ như trước. */
export const LOG_ST = { PENDING: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', APPROVED: 'Đã duyệt', DELETED: 'Đã xoá' };
export const LOG_COLUMNS = [FCOL, 'status', 'confirmed_by', 'confirmed_at', 'approved_by', 'approved_at', 'updated_by', 'updated_at', 'edit_note', 'review_note'];
/** Tab "Pallet Log History": 1 dòng mỗi lần sửa / xoá 1 dòng Pallet Log (giữ giá trị cũ → mới, lý do, người sửa). */
export const HIST_COLUMNS = ['hist_id', 'log_id', 'action', 'status_before', 'changes', 'reason', 'by', 'at'];
/** legacy | pending | confirmed | approved | deleted. Giá trị lạ → pending (không tính cho tới khi có người xác nhận). */
export function logState(l) {
  const s = norm(l?.status);
  if (!s) return 'legacy';
  if (s === 'da xac nhan') return 'confirmed';
  if (s === 'da duyet') return 'approved';
  if (s === 'da xoa') return 'deleted';
  return 'pending';
}
export const isCounted = (l) => ['legacy', 'confirmed', 'approved'].includes(logState(l));

const ensured = new Set();
/** Bảo đảm tab có đủ cột (thêm vào cuối dòng tiêu đề nếu thiếu; tạo tab nếu chưa có). Trả true nếu vừa thay đổi. */
export async function ensureColumns(name, cols) {
  if (ensured.has(name)) return false;
  if (!(await sheetTitles()).includes(TABLES[name].sheet)) {
    await addHeaderColumns(TABLES[name].sheet, 0, cols);
    invalidate(name);
    ensured.add(name);
    return true;
  }
  const tb = (await load([name], [name]))[name];
  const missing = cols.filter((c) => !tb.header.includes(c));
  if (missing.length) {
    await addHeaderColumns(TABLES[name].sheet, tb.header.length, missing);
    invalidate(name);
  }
  ensured.add(name);
  return missing.length > 0;
}

/** Ghi các object theo đúng thứ tự cột header hiện có của tab (cột không có trong header bị bỏ qua). */
export async function appendObjects(name, header, objs) {
  if (!header.length) throw new HttpError(500, `Tab "${TABLES[name].sheet}" chưa có dòng tiêu đề`);
  await append(TABLES[name].sheet, objs.map((o) => header.map((h) => (o[h] ?? ''))));
  invalidate(name);
}

/* ---------------- Tổ & phân quyền ---------------- */

// stage_group trong MO Routing → mã tổ (chỉ dùng dự phòng khi công đoạn chưa có trong Works List)
const GROUP_CODE = {
  'so che': 'SC', 'tinh che': 'TC', 'lap rap': 'LR',
  'dau': 'DM', 'dau mau': 'DM', 'son': 'DM',
  'dong goi': 'DG', 'bao bi': 'DG',
};

/**
 * Tổ phụ trách 1 công đoạn của MO Routing.
 *  1. Theo stage_group (Sơ chế → SC, Tinh chế → TC, …).
 *  2. Phân công lại trong Works List: dòng có team_id khác nhóm gốc của work_id
 *     (VD "TC01 Bào 4 mặt" đặt team_id = T-SC) → công đoạn cùng tên thuộc nhóm gốc đó chuyển sang tổ mới.
 *     Chỉ áp cho đúng nhóm gốc, để công đoạn trùng tên ở nhóm khác không bị kéo theo
 *     (VD "Chà nhám" của Dầu màu trong quy trình Nhúng – Nhúng vẫn thuộc DM, không phải "Chà nhám" TC14).
 *  3. stage_group không nhận ra → tra Works List theo tên công đoạn.
 */
export function teamCoder(t) {
  const byName = new Map();  // tên công đoạn → tổ (Works List)
  const moved = new Map();   // "nhóm gốc|tên" → tổ mới
  for (const w of t.works.rows) {
    const code = teamIdToCode(w.team_id);
    const name = norm(w.work_name);
    if (!code || !name) continue;
    if (!byName.has(name)) byName.set(name, code);
    const origin = /^([A-Z]{2,3})\d/i.exec(String(w.work_id || '').trim())?.[1]?.toUpperCase();
    if (origin && origin !== code) moved.set(`${origin}|${name}`, code);
  }
  return (r) => {
    const name = norm(r.stage);
    const g = GROUP_CODE[norm(r.stage_group)];
    if (g) return moved.get(`${g}|${name}`) || g;
    return byName.get(name) || '';
  };
}

export const teamIdToCode = (id) => String(id || '').trim().replace(/^T-/i, '').toUpperCase();

export function teamList(t) {
  const list = t.to.rows
    .filter((r) => r.team_id)
    .map((r) => ({ code: teamIdToCode(r.team_id), name: r.team_name || r.team_id }));
  for (const code of new Set(Object.values(GROUP_CODE))) {
    if (!list.some((x) => x.code === code)) list.push({ code, name: code });
  }
  return list;
}

const ADMIN_ROLES = ['admin', 'quan tri', 'ky thuat', 'quan doc', 'quan ly', 'giam doc'];
// Sửa / xoá dòng SL đã được tổ trưởng xác nhận: chỉ kỹ thuật (và quản trị hệ thống)
const TECH_ROLES = ['admin', 'quan tri', 'ky thuat'];
// Duyệt tổng hợp SL đã xác nhận: kỹ thuật hoặc quản đốc (người này bận thì người kia duyệt)
const APPROVE_ROLES = ['admin', 'quan tri', 'ky thuat', 'quan doc'];
const roleIn = (rn, list) => list.some((a) => rn === a || rn.startsWith(`${a} `));
const VIEW_ROLES = ['xem', 'chi xem', 'viewer'];
const splitEmails = (s) => String(s || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);

/**
 * Quyền của 1 email, theo tab Users (email, full_name, role, active[, teams])
 * và tab To (manager_email, thong_ke_emails). null = không được vào app.
 */
export function accessOf(email, t) {
  email = String(email || '').toLowerCase();
  const u = t.users.rows.find((r) => String(r.email).trim().toLowerCase() === email);
  if (!u || !isTrue(u.active)) return null;
  const rn = norm(u.role);
  const admin = roleIn(rn, ADMIN_ROLES);
  const viewOnly = VIEW_ROLES.includes(rn);
  const all = teamList(t).map((x) => x.code);
  // Thống kê (nhập sản lượng): To.thong_ke_emails + cột tuỳ chọn Users.teams (VD "SC, TC" hoặc "T-SC")
  const statTeams = new Set();
  // Tổ trưởng (giao / nhận pallet): To.manager_email
  const leadTeams = new Set();
  for (const r of t.to.rows) {
    const code = teamIdToCode(r.team_id);
    if (splitEmails(r.thong_ke_emails).includes(email)) statTeams.add(code);
    if (splitEmails(r.manager_email).includes(email)) leadTeams.add(code);
  }
  String(u.teams || '').split(/[\s,;]+/).filter(Boolean).forEach((c) => statTeams.add(teamIdToCode(c)));
  if (admin) all.forEach((c) => { statTeams.add(c); leadTeams.add(c); });
  if (viewOnly) { statTeams.clear(); leadTeams.clear(); }
  return {
    email,
    name: u.full_name || email,
    role: u.role || '',
    admin,
    viewOnly,
    tech: !viewOnly && roleIn(rn, TECH_ROLES),
    approver: !viewOnly && roleIn(rn, APPROVE_ROLES),
    statTeams: [...statTeams],
    leadTeams: [...leadTeams],
    teams: [...new Set([...statTeams, ...leadTeams])],
  };
}

/** Nhập sản lượng: thống kê của tổ (hoặc quản lý). Tổ trưởng chỉ xem + giao/nhận. */
export const canWrite = (acc, team) => !!acc && !acc.viewOnly && (acc.admin || acc.statTeams.includes(team));
/** Giao / nhận pallet: tổ trưởng của tổ (hoặc quản lý). */
export const canLead = (acc, team) => !!acc && !acc.viewOnly && (acc.admin || acc.leadTeams.includes(team));
/** Sửa / xoá 1 dòng Pallet Log: chờ xác nhận → thống kê của tổ; đã xác nhận trở đi → chỉ kỹ thuật. */
export function canEditLog(acc, team, state) {
  if (!acc || acc.viewOnly || state === 'deleted') return false;
  if (state === 'pending') return canWrite(acc, team);
  return !!acc.tech;
}
/** Chuyển chi tiết giữa LSX: thống kê (bất kỳ tổ) hoặc quản lý. */
export const canTransfer = (acc) => !!acc && !acc.viewOnly && (acc.admin || acc.statTeams.length > 0);
