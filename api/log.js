// GET /api/log?date=YYYY-MM-DD[&team=SC]
// Nhật ký thống kê theo dòng thời gian (mới nhất trước) của 1 ngày, theo GIỜ GHI NHẬN (created_at):
//  - Nhập sản lượng / ghi bù công đoạn bỏ qua / huỷ dòng / chuyển LSX  (tab Pallet Log)
//  - Giao pallet / nhận pallet / trả lại pallet                           (tab Pallet)
// Mỗi dòng nhập SL có cờ `count` = công đoạn đó có được tính vào sản lượng tổ hay không (công đoạn cuối của tổ).
import { handler, send, HttpError, vnNow, parseDay, num, norm } from './_lib/util.js';
import { requireUser } from './_lib/session.js';
import { logState, isCounted } from './_lib/data.js';
import { model, palletFlow, isTransferNote, CANCEL_PREFIX, SKIP_NOTE } from './_lib/flow.js';

const MAX_EVENTS = 800;
const timeOf = (s) => {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s || '');
  return m ? `${m[1].padStart(2, '0')}:${m[2]}:${(m[3] || '0').padStart(2, '0')}` : '';
};

export default handler({
  async GET(req, res) {
    const url = new URL(req.url, 'http://x');
    const today = vnNow().iso;
    const date = url.searchParams.get('date') || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Ngày không hợp lệ');
    const team = String(url.searchParams.get('team') || '').toUpperCase();

    const { t } = await requireUser(req, ['mo_routing', 'mo', 'mo_detail', 'bom_wood', 'pallet', 'pallet_log']);
    const m = model(t);
    const flow = palletFlow(t, m);
    const flowById = new Map(flow.map((f) => [f.id, f]));
    const palletNo = new Map(t.pallet.rows.map((p) => [p.pallet_id, p.pallet_no]));
    const names = new Map(t.users.rows.map((u) => [String(u.email).trim().toLowerCase(), u.full_name || u.email]));
    const who = (email) => names.get(String(email || '').trim().toLowerCase()) || email || '';
    const partInfo = (p) => ({ partRef: p.ref, partName: p.name, level: p.level, moNo: p.moNo, lsxStt: p.lsxStt, product: p.product });

    const events = [];
    // ----- Pallet Log -----
    for (const l of t.pallet_log.all || t.pallet_log.rows) {
      if (parseDay(l.created_at) !== date) continue;
      const s = m.steps.get(String(l.mo_route_id || '').trim());
      if (!s || (team && s.team !== team)) continue;
      const note = String(l.note || '');
      const type = note.startsWith(CANCEL_PREFIX) ? 'cancel' : isTransferNote(note) ? 'transfer' : note.startsWith(SKIP_NOTE) ? 'fill' : 'add';
      const work = parseDay(l.work_date);
      events.push({
        type, time: timeOf(l.created_at), at: l.created_at, by: who(l.created_by),
        team: s.team, teamName: m.teamName(s.team), stage: s.stage, stepNo: s.no, count: !!s.count,
        ...partInfo(s.part), code: `${s.part.ref}-${s.team}`,
        pallet: palletNo.get(l.pallet_id) || '', qty: num(l.qty), ng: num(l.qty_ng),
        m3: num(l.qty) * s.part.m3f, workDate: work && work !== date ? work : '',
        worker: l.worker || '', note, state: logState(l), valid: isCounted(l),
      });
    }
    // ----- Giao / nhận / trả lại pallet -----
    for (const r of t.pallet.rows) {
      const f = flowById.get(r.pallet_id);
      if (!f) continue;
      const p = m.steps.get(f.stepId).part;
      const base = {
        ...partInfo(p), code: f.code, pallet: f.no, qty: f.qtyOut, m3: f.qtyOut * p.m3f,
        team: f.team, teamName: f.teamName, stage: f.exitStage,
        toTeam: f.dest?.team || '', toTeamName: f.dest?.teamName || '', toStage: f.dest?.stage || '',
      };
      const match = !team || f.team === team || f.dest?.team === team;
      if (!match) continue;
      if (r.closed_at && parseDay(r.closed_at) === date) {
        events.push({ ...base, type: 'deliver', time: timeOf(r.closed_at), at: r.closed_at, by: who(r.closed_by) });
      }
      if (r.received_at && parseDay(r.received_at) === date) {
        events.push({ ...base, type: 'receive', time: timeOf(r.received_at), at: r.received_at, by: who(r.received_by) });
      }
      // Trả lại ghi trong note: "TRẢ LẠI dd/mm/yyyy HH:MM – Tên: lý do" (có thể nhiều lần, nối bằng " | ")
      for (const part of String(r.note || '').split(' | ')) {
        const mm = /^TRẢ LẠI (\d{1,2}\/\d{1,2}\/\d{4}) (\d{1,2}:\d{2})\s*–\s*([^:]*):\s*(.*)$/.exec(part.trim());
        if (!mm || parseDay(mm[1]) !== date) continue;
        events.push({ ...base, type: 'return', time: timeOf(mm[2]), at: `${mm[1]} ${mm[2]}`, by: mm[3].trim(), note: mm[4] });
      }
    }

    events.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
    // Tóm tắt trong ngày: SL được tính sản lượng tổ (dòng nhập + bù + huỷ, không tính chuyển LSX)
    const sum = { lines: 0, counted: 0, m3: 0, people: 0, pending: 0 };
    const people = new Set();
    for (const e of events) {
      if (!['add', 'fill', 'cancel'].includes(e.type) || e.state === 'deleted') continue;
      sum.lines++;
      people.add(norm(e.by));
      if (e.state === 'pending') sum.pending++;
      if (e.count && e.valid) { sum.counted += e.qty; sum.m3 += e.m3; }
    }
    sum.people = people.size;

    send(res, 200, {
      date, today, team,
      teams: m.teams.map((x) => ({ code: x.code, name: x.name })),
      sum, more: Math.max(0, events.length - MAX_EVENTS),
      events: events.slice(0, MAX_EVENTS),
    });
  },
});
