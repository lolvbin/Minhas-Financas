import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createPluggyClient } from './pluggy.js';
import {
  calibrateBalanceFromPluggy,
  cleanResyncFromPluggy,
  mergeOfflineClientState,
  resolvePendingReviewItem,
  runPluggySync,
} from './sync.js';

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const PUBLIC_DIR = resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3003);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const ALLOWED_STATIC = new Set([
  '/index.html',
  '/app.js',
  '/core.js',
  '/pluggy.js',
  '/sync-engine.js',
  '/local-store.js',
  '/style.css',
  '/sw.js',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/tests.html',
  '/demo.js',
]);

const db = openDb();
const pluggy = createPluggyClient();
let syncInProgress = false;

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Private-Network': 'true',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) {
        rejectBody(new Error('Payload muito grande.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolveBody(raw ? JSON.parse(raw) : {});
      } catch {
        rejectBody(new Error('JSON inválido.'));
      }
    });
    req.on('error', rejectBody);
  });
}

async function triggerSync(overrideFromDate = '') {
  if (!pluggy.isConfigured()) {
    throw new Error('Pluggy não configurado neste servidor.');
  }
  if (syncInProgress) {
    throw new Error('Sincronização já está em andamento.');
  }
  syncInProgress = true;
  const startedAt = new Date().toISOString();
  try {
    return await runPluggySync({ db, pluggy, overrideFromDate });
  } catch (err) {
    db.recordSyncRun({
      startedAt,
      finishedAt: new Date().toISOString(),
      status: 'error',
      error: err.message,
    });
    throw err;
  } finally {
    syncInProgress = false;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Private-Network': 'true',
      });
      res.end();
      return;
    }

    // ---------- API ----------
    if (pathname === '/api/health' && req.method === 'GET') {
      const { revision, updatedAt } = db.getState();
      const cfg = db.getConfig();
      sendJson(res, 200, {
        ok: true,
        revision,
        updatedAt,
        pluggyConfigured: pluggy.isConfigured(),
        syncInProgress,
        lastSyncAt: cfg.lastSyncAt,
        pendingCount: db.getPendingReviews().length,
      });
      return;
    }

    if (pathname === '/api/state' && req.method === 'GET') {
      const { state, revision, updatedAt } = db.getState();
      sendJson(res, 200, {
        state,
        revision,
        updatedAt,
        pendingReviews: db.getPendingReviews(),
        config: db.getConfig(),
        pluggyConfigured: pluggy.isConfigured(),
        syncInProgress,
        recentRuns: db.getRecentSyncRuns(5),
      });
      return;
    }

    if (pathname === '/api/sync/merge' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = mergeOfflineClientState({
        db,
        clientState: body.state,
        baseRevision: Number(body.baseRevision || 0),
        deletedIds: body.deletedIds || {},
      });
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/state/restore' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const saved = db.saveState(body.state);
      db.clearAllPendingReviews();
      if (body.resetSyncFromDate) {
        db.setConfig({ syncFromDate: '' });
      }
      sendJson(res, 200, {
        state: saved.state,
        revision: saved.revision,
        updatedAt: saved.updatedAt,
        pendingReviews: [],
        config: db.getConfig(),
      });
      return;
    }

    if (pathname === '/api/config' && req.method === 'PUT') {
      const body = await readJsonBody(req);
      const allowed = {};
      if (typeof body.syncFromDate === 'string') allowed.syncFromDate = body.syncFromDate.trim();
      if (typeof body.autoImport === 'boolean') allowed.autoImport = body.autoImport;
      if (typeof body.importFutureInstallments === 'boolean') {
        allowed.importFutureInstallments = body.importFutureInstallments;
      }
      if (typeof body.ignoreInternalTransfers === 'boolean') {
        allowed.ignoreInternalTransfers = body.ignoreInternalTransfers;
      }
      if (Number.isFinite(Number(body.syncIntervalMinutes)) && Number(body.syncIntervalMinutes) >= 15) {
        allowed.syncIntervalMinutes = Math.round(Number(body.syncIntervalMinutes));
      }
      if (body.cardMap && typeof body.cardMap === 'object') {
        allowed.cardMap = body.cardMap;
      }
      const config = db.setConfig(allowed);
      sendJson(res, 200, { config });
      return;
    }

    if (pathname === '/api/pluggy/sync' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = await triggerSync(typeof body.syncFromDate === 'string' ? body.syncFromDate : '');
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/pluggy/calibrate-balance' && req.method === 'POST') {
      const result = calibrateBalanceFromPluggy({ db });
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/api/pluggy/clean-resync' && req.method === 'POST') {
      if (!pluggy.isConfigured()) throw new Error('Pluggy não configurado neste servidor.');
      if (syncInProgress) throw new Error('Sincronização já está em andamento.');
      const body = await readJsonBody(req);
      syncInProgress = true;
      try {
        const result = await cleanResyncFromPluggy({
          db,
          pluggy,
          syncFromDate: typeof body.syncFromDate === 'string' && body.syncFromDate ? body.syncFromDate : '2026-12-01',
          preserveUnlinkedCards: Boolean(body.preserveUnlinkedCards),
          calibrateBalance: body.calibrateBalance !== false,
        });
        sendJson(res, 200, result);
      } finally {
        syncInProgress = false;
      }
      return;
    }

    const reviewMatch = /^\/api\/pluggy\/review\/([^/]+)$/.exec(pathname);
    if (reviewMatch && req.method === 'POST') {
      const externalId = decodeURIComponent(reviewMatch[1]);
      const body = await readJsonBody(req);
      const result = resolvePendingReviewItem({
        db,
        externalId,
        action: body.action,
        edits: body.edits || {},
      });
      sendJson(res, 200, result);
      return;
    }

    // ---------- Static Frontend ----------
    if (req.method === 'GET') {
      const target = pathname === '/' ? '/index.html' : pathname;
      if (ALLOWED_STATIC.has(target)) {
        const fullPath = join(PUBLIC_DIR, target.slice(1));
        if (existsSync(fullPath) && statSync(fullPath).isFile()) {
          const ext = extname(fullPath);
          res.writeHead(200, {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Cache-Control': ext === '.png' ? 'public, max-age=86400' : 'no-cache',
          });
          res.end(readFileSync(fullPath));
          return;
        }
      }
    }

    sendJson(res, 404, { error: 'Rota não encontrada.' });
  } catch (err) {
    console.error('[server error]', err);
    sendJson(res, 400, { error: err.message || 'Erro interno.' });
  }
});

// Background periodic sync scheduler
let schedulerTimer = null;
function scheduleBackgroundSync() {
  if (schedulerTimer) clearInterval(schedulerTimer);
  const cfg = db.getConfig();
  const intervalMs = Math.max(15, Number(cfg.syncIntervalMinutes || 120)) * 60 * 1000;
  schedulerTimer = setInterval(async () => {
    if (!pluggy.isConfigured() || syncInProgress) return;
    try {
      const res = await triggerSync();
      console.log('[pluggy scheduler]', JSON.stringify(res.summary));
    } catch (err) {
      console.error('[pluggy scheduler error]', err.message);
    }
  }, intervalMs);
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Minhas Finanças server running on http://0.0.0.0:${PORT} (pluggy=${pluggy.isConfigured()})`);
  scheduleBackgroundSync();
});
