// Express bootstrap (task 2.1): mounts /api routers, serves generated media at
// /storage, and in production additionally serves the built PWA
// (frontend/dist) with an SPA fallback from the same origin/port
// (Requirements 1.1, 1.2). Route modules built by sibling tasks are mounted
// defensively so the server boots while they are still missing.

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import cors from 'cors';
import { getPort, isProduction } from './config/env.js';
import { STORAGE_ROOT, FRONTEND_DIST, ensureStorageDirs } from './lib/paths.js';

// Mounted defensively — sibling tasks (2.4, 2.5) own these files.
const ROUTERS = [
  { prefix: '/api/health', path: './routes/health.js' },
  { prefix: '/api/kits', path: './routes/kits.js' },
];
const loadedRouters = [];
for (const { prefix, path: routerPath } of ROUTERS) {
  try {
    const mod = await import(routerPath);
    const router = mod.default ?? mod.router;
    if (typeof router === 'function') {
      loadedRouters.push({ prefix, router });
    }
  } catch {
    // Route file not yet created by its sibling task — skip silently.
  }
}

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  // Generated media live under backend/storage and stay addressable as
  // /storage/... in both modes (production single-origin serving and the Vite
  // dev proxy). The directory is created eagerly so uploads and pipeline
  // stages always have /storage/jobs available.
  ensureStorageDirs();
  app.use('/storage', express.static(STORAGE_ROOT));

  // ---- API routes ---------------------------------------------------------
  const mounted = new Set();
  for (const { prefix, router } of loadedRouters) {
    app.use(prefix, router);
    mounted.add(prefix);
  }
  if (!mounted.has('/api/health')) {
    // Minimal stub so operators can probe the service before task 2.4 lands.
    app.get('/api/health', (_req, res) => res.json({ ok: true, ffmpeg: false, activeRenders: 0 }));
  }
  if (!mounted.has('/api/kits')) {
    app.use('/api/kits', (_req, res) => res.status(503).json({ error: 'Kit routes not mounted yet' }));
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // ---- Production single-origin PWA serving -------------------------------
  if (isProduction()) {
    app.use(express.static(FRONTEND_DIST));
    // SPA fallback for client-side navigation; API and media namespaces keep
    // their own 404 semantics instead of returning index.html.
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      if (req.path.startsWith('/api') || req.path.startsWith('/storage')) return next();
      const indexPath = path.join(FRONTEND_DIST, 'index.html');
      if (!fs.existsSync(indexPath)) return next();
      res.sendFile(indexPath);
    });
  }

  // JSON error handler: pipeline bugs must never crash the process.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error('[server] unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

export const app = createApp();

export const startServer = () => {
  const PORT = getPort();
  const server = app.listen(PORT, () =>
    console.log(`[server] DukaanStudio backend listening on :${PORT} (NODE_ENV=${process.env.NODE_ENV ?? 'development'})`),
  );
  return server;
};

// Start only when run directly (npm start / node src/server.js).
const invokedScript = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedScript && import.meta.url === invokedScript) {
  startServer();
}
