// Nhà máy NS1 / NS2 dùng chung 1 Google Sheet, phân biệt bằng cột `nha_may` (FCOL).
//  (Không dùng cột MO.factory có sẵn: cột đó do nơi khác ghi và đang không đúng – xem README.)
//  - MO.nha_may quyết định nhà máy của LSX → MO Detail, MO Routing, Pallet, Pallet Log, Transfer theo LSX.
//  - Users.nha_may / To.nha_may: danh sách phân quyền riêng từng nhà máy (1 người có thể có nhiều dòng Users,
//    mỗi dòng 1 nhà máy với vai trò khác nhau; hoặc 1 dòng ghi "NS1, NS2").
//  - Works List.nha_may: trống = dùng chung cho mọi nhà máy.
//  - Ô nha_may trống ở MO / Users / To = nhà máy mặc định (NS1 – dữ liệu có sẵn trước khi tách).
import { env } from './util.js';

export const FACTORIES = (env('FACTORIES') || 'NS1,NS2').split(/[\s,;]+/).filter(Boolean).map((s) => s.toUpperCase());
export const DEFAULT_FACTORY = (env('DEFAULT_FACTORY') || FACTORIES[0]).toUpperCase();
/** Tên cột nhà máy trong các tab. */
export const FCOL = env('FACTORY_COLUMN') || 'nha_may';

const parts = (v) => String(v ?? '').toUpperCase().split(/[\s,;]+/).filter(Boolean);
/** Dòng có giá trị factory `v` thuộc nhà máy `f` không. `blankAll` = ô trống áp cho mọi nhà máy. */
export function inFactory(v, f, blankAll = false) {
  const p = parts(v);
  if (!p.length) return blankAll || f === DEFAULT_FACTORY;
  return p.includes(f) || p.includes('ALL') || p.includes('*');
}

/** Nhà máy mà email được vào (theo các dòng Users đang active). */
export function factoriesOf(email, users, isTrue) {
  email = String(email || '').trim().toLowerCase();
  const out = new Set();
  for (const u of users.rows) {
    if (String(u.email).trim().toLowerCase() !== email || !isTrue(u.active)) continue;
    for (const f of FACTORIES) if (inFactory(u[FCOL], f)) out.add(f);
  }
  return FACTORIES.filter((f) => out.has(f));
}

/** Nhà máy yêu cầu (header X-Factory hoặc ?factory=), chỉ nhận nếu được phép; mặc định nhà máy đầu tiên được phép. */
export function pickFactory(req, allowed) {
  let want = String(req.headers?.['x-factory'] || '').toUpperCase();
  if (!want) { try { want = (new URL(req.url, 'http://x').searchParams.get('factory') || '').toUpperCase(); } catch { /* bỏ qua */ } }
  return allowed.includes(want) ? want : allowed[0] || DEFAULT_FACTORY;
}

/* ---------- Thu hẹp bảng theo nhà máy (giữ nguyên _row để ghi đúng dòng Sheet) ---------- */

const cache = new Map(); // f → { src: Map(name → bảng gốc), out }

/** t (bảng gốc của load()) → bảng chỉ còn dữ liệu của nhà máy f. Kết quả giữ nguyên định danh khi nguồn không đổi (để cache phía sau dùng được). */
export function scope(t, f) {
  const c = cache.get(f);
  if (c && c.src.size === Object.keys(t).length && Object.entries(t).every(([k, v]) => c.src.get(k) === v)) return c.out;
  const out = {};
  const pick = (tb, fn) => {
    const o = { ...tb, rows: tb.rows.filter(fn) };
    if (tb.all) o.all = tb.all.filter(fn);
    return o;
  };
  // LSX thuộc nhà máy theo MO.nha_may; LSX không có trong tab MO → nhà máy mặc định
  const moOf = t.mo ? new Map(t.mo.rows.map((r) => [r.mo_id, r])) : null;
  const moIn = (id) => { const m = moOf.get(id); return m ? inFactory(m[FCOL], f) : f === DEFAULT_FACTORY; };
  const moSet = moOf ? { has: moIn } : null;
  const routes = t.mo_routing && moSet ? t.mo_routing.rows.filter((r) => moSet.has(r.mo_id)) : null;
  const routeSet = routes ? new Set(routes.map((r) => String(r.mo_route_id).trim())) : null;
  const refSet = routes ? new Set(routes.map((r) => String(r.part_ref).trim().toUpperCase())) : null;
  for (const [name, tb] of Object.entries(t)) {
    if (name === 'users' || name === 'to') out[name] = pick(tb, (r) => inFactory(r[FCOL], f));
    else if (name === 'works') out[name] = pick(tb, (r) => inFactory(r[FCOL], f, true));
    else if (name === 'mo') out[name] = pick(tb, (r) => moSet.has(r.mo_id));
    else if (name === 'mo_detail' && moSet) out[name] = pick(tb, (r) => moSet.has(r.mo_id) || (!r.mo_id && inFactory(r[FCOL], f)));
    else if (name === 'mo_routing' && moSet) out[name] = { ...tb, rows: routes };
    else if ((name === 'pallet' || name === 'pallet_log') && routeSet) out[name] = pick(tb, (r) => routeSet.has(String(r.mo_route_id || '').trim()));
    else if (name === 'transfer' && refSet) out[name] = pick(tb, (r) => refSet.has(String(r.from_part_ref || '').trim().toUpperCase()));
    else out[name] = tb;
  }
  cache.set(f, { src: new Map(Object.entries(t)), out });
  return out;
}

/** Bảng cần đọc kèm để thu hẹp được theo nhà máy. */
export function withDeps(names) {
  const s = new Set(names);
  if (['mo_detail', 'mo_routing', 'pallet', 'pallet_log', 'transfer'].some((n) => s.has(n))) { s.add('mo'); s.add('mo_routing'); }
  return [...s];
}
