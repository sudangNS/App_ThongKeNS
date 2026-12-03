// GET  /api/auth  → { clientId, user | null, maintenance } (đang bảo trì: app hiện trang bảo trì, trừ kỹ thuật)
// POST /api/auth  { credential } → đăng nhập bằng ID token Google
// DELETE /api/auth → đăng xuất
import { handler, send, readBody, HttpError, env } from './_lib/util.js';
import { load, teamList } from './_lib/data.js';
import { verifyGoogleIdToken, sessionCookie, clearCookie, sessionOf, accessIn } from './_lib/session.js';
import { scope } from './_lib/factory.js';
import { maintenanceState, maintView } from './_lib/maintenance.js';

const view = (acc, t, picture) => ({ ...acc, picture: picture || '', teamList: teamList(scope(t, acc.factory)) });

export default handler({
  async GET(req, res) {
    const clientId = env('GOOGLE_CLIENT_ID');
    const s = sessionOf(req);
    const m = await maintenanceState();
    if (!s) return send(res, 200, { clientId, user: null, maintenance: maintView(m) });
    const t = await load(['users', 'to', 'works']);
    const acc = accessIn(req, s.email, t);
    if (!acc) {
      return send(res, 200, { clientId, user: null, maintenance: maintView(m), error: 'Tài khoản đã bị khoá hoặc chưa được cấp quyền' }, { 'Set-Cookie': clearCookie() });
    }
    send(res, 200, { clientId, user: view(acc, t, s.picture), maintenance: maintView(m, true) });
  },

  async POST(req, res) {
    const { credential } = await readBody(req);
    const g = await verifyGoogleIdToken(credential);
    const t = await load(['users', 'to', 'works'], ['users']);
    const acc = accessIn(req, g.email, t);
    if (!acc) throw new HttpError(403, `Email ${g.email} chưa có trong tab Users hoặc chưa được kích hoạt (active = TRUE). Liên hệ quản trị.`);
    // Đang bảo trì vẫn cho đăng nhập (để kỹ thuật vào được); người khác thấy trang bảo trì ở app
    send(res, 200, { user: view(acc, t, g.picture), maintenance: maintView(await maintenanceState(), true) }, { 'Set-Cookie': sessionCookie({ ...g, name: acc.name }) });
  },

  async DELETE(req, res) {
    send(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
  },
});
