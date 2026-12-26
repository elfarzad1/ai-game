import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  checkApiAuth,
  checkRateLimit,
  extractClientIp,
  getAiModelsPayload,
  getAiStatusPayload,
  handleAiRoute,
  handleAiTest,
  resetServerUsage,
} from './src/server/aiCore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const HOST = process.env.HOST || '0.0.0.0';

  app.use('/api/ai', (req, res, next) => {
    const auth = checkApiAuth(req.headers);
    if (!auth.ok) {
      res.status(401).json({ ok: false, error: auth.error });
      return;
    }
    next();
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json(getAiStatusPayload());
  });

  app.get('/api/ai/models', (_req, res) => {
    res.json(getAiModelsPayload());
  });

  app.post('/api/ai/reset-usage', (req, res) => {
    const limit = checkRateLimit(extractClientIp(req), 'ai_reset');
    if (!limit.ok) {
      if (limit.retryAfterSec) res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ ok: false, error: 'تعداد درخواست بیش از حد مجاز است.' });
      return;
    }
    res.json({ ok: true, usage: resetServerUsage() });
  });

  app.post('/api/ai/test', async (req, res) => {
    const limit = checkRateLimit(extractClientIp(req), 'ai_test');
    if (!limit.ok) {
      if (limit.retryAfterSec) res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ ok: false, error: 'تعداد درخواست تست بیش از حد مجاز است.' });
      return;
    }
    const { status, payload } = await handleAiTest(req.body ?? {});
    res.status(status).json(payload);
  });

  app.post('/api/ai/route', async (req, res) => {
    const limit = checkRateLimit(extractClientIp(req), 'ai_route');
    if (!limit.ok) {
      if (limit.retryAfterSec) res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ ok: false, error: 'تعداد درخواست هوش مصنوعی بیش از حد مجاز است.' });
      return;
    }
    const { status, payload } = await handleAiRoute(req.body ?? {});
    res.status(status).json(payload);
  });

  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    if (disableHmr) {
      // In Vite 8 middleware mode, setting hmr: false alone still opens a WS server
      // on port 24678 and causes /@vite/client to connect via WebSocket, which fails
      // behind single-port HTTPS proxies. Provide CSS/query/HMR no-op exports with no WS.
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, window.location.origin);
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
const BaseElement = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};
export class ErrorOverlay extends BaseElement {}
`);
      });
    }

    const vite = await createViteServer({
      server: disableHmr
        ? { middlewareMode: true, hmr: false, ws: false, watch: null }
        : { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`AI Escape Room Engine server listening on http://${HOST}:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
