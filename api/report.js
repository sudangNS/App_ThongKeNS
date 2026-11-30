// GET /api/report?period=day|week|month&date=YYYY-MM-DD
// GET /api/report?period&date&team=TC&stage=Chà nhám → chi tiết đã chạy qua công đoạn trong kỳ, nhóm theo LSX → SP.
// Sản lượng theo tổ và toàn nhà máy:
//  - SL của tổ = tổng SL thống kê ĐÃ NHẬP (Pallet Log, theo ngày làm) ở công đoạn CUỐI CÙNG của tổ trong quy trình
//    của TỪNG chi tiết / cụm / SP (s.count, xem flow.js) – tức lúc hàng hoàn thành ở tổ, rời tổ đi tiếp. Không cố định
//    theo tên công đoạn: chi tiết A có thể kết thúc tổ TC ở Chà nhám, chi tiết B ở Khoan. Tổ còn công đoạn phía sau
//    (cùng chi tiết hoặc trên cụm/SP cha) thì bước trước chưa tính. VD Dầu màu chỉ tính Nhúng dầu, không tính Cán dầu.
//  - KHÔNG suy diễn (cụm đã ráp không tự cộng sản lượng cho chi tiết con chưa nhập) → không bị dồn / nhân số.
//  - m³ = SL × m³ tinh / 1 đơn vị (BOM Wood). Bảng công đoạn của tổ: m³ mọi chi tiết qua công đoạn (theo dõi) và
//    phần m³ mà công đoạn đó là công đoạn cuối của tổ với chính chi tiết đó (cm3). Tổng cm3 các công đoạn = SL tổ.
//  - Toàn nhà máy = SP nhập ở công đoạn cuối (đóng gói). Dòng CHUYỂN LSX không tính; dòng HUỶ trừ đúng ngày làm.
import { handler, send, HttpError, vnNow } from './_lib/util.js';
import { requireUser } from './_lib/session.js';
import { model, loggedDaily } from './_lib/flow.js';

const pad = (n) => String(n).padStart(2, '0');
const toD = (k) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)));
const key = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (k, n) => { const d = toD(k); d.setUTCDate(d.getUTCDate() + n); return key(d); };

/** Kỳ chứa ngày `date` và kỳ liền trước. Tuần bắt đầu thứ Hai. */
export function periodOf(period, date) {
  if (period === 'week') {
    const dow = (toD(date).getUTCDay() + 6) % 7;
    const from = addDays(date, -dow);
    return { from, to: addDays(from, 6), prevFrom: addDays(from, -7), prevTo: addDays(from, -1) };
  }
  if (period === 'month') {
    const d = toD(date);
    const from = key(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
    const to = key(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
    const prevFrom = key(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)));
    return { from, to, prevFrom, prevTo: addDays(from, -1) };
  }
  return { from: date, to: date, prevFrom: addDays(date, -1), prevTo: addDays(date, -1) };
}

function dayList(from, to) {
  const out = [];
  for (let k = from; k <= to && out.length < 62; k = addDays(k, 1)) out.push(k);
  return out;
}

/** Chi tiết / cụm / SP đã nhập SL ở công đoạn `stage` của tổ `team` trong kỳ, nhóm LSX → SP (dòng LSX). */
export function stageDetail(m, daily, p, team, stage) {
  const per = new Map(); // stepId → SL trong kỳ
  for (const [day, dm] of daily) {
    if (day < p.from || day > p.to) continue;
    for (const [id, q] of dm) {
      const s = m.steps.get(id);
      if (!s || !q || s.team !== team || s.stage !== stage) continue;
      per.set(id, (per.get(id) || 0) + q);
    }
  }
  const mos = new Map();
  for (const [id, q] of per) {
    if (!q) continue;
    const s = m.steps.get(id); const pt = s.part;
    const mo = mos.get(pt.moNo) || { moNo: pt.moNo, qty: 0, m3: 0, cm3: 0, products: new Map() };
    const pk = pt.detailId || pt.spRef;
    const pr = mo.products.get(pk) || { product: pt.product || m.parts.get(pt.spRef)?.name || pt.spRef, lsxStt: pt.lsxStt, qty: 0, m3: 0, cm3: 0, parts: [] };
    const m3 = q * pt.m3f; const cm3 = s.count ? m3 : 0;
    pr.parts.push({ ref: pt.ref, name: pt.name, level: pt.level, stepNo: s.no, qty: q, m3, required: s.required, count: !!s.count });
    pr.qty += q; pr.m3 += m3; pr.cm3 += cm3; mo.qty += q; mo.m3 += m3; mo.cm3 += cm3;
    mo.products.set(pk, pr); mos.set(pt.moNo, mo);
  }
  const lv = { SP: 0, CUM: 1, CT: 2 };
  const num = (x) => Number(x) || 0;
  const vi = (a, b) => String(a).localeCompare(String(b), 'vi');
  return [...mos.values()].sort((a, b) => vi(a.moNo, b.moNo)).map((mo) => ({
    ...mo,
    products: [...mo.products.values()].sort((a, b) => num(a.lsxStt) - num(b.lsxStt) || vi(a.product, b.product))
      .map((pr) => ({ ...pr, parts: pr.parts.sort((a, b) => (lv[a.level] ?? 3) - (lv[b.level] ?? 3) || vi(a.name, b.name)) })),
  }));
}

const blank = () => ({ m3: 0, ct: 0, cum: 0, sp: 0 });

export default handler({
  async GET(req, res) {
    const url = new URL(req.url, 'http://x');
    const period = ['day', 'week', 'month'].includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'day';
    const today = vnNow().iso;
    const date = url.searchParams.get('date') || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Ngày không hợp lệ');

    const { t } = await requireUser(req, ['mo_routing', 'mo', 'mo_detail', 'bom_wood', 'pallet_log']);
    const m = model(t);
    const daily = loggedDaily(t, m);
    const p = periodOf(period, date);
    const days = dayList(p.from, p.to);
    const dTeam = url.searchParams.get('team');
    if (dTeam) {
      const stage = url.searchParams.get('stage') || '';
      return send(res, 200, { period, date, ...p, team: dTeam, stage, groups: stageDetail(m, daily, p, dTeam, stage) });
    }

    const teamOrder = m.teams.map((x) => x.code);
    const teams = new Map(m.teams.map((x) => [x.code, {
      code: x.code, name: x.name, cur: blank(), prev: blank(), series: days.map(() => 0), stages: new Map(),
    }]));
    const factory = { cur: { sp: 0, m3: 0 }, prev: { sp: 0, m3: 0 }, series: days.map(() => 0) };

    const addTo = (bucket, s, q) => {
      bucket.m3 += q * s.part.m3f;
      bucket[s.part.level === 'SP' ? 'sp' : s.part.level === 'CUM' ? 'cum' : 'ct'] += q;
    };
    for (const [day, dm] of daily) {
      const inCur = day >= p.from && day <= p.to;
      const inPrev = day >= p.prevFrom && day <= p.prevTo;
      if (!inCur && !inPrev) continue;
      const di = inCur ? days.indexOf(day) : -1;
      for (const [id, q] of dm) {
        const s = m.steps.get(id);
        if (!s || !q) continue;
        const tm = teams.get(s.team);
        if (tm && inCur) {
          // Bảng công đoạn của tổ: mọi bước (không chỉ bước ra tổ)
          const st = tm.stages.get(s.stage) || { stage: s.stage, qty: 0, m3: 0, cqty: 0, cm3: 0, order: s.idx };
          st.qty += q; st.m3 += q * s.part.m3f;
          if (s.count) { st.cqty += q; st.cm3 += q * s.part.m3f; }
          tm.stages.set(s.stage, st);
        }
        if (tm && s.count) {
          addTo(inCur ? tm.cur : tm.prev, s, q);
          if (inCur) tm.series[di] += q * s.part.m3f;
        }
        // Toàn nhà máy: SP xong bước cuối
        if (s.part.level === 'SP' && s.idx === s.part.steps.length - 1) {
          const b = inCur ? factory.cur : factory.prev;
          b.sp += q; b.m3 += q * s.part.m3f;
          if (inCur) factory.series[di] += q * s.part.m3f;
        }
      }
    }

    send(res, 200, {
      period, date, today, ...p, days,
      factory,
      teams: [...teams.values()]
        .sort((a, b) => teamOrder.indexOf(a.code) - teamOrder.indexOf(b.code))
        .map((x) => ({ ...x, stages: [...x.stages.values()].filter((s) => s.qty).sort((a, b) => a.order - b.order || b.qty - a.qty) })),
    });
  },
});
