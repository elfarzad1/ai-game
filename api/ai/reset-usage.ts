import {
  checkApiAuth,
  checkRateLimit,
  extractClientIp,
  resetServerUsage,
  sendJson,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../../src/server/aiCore.js';

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    return;
  }
  const auth = checkApiAuth(req.headers);
  if (!auth.ok) {
    sendJson(res, 401, { ok: false, error: auth.error });
    return;
  }
  const limit = checkRateLimit(extractClientIp(req), 'ai_reset');
  if (!limit.ok) {
    if (limit.retryAfterSec) res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { ok: false, error: 'تعداد درخواست بیش از حد مجاز است.' });
    return;
  }
  sendJson(res, 200, { ok: true, usage: resetServerUsage() });
}
