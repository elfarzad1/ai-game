import {
  checkApiAuth,
  getAiStatusPayload,
  sendJson,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../../src/server/aiCore.js';

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    return;
  }
  const auth = checkApiAuth(req.headers);
  if (!auth.ok) {
    sendJson(res, 401, { ok: false, error: auth.error });
    return;
  }
  sendJson(res, 200, getAiStatusPayload());
}
