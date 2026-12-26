import {
  checkApiAuth,
  checkRateLimit,
  extractClientIp,
  handleAiTest,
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
  const limit = checkRateLimit(extractClientIp(req), 'ai_test');
  if (!limit.ok) {
    if (limit.retryAfterSec) res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, { ok: false, error: 'تعداد درخواست تست بیش از حد مجاز است.' });
    return;
  }
  const body = await readJsonBody(req);
  const { status, payload } = await handleAiTest(body);
  sendJson(res, status, payload);
}
