// Adaptador de persistência em localStorage com a mesma interface do SQLite (server/db.js),
// permitindo rodar o motor Open Finance (sync-engine.js) 100% no celular/navegador sem servidor.
import { emptyState, readBackup } from './core.js';

const DEFAULT_CONFIG = {
  syncFromDate: '',
  autoImport: true,
  importFutureInstallments: true,
  ignoreInternalTransfers: true,
  syncIntervalMinutes: 1440,
  cardMap: {},
  bankMeta: {},
  lastSyncAt: '',
  lastSyncSummary: null,
};

export function createLocalStore(storage = globalThis.localStorage, { stateKey = 'financas', prefix = 'financas_direct' } = {}) {
  const keys = {
    config: `${prefix}_config`,
    seen: `${prefix}_seen`,
    reviews: `${prefix}_reviews`,
    runs: `${prefix}_runs`,
    rev: `${prefix}_rev`,
  };

  const readJson = (k, fallback) => {
    try {
      const raw = storage.getItem(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const writeJson = (k, val) => storage.setItem(k, JSON.stringify(val));

  return {
    getState() {
      const raw = storage.getItem(stateKey);
      const state = raw ? readBackup(raw) : emptyState();
      const revision = Number(storage.getItem(keys.rev) || 1);
      return { state, revision, updatedAt: new Date().toISOString() };
    },

    saveState(nextState) {
      const validated = readBackup(JSON.stringify(nextState));
      storage.setItem(stateKey, JSON.stringify(validated));
      const revision = Number(storage.getItem(keys.rev) || 1) + 1;
      storage.setItem(keys.rev, String(revision));
      return { state: validated, revision, updatedAt: new Date().toISOString() };
    },

    getConfig() {
      return { ...DEFAULT_CONFIG, cardMap: {}, bankMeta: {}, ...readJson(keys.config, {}) };
    },

    setConfig(partial) {
      const next = { ...this.getConfig(), ...partial };
      writeJson(keys.config, next);
      return next;
    },

    findSeen(externalId, fingerprint) {
      const seen = readJson(keys.seen, {});
      if (externalId && seen[externalId]) return seen[externalId];
      if (fingerprint) {
        return Object.values(seen).find((s) => s.fingerprint && s.fingerprint === fingerprint) || null;
      }
      return null;
    },

    markSeen({ externalId, fingerprint = null, accountId, status, txId = null }) {
      const seen = readJson(keys.seen, {});
      const prev = seen[externalId] || {};
      seen[externalId] = {
        external_id: externalId,
        fingerprint: fingerprint || prev.fingerprint || null,
        account_id: accountId || prev.account_id || '',
        status,
        tx_id: txId || prev.tx_id || null,
        seen_at: new Date().toISOString(),
      };
      writeJson(keys.seen, seen);
    },

    markSeenByTxId(txId, status) {
      const seen = readJson(keys.seen, {});
      for (const entry of Object.values(seen)) {
        if (entry.tx_id === txId) {
          entry.status = status;
          entry.seen_at = new Date().toISOString();
        }
      }
      writeJson(keys.seen, seen);
    },

    updateSeenTxLink(externalId, txId, status = 'linked') {
      const seen = readJson(keys.seen, {});
      if (seen[externalId]) {
        seen[externalId].tx_id = txId;
        seen[externalId].status = status;
        seen[externalId].seen_at = new Date().toISOString();
        writeJson(keys.seen, seen);
      }
    },

    getPendingReviews() {
      return Object.values(readJson(keys.reviews, {})).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      );
    },

    getPendingReview(externalId) {
      return readJson(keys.reviews, {})[externalId] || null;
    },

    upsertPendingReview(item) {
      const reviews = readJson(keys.reviews, {});
      const { raw: _raw, ...clean } = item;
      reviews[item.externalId] = { ...clean, createdAt: reviews[item.externalId]?.createdAt || new Date().toISOString() };
      writeJson(keys.reviews, reviews);
    },

    deletePendingReview(externalId) {
      const reviews = readJson(keys.reviews, {});
      delete reviews[externalId];
      writeJson(keys.reviews, reviews);
    },

    clearAllPendingReviews() {
      writeJson(keys.reviews, {});
    },

    clearAllPluggyHistory() {
      writeJson(keys.reviews, {});
      writeJson(keys.seen, {});
    },

    recordSyncRun(run) {
      const runs = readJson(keys.runs, []);
      runs.unshift({ id: Date.now(), ...run });
      writeJson(keys.runs, runs.slice(0, 10));
    },

    getRecentSyncRuns(limit = 10) {
      return readJson(keys.runs, []).slice(0, limit);
    },
  };
}
