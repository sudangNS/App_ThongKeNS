// GET /api/sync[?all=1] → đồng bộ sản xuất theo LSX / sản phẩm (xem _lib/sync.js).
//  Mặc định chỉ gửi cụm/SP đang có hàng về: Nghẽn (thiếu bộ, tổ sau không ráp được), Lệch bộ, Đủ bộ.
//  all=1: gửi cả cụm/SP chưa có hàng về và đã làm xong.
import { handler, send, vnNow } from './_lib/util.js';
import { requireUser } from './_lib/session.js';
import { model } from './_lib/flow.js';
import { syncView } from './_lib/sync.js';

export default handler({
  async GET(req, res) {
    const all = new URL(req.url, 'http://x').searchParams.get('all') === '1';
    const { t } = await requireUser(req, ['mo_routing', 'mo', 'mo_detail', 'bom_wood', 'pallet_log']);
    const m = model(t);
    const views = syncView(t, m);
    const out = {};
    for (const [k, list] of Object.entries(views)) {
      const counts = { block: 0, skew: 0, ok: 0, idle: 0, done: 0 };
      list.forEach((p) => { counts[p.status]++; });
      out[k] = { counts, parents: all ? list : list.filter((p) => p.status !== 'idle' && p.status !== 'done') };
    }
    send(res, 200, { today: vnNow().iso, all, teams: m.teams, ...out });
  },
});
