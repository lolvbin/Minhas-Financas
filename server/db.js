import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { emptyState, readBackup } from '../core.js';

const DEFAULT_CONFIG = {
  syncFromDate: '',
  autoImport: true,
  importFutureInstallments: true,
  ignoreInternalTransfers: true,
  syncIntervalMinutes: 120,
  cardMap: {},
  bankMeta: {},
  lastSyncAt: '',
  lastSyncSummary: null,
};

export function openDb(dbPath = process.env.DB_PATH || '/data/financas.db') {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state_json TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pluggy_seen (
      external_id TEXT PRIMARY KEY,
      fingerprint TEXT,
      account_id TEXT NOT NULL,
      status TEXT NOT NULL,
      tx_id TEXT,
      raw_json TEXT,
      seen_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pluggy_seen_fingerprint ON pluggy_seen(fingerprint);

    CREATE TABLE IF NOT EXISTS pending_review (
      external_id TEXT PRIMARY KEY,
      fingerprint TEXT,
      account_id TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      account_type TEXT NOT NULL,
      mapped_tx_json TEXT NOT NULL,
      reason TEXT NOT NULL,
      candidate_tx_id TEXT,
      candidate_bill_id TEXT,
      candidate_bill_month TEXT,
      candidate_invoice_key TEXT,
      raw_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      status TEXT NOT NULL,
      imported_count INTEGER NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      updated_cards INTEGER NOT NULL DEFAULT 0,
      error TEXT
    );
  `);

  const existing = db.prepare('SELECT id FROM app_state WHERE id = 1').get();
  if (!existing) {
    const now = new Date().toISOString();
    db.prepare('INSERT INTO app_state (id, state_json, revision, updated_at) VALUES (1, ?, 1, ?)').run(
      JSON.stringify(emptyState()),
      now,
    );
  }

  return {
    raw: db,

    close() {
      db.close();
    },

    getState() {
      const row = db.prepare('SELECT state_json, revision, updated_at FROM app_state WHERE id = 1').get();
      return {
        state: readBackup(row.state_json),
        revision: row.revision,
        updatedAt: row.updated_at,
      };
    },

    saveState(nextState) {
      const validated = readBackup(JSON.stringify(nextState));
      const now = new Date().toISOString();
      db.prepare('UPDATE app_state SET state_json = ?, revision = revision + 1, updated_at = ? WHERE id = 1').run(
        JSON.stringify(validated),
        now,
      );
      return this.getState();
    },

    getConfig() {
      const rows = db.prepare('SELECT key, value FROM sync_config').all();
      const cfg = { ...DEFAULT_CONFIG, cardMap: {}, bankMeta: {} };
      for (const row of rows) {
        try {
          cfg[row.key] = JSON.parse(row.value);
        } catch {
          cfg[row.key] = row.value;
        }
      }
      return cfg;
    },

    setConfig(partial) {
      const stmt = db.prepare(
        'INSERT INTO sync_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      );
      for (const [key, value] of Object.entries(partial)) {
        if (value === undefined) continue;
        stmt.run(key, JSON.stringify(value));
      }
      return this.getConfig();
    },

    findSeen(externalId, fingerprint) {
      if (externalId) {
        const byId = db.prepare('SELECT * FROM pluggy_seen WHERE external_id = ?').get(externalId);
        if (byId) return byId;
      }
      if (fingerprint) {
        const byFp = db.prepare('SELECT * FROM pluggy_seen WHERE fingerprint = ?').get(fingerprint);
        if (byFp) return byFp;
      }
      return null;
    },

    markSeen({ externalId, fingerprint = null, accountId, status, txId = null, raw = null }) {
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO pluggy_seen (external_id, fingerprint, account_id, status, tx_id, raw_json, seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(external_id) DO UPDATE SET
          fingerprint = COALESCE(excluded.fingerprint, pluggy_seen.fingerprint),
          status = excluded.status,
          tx_id = COALESCE(excluded.tx_id, pluggy_seen.tx_id),
          seen_at = excluded.seen_at
      `).run(externalId, fingerprint, accountId, status, txId, raw ? JSON.stringify(raw) : null, now);
    },

    markSeenByTxId(txId, status) {
      const now = new Date().toISOString();
      db.prepare('UPDATE pluggy_seen SET status = ?, seen_at = ? WHERE tx_id = ?').run(status, now, txId);
    },

    updateSeenTxLink(externalId, txId, status = 'linked') {
      const now = new Date().toISOString();
      db.prepare('UPDATE pluggy_seen SET tx_id = ?, status = ?, seen_at = ? WHERE external_id = ?').run(
        txId,
        status,
        now,
        externalId,
      );
    },

    getPendingReviews() {
      const rows = db.prepare('SELECT * FROM pending_review ORDER BY created_at DESC').all();
      return rows.map((r) => ({
        externalId: r.external_id,
        fingerprint: r.fingerprint,
        accountId: r.account_id,
        bankName: r.bank_name,
        accountType: r.account_type,
        mappedTx: JSON.parse(r.mapped_tx_json),
        reason: r.reason,
        candidateTxId: r.candidate_tx_id,
        candidateBillId: r.candidate_bill_id,
        candidateBillMonth: r.candidate_bill_month,
        candidateInvoiceKey: r.candidate_invoice_key,
        createdAt: r.created_at,
      }));
    },

    getPendingReview(externalId) {
      const r = db.prepare('SELECT * FROM pending_review WHERE external_id = ?').get(externalId);
      if (!r) return null;
      return {
        externalId: r.external_id,
        fingerprint: r.fingerprint,
        accountId: r.account_id,
        bankName: r.bank_name,
        accountType: r.account_type,
        mappedTx: JSON.parse(r.mapped_tx_json),
        reason: r.reason,
        candidateTxId: r.candidate_tx_id,
        candidateBillId: r.candidate_bill_id,
        candidateBillMonth: r.candidate_bill_month,
        candidateInvoiceKey: r.candidate_invoice_key,
        raw: r.raw_json ? JSON.parse(r.raw_json) : null,
        createdAt: r.created_at,
      };
    },

    upsertPendingReview(item) {
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO pending_review (
          external_id, fingerprint, account_id, bank_name, account_type,
          mapped_tx_json, reason, candidate_tx_id, candidate_bill_id,
          candidate_bill_month, candidate_invoice_key, raw_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(external_id) DO UPDATE SET
          mapped_tx_json = excluded.mapped_tx_json,
          reason = excluded.reason,
          candidate_tx_id = excluded.candidate_tx_id,
          candidate_bill_id = excluded.candidate_bill_id,
          candidate_bill_month = excluded.candidate_bill_month,
          candidate_invoice_key = excluded.candidate_invoice_key
      `).run(
        item.externalId,
        item.fingerprint || null,
        item.accountId,
        item.bankName,
        item.accountType,
        JSON.stringify(item.mappedTx),
        item.reason,
        item.candidateTxId || null,
        item.candidateBillId || null,
        item.candidateBillMonth || null,
        item.candidateInvoiceKey || null,
        item.raw ? JSON.stringify(item.raw) : null,
        now,
      );
    },

    deletePendingReview(externalId) {
      db.prepare('DELETE FROM pending_review WHERE external_id = ?').run(externalId);
    },

    clearAllPendingReviews() {
      db.prepare('DELETE FROM pending_review').run();
    },

    clearAllPluggyHistory() {
      db.prepare('DELETE FROM pending_review').run();
      db.prepare('DELETE FROM pluggy_seen').run();
    },

    recordSyncRun({ startedAt, finishedAt, status, imported = 0, review = 0, skipped = 0, updatedCards = 0, error = null }) {
      db.prepare(`
        INSERT INTO sync_runs (started_at, finished_at, status, imported_count, review_count, skipped_count, updated_cards, error)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(startedAt, finishedAt, status, imported, review, skipped, updatedCards, error);
    },

    getRecentSyncRuns(limit = 10) {
      return db
        .prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT ?')
        .all(limit)
        .map((r) => ({
          id: r.id,
          startedAt: r.started_at,
          finishedAt: r.finished_at,
          status: r.status,
          imported: r.imported_count,
          review: r.review_count,
          skipped: r.skipped_count,
          updatedCards: r.updated_cards,
          error: r.error,
        }));
    },
  };
}
