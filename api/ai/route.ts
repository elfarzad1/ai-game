import {
  checkApiAuth,
  checkRateLimit,
  extractClientIp,
  handleAiRoute,
  readJsonBody,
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
  const limit = checkRateLimit(extractClientIp(req), 'ai_route');
  if (!limit.ok) {
    if (limit.retryAfterSec) res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { ok: false, error: 'تعداد درخواست هوش مصنوعی بیش از حد مجاز است.' });
    return;
  }
  const body = await readJsonBody(req);
  const { status, payload } = await handleAiRoute(body);
  sendJson(res, status, payload);
}
