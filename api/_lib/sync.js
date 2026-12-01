// Đồng bộ sản xuất: chi tiết / cụm đã về đủ bộ cho tổ sau chưa, thiếu cái nào, cái thiếu đang nằm ở đâu.
//  - Điểm đồng bộ = 1 cụm hoặc 1 SP (cha) có nhiều thành phần con:
//      cụm ← chi tiết  : "Cho Lắp ráp"  (chi tiết xong Tinh chế / Cán dầu → ráp cụm)
//      SP  ← cụm + CT rời: "Cho Đóng gói" (cụm xong Lắp ráp + Nhúng dầu → Ráp thành phẩm / Đóng gói)
//  - Dùng SL suy diễn E giống Trên chuyền (production): con "đã về" = E ở công đoạn cuối của con.
//  - Bộ của 1 con = ⌊đã về ÷ tỉ lệ (SL con / 1 cha)⌋.  Đủ bộ (kit) = min các con.
//    Ráp được ngay = kit − số cha đã làm bước đầu.  Lệch bộ = (con nhiều bộ nhất, tối đa SL đơn) − kit.
//  - Thiếu của 1 con = phần còn thiếu để bằng con nhanh nhất ("cân bộ"), phân bổ ngược từ công đoạn cuối về đầu
//    → biết phần thiếu đang ở tổ nào, chờ công đoạn nào (gần xong trước), phần còn lại chưa vào chuyền.
import { model, production } from './flow.js';

const EPS = 1e-6;
const r2 = (n) => Math.round(n * 100) / 100;

/** Trạng thái điểm đồng bộ, theo thứ tự ưu tiên xử lý. */
export const SYNC_ORDER = { block: 0, skew: 1, ok: 2, idle: 3, done: 4 };

export function syncView(t, m = model(t)) {
  const { eff } = production(t, m);
  const E = (s) => eff.get(s.id) || 0;

  /** Phân bổ `qty` còn thiếu của 1 con vào các công đoạn, gần xong trước. */
  const locate = (c, qty) => {
    const where = [];
    let left = qty;
    for (let i = c.steps.length - 1; i >= 0 && left > EPS; i--) {
      const s = c.steps[i];
      const avail = i > 0 ? E(c.steps[i - 1]) - E(s) : Infinity;
      const q = Math.min(left, avail);
      if (q > EPS) {
        where.push({ team: s.team, teamName: m.teamName(s.team), stage: s.stage, qty: r2(q), start: i === 0 });
        left -= q;
      }
    }
    return where;
  };

  const views = { lr: [], dg: [] };
  for (const P of m.parts.values()) {
    if (P.level === 'CT' || !P.steps.length) continue;
    const kids = P.children.filter((c) => c.steps.length && c.ratio > 0);
    if (!kids.length) continue;
    const head = P.steps[0];
    const need = P.required || head.required || 0;
    const done = E(head);

    const rows = kids.map((c) => {
      const arrived = E(c.steps.at(-1));
      return { c, arrived, sets: Math.floor(arrived / c.ratio + EPS) };
    });
    const kit = Math.min(...rows.map((x) => x.sets));
    const best = Math.max(...rows.map((x) => x.sets));
    const target = need ? Math.min(best, need) : best; // cân bộ theo con nhanh nhất, không vượt SL đơn
    const gap = Math.max(0, target - kit);
    const ready = Math.max(0, kit - done);

    let status;
    if (need && done >= need - EPS) status = 'done';
    else if (gap > 0) status = ready > 0 ? 'skew' : 'block';
    else status = ready > 0 ? 'ok' : 'idle';

    let extraM3 = 0;
    const kidsOut = rows.map(({ c, arrived, sets }) => {
      const short = Math.max(0, Math.ceil(target * c.ratio - arrived - EPS));
      const extra = Math.max(0, arrived - kit * c.ratio); // đã về nhưng chưa ráp được vì thiếu con khác
      extraM3 += extra * c.m3f;
      const last = c.steps.at(-1);
      const where = short ? locate(c, short) : [];
      return {
        ref: c.ref, name: c.name, level: c.level, ratio: r2(c.ratio),
        need: r2(need * c.ratio), arrived: r2(arrived), sets, short, extra: r2(extra),
        bottleneck: gap > 0 && sets === kit,
        lastStage: last.stage, lastTeam: m.teamName(last.team),
        where,
        code: `${c.ref}-${(where.find((w) => !w.start) || where[0] || { team: last.team }).team}`,
      };
    }).sort((a, b) => a.sets - b.sets || b.short - a.short);

    // Phần sau điểm đồng bộ: SL suy diễn ở từng công đoạn của cha (VD SP: Ráp thành phẩm → Đóng gói)
    const steps = P.steps.map((s) => ({ stage: s.stage, team: s.team, teamName: m.teamName(s.team), done: r2(E(s)) }));
    const packIdx = P.steps.findIndex((s) => s.team === 'DG');
    const pack = packIdx > 0 ? { wait: r2(Math.max(0, E(P.steps[packIdx - 1]) - E(P.steps[packIdx]))), done: r2(E(P.steps[packIdx])) } : null;

    views[P.level === 'SP' ? 'dg' : 'lr'].push({
      ref: P.ref, name: P.name, level: P.level, moNo: P.moNo, lsxStt: P.lsxStt, product: P.product,
      detailId: P.detailId, due: P.due,
      need, done: r2(done), kit, best, gap, ready, status, extraM3,
      consumer: { team: head.team, teamName: m.teamName(head.team), stage: head.stage },
      steps, pack, kids: kidsOut, code: `${P.ref}-${head.team}`,
    });
  }

  const sortKey = (a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1
    : String(a.moNo).localeCompare(String(b.moNo)) || String(a.lsxStt).localeCompare(String(b.lsxStt), undefined, { numeric: true })
    || SYNC_ORDER[a.status] - SYNC_ORDER[b.status] || b.gap - a.gap;
  for (const k of Object.keys(views)) views[k].sort(sortKey);
  return views;
}
