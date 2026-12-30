import * as c from './core.js';
import { createPluggyClient, parsePluggyItems } from './pluggy.js';
import { createLocalStore } from './local-store.js';
import {
  calibrateBalanceFromPluggy,
  cleanResyncFromPluggy,
  resolvePendingReviewItem,
  runPluggySync,
} from './sync-engine.js';

const KEY = 'financas';
const SYNC_KEY = 'financas_sync';
const THEME_KEY = 'financas_theme';
const EXPENSE = ['Mercado', 'Alimentação', 'Transporte', 'Casa', 'Saúde', 'Lazer', 'Estudos', 'Compras', 'Assinaturas', 'Outros'];
const INCOME = ['Salário', 'Extra', 'Presente', 'Outros'];
const COLORS = [['', 'Esmeralda'], ['#8a2be2', 'Roxo'], ['#ec7000', 'Laranja'], ['#009ee3', 'Azul'], ['#1e5bc6', 'Azul escuro'],
  ['#16a34a', 'Verde'], ['#d92d20', 'Vermelho'], ['#db2777', 'Rosa'], ['#c99700', 'Dourado'], ['#475569', 'Grafite']];

const $ = (sel) => document.querySelector(sel);
const view = $('#view');
const dialog = $('#dialog');
const form = $('#form');

// ---------- Ícones SVG ----------

const svg = (paths, size = 20, vb = '0 0 24 24') =>
  `<svg width="${size}" height="${size}" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const ICONS = {
  home: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.8V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.8"/><path d="M9.5 21v-6h5v6"/>', 21),
  list: svg('<path d="M6 3h9l4 4v14H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5"/><path d="M9 12h6"/><path d="M9 16h4"/>', 21),
  plus: svg('<path d="M12 5v14"/><path d="M5 12h14"/>', 22),
  cards: svg('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/><path d="M6.5 15h4"/>', 21),
  bills: svg('<path d="M3 10h18"/><path d="M5 10v8"/><path d="M10 10v8"/><path d="M14 10v8"/><path d="M19 10v8"/><path d="M2 20h20"/><path d="M12 3 3 8v2h18V8l-9-5Z"/>', 21),
  goals: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>', 21),
  sync: svg('<path d="M20 11a8 8 0 0 0-14.5-4.5L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.5 4.5L21 15"/><path d="M21 20v-5h-5"/>', 18),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>', 18),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/>', 18),
  moon: svg('<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z"/>', 18),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 17),
  trendUp: svg('<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>', 16),
  trendDown: svg('<path d="m3 7 6 6 4-4 8 8"/><path d="M15 17h6v-6"/>', 16),
  calendar: svg('<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M16 2.5v4"/><path d="M8 2.5v4"/><path d="M3 10h18"/>', 16),
  wallet: svg('<path d="M3 7a2 2 0 0 1 2-2h14v4H5a2 2 0 0 1-2-2Z"/><path d="M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5"/><circle cx="16.5" cy="14" r="1.2" fill="currentColor"/>', 16),
  edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>', 15),
  nfc: svg('<path d="M6.5 8.5a6 6 0 0 1 0 7"/><path d="M10 6a10 10 0 0 1 0 12"/><path d="M13.5 3.5a14 14 0 0 1 0 17"/>', 20),
  chip: '<svg width="34" height="26" viewBox="0 0 34 26" fill="none" aria-hidden="true"><rect x="0.75" y="0.75" width="32.5" height="24.5" rx="4.5" fill="rgba(255,255,255,0.22)" stroke="rgba(255,255,255,0.55)" stroke-width="1.2"/><path d="M1 9h10m12 0h10M1 17h10m12 0h10M11 1v24M23 1v24" stroke="rgba(255,255,255,0.45)" stroke-width="1"/></svg>',
  // Categorias
  catMercado: svg('<path d="M6 6h15l-1.5 9h-12z"/><path d="M6 6 5 3H2"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17.5" cy="19.5" r="1.3"/>', 18),
  catAlimentacao: svg('<path d="M4 3v7a3 3 0 0 0 6 0V3"/><path d="M7 3v18"/><path d="M16 3v18"/><path d="M16 3c2.5 0 4 2.2 4 5.5S18.5 14 16 14"/>', 18),
  catTransporte: svg('<path d="M5 11 7 6h10l2 5"/><rect x="3" y="11" width="18" height="6" rx="2"/><circle cx="7" cy="17" r="1.5"/><circle cx="17" cy="17" r="1.5"/>', 18),
  catCasa: svg('<path d="M3 11 12 4l9 7"/><path d="M6 10v10h12V10"/>', 18),
  catSaude: svg('<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z"/>', 18),
  catLazer: svg('<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="m10 9.5 5 2.5-5 2.5v-5Z"/>', 18),
  catEstudos: svg('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>', 18),
  catCompras: svg('<path d="M6 8h12l1 12H5L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>', 18),
  catAssinaturas: svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m10 9.5 5 2.5-5 2.5v-5Z"/>', 18),
  catPix: svg('<path d="M7 10h10l-3-3"/><path d="M17 14H7l3 3"/>', 18),
  catSalario: svg('<path d="M3 10h18"/><path d="M5 10v8"/><path d="M12 10v8"/><path d="M19 10v8"/><path d="M2 20h20"/><path d="M12 3 3 8v2h18V8l-9-5Z"/>', 18),
  catOutros: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v8"/><path d="M9.5 10.5c0-1 1-1.5 2.5-1.5s2.5.6 2.5 1.5-1 1.4-2.5 1.5-2.5.6-2.5 1.5 1 1.5 2.5 1.5 2.5-.6 2.5-1.5"/>', 18),
};

function catIcon(category, kind = 'expense') {
  if (kind === 'payment') return ICONS.cards;
  if (kind === 'income') return category === 'Salário' ? ICONS.catSalario : ICONS.catPix;
  switch (category) {
    case 'Mercado': return ICONS.catMercado;
    case 'Alimentação': return ICONS.catAlimentacao;
    case 'Transporte': return ICONS.catTransporte;
    case 'Casa': return ICONS.catCasa;
    case 'Saúde': return ICONS.catSaude;
    case 'Lazer': return ICONS.catLazer;
    case 'Estudos': return ICONS.catEstudos;
    case 'Compras': return ICONS.catCompras;
    case 'Assinaturas': return ICONS.catAssinaturas;
    case 'Salário': return ICONS.catSalario;
    default: return ICONS.catOutros;
  }
}

// ---------- Estado & Sincronização ----------

let state = load();
let month = c.today().slice(0, 7);
let tab = 'home';
const filter = { type: 'all', from: '', to: '', days: 10, q: '', showPeriod: false };
let cardId = '';

const emptyDeleted = () => ({ transactions: [], cards: [], bills: [], goals: [] });
const isWebServerOrigin = () =>
  location.protocol.startsWith('http') && location.hostname !== 'app.local' && !location.hostname.endsWith('.github.io');
const defaultServerUrl = () => window.DEFAULT_SERVER_URL || '';
const defaultSyncMode = () => (isWebServerOrigin() || window.DEFAULT_SERVER_URL ? 'server' : 'manual');
const localDb = createLocalStore();

let syncMeta = loadSyncMeta();
let pendingReviews = [];
let serverConfig = null;
let pluggyConfigured = false;
let syncStatus = 'idle';
let syncNotice = '';
let syncTimer = null;

function isDirectMode() { return syncMeta.mode === 'direct'; }
function isServerMode() { return syncMeta.mode === 'server'; }
function buildDirectPluggy() {
  const dp = syncMeta.directPluggy || {};
  return createPluggyClient({
    clientId: (dp.clientId || '').trim(),
    clientSecret: (dp.clientSecret || '').trim(),
    items: parsePluggyItems(dp.itemsText || ''),
  });
}

function currentTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(mode) {
  if (mode === 'light' || mode === 'dark') {
    document.documentElement.setAttribute('data-theme', mode);
    localStorage.setItem(THEME_KEY, mode);
  } else {
    document.documentElement.removeAttribute('data-theme');
    localStorage.removeItem(THEME_KEY);
  }
  const active = currentTheme();
  const btn = $('#themeBtn');
  if (btn) btn.innerHTML = active === 'dark' ? ICONS.sun : ICONS.moon;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', active === 'dark' ? '#0c1213' : '#f5f7f6');
}

function loadSyncMeta() {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      const mode = ['manual', 'direct', 'server'].includes(raw.mode)
        ? raw.mode
        : raw.serverUrl || isWebServerOrigin() || window.DEFAULT_SERVER_URL
        ? 'server'
        : 'manual';
      return {
        mode,
        userName: typeof raw.userName === 'string' ? raw.userName : '',
        serverUrl: typeof raw.serverUrl === 'string' ? raw.serverUrl : defaultServerUrl(),
        directPluggy: {
          clientId: raw.directPluggy?.clientId || '',
          clientSecret: raw.directPluggy?.clientSecret || '',
          itemsText: raw.directPluggy?.itemsText || '',
        },
        revision: Number(raw.revision || 0),
        dirty: Boolean(raw.dirty),
        deletedIds: { ...emptyDeleted(), ...(raw.deletedIds || {}) },
        lastSyncedAt: raw.lastSyncedAt || '',
      };
    }
  } catch { /* ignora meta corrompida */ }
  return {
    mode: defaultSyncMode(),
    userName: '',
    serverUrl: defaultServerUrl(),
    directPluggy: { clientId: '', clientSecret: '', itemsText: '' },
    revision: 0,
    dirty: false,
    deletedIds: emptyDeleted(),
    lastSyncedAt: '',
  };
}

function saveSyncMeta() {
  try { localStorage.setItem(SYNC_KEY, JSON.stringify(syncMeta)); } catch { /* sem espaço */ }
  updateSyncButton();
}

function apiBase() {
  return (syncMeta.serverUrl || '').replace(/\/+$/, '');
}

function updateSyncButton() {
  const btn = $('#syncBtn');
  if (!btn) return;
  btn.hidden = demo || syncMeta.mode === 'manual';
  btn.classList.remove('online', 'offline', 'dirty', 'busy');
  if (syncStatus === 'busy') btn.classList.add('busy');
  else if (isDirectMode()) btn.classList.add(buildDirectPluggy().isConfigured() ? 'online' : 'offline');
  else if (syncStatus === 'offline') btn.classList.add(syncMeta.dirty ? 'dirty' : 'offline');
  else if (syncMeta.dirty) btn.classList.add('dirty');
  else if (syncStatus === 'online') btn.classList.add('online');
  btn.title = syncStatus === 'busy'
    ? 'Sincronizando…'
    : isDirectMode()
    ? 'Sincronizar Open Finance direto no aparelho'
    : syncStatus === 'offline'
    ? (syncMeta.dirty ? 'Servidor offline · alterações salvas localmente' : 'Servidor offline')
    : 'Sincronizar com servidor e Open Finance';
}

function load() {
  const saved = localStorage.getItem(KEY);
  return saved ? c.readBackup(saved) : c.emptyState();
}

function save({ skipRemote = false } = {}) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    alert('Não consegui salvar. Verifique o espaço do aparelho.');
  }
  render();
  autoBackup();
  scheduleReminders();
  if (!skipRemote && !demo && isServerMode()) {
    syncMeta.dirty = true;
    saveSyncMeta();
    scheduleServerSync();
  }
}

function scheduleServerSync(delay = 500) {
  if (demo || !isServerMode()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncWithServer(); }, delay);
}

async function apiJson(path, options = {}) {
  const res = await fetch(`${apiBase()}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function adoptServerPayload(data) {
  if (data.state) {
    state = c.readBackup(JSON.stringify(data.state));
    localStorage.setItem(KEY, JSON.stringify(state));
  }
  if (typeof data.revision === 'number') syncMeta.revision = data.revision;
  if (Array.isArray(data.pendingReviews)) pendingReviews = data.pendingReviews;
  if (data.config) serverConfig = data.config;
  if (typeof data.pluggyConfigured === 'boolean') pluggyConfigured = data.pluggyConfigured;
  syncMeta.dirty = false;
  syncMeta.deletedIds = emptyDeleted();
  syncMeta.lastSyncedAt = new Date().toISOString();
  saveSyncMeta();
}

async function syncDirectPluggy({ syncFromDate = '', silent = false } = {}) {
  if (demo || syncStatus === 'busy') return false;
  const pluggy = buildDirectPluggy();
  serverConfig = localDb.getConfig();
  pendingReviews = localDb.getPendingReviews();
  pluggyConfigured = pluggy.isConfigured();
  if (!pluggyConfigured) {
    syncStatus = 'offline';
    updateSyncButton();
    if (!silent) {
      syncNotice = 'Preencha Client ID, Client Secret e os bancos em ⚙ para sincronizar direto no aparelho.';
      render();
    }
    return false;
  }
  syncStatus = 'busy';
  updateSyncButton();
  try {
    const res = await runPluggySync({ db: localDb, pluggy, overrideFromDate: syncFromDate });
    state = c.readBackup(JSON.stringify(res.state));
    pendingReviews = res.pendingReviews;
    serverConfig = res.config;
    syncMeta.lastSyncedAt = new Date().toISOString();
    saveSyncMeta();
    if (!silent) {
      const s = res.summary || {};
      syncNotice = `Open Finance (direto) sincronizado: ${s.imported || 0} importado(s), ${s.review || 0} para revisar, ${s.skipped || 0} já processado(s).`;
    }
    syncStatus = 'online';
    updateSyncButton();
    render();
    autoBackup();
    scheduleReminders();
    return true;
  } catch (err) {
    syncStatus = 'offline';
    updateSyncButton();
    if (!silent) {
      syncNotice = `Erro ao sincronizar com a Pluggy: ${err.message}`;
      render();
    }
    return false;
  }
}

async function syncWithServer({ triggerPluggy = false, syncFromDate = '' } = {}) {
  if (demo || syncStatus === 'busy' || syncMeta.mode === 'manual') return false;
  if (isDirectMode()) {
    if (triggerPluggy) return syncDirectPluggy({ syncFromDate, silent: false });
    serverConfig = localDb.getConfig();
    pendingReviews = localDb.getPendingReviews();
    pluggyConfigured = buildDirectPluggy().isConfigured();
    syncStatus = pluggyConfigured ? 'online' : 'offline';
    updateSyncButton();
    render();
    // Auto-sync diário (24h) ao abrir o app no modo direto sem servidor
    const lastMs = serverConfig.lastSyncAt ? Date.parse(serverConfig.lastSyncAt) : 0;
    if (pluggyConfigured && (!lastMs || Date.now() - lastMs > 23 * 60 * 60 * 1000)) {
      return syncDirectPluggy({ silent: true });
    }
    return true;
  }
  syncStatus = 'busy';
  updateSyncButton();
  try {
    const hasLocalData = state.transactions.length > 0 || state.cards.length > 0 || state.bills.length > 0 || state.initialBalance !== 0;
    if (syncMeta.dirty || (syncMeta.revision === 0 && hasLocalData)) {
      const merged = await apiJson('/api/sync/merge', {
        method: 'POST',
        body: JSON.stringify({
          state,
          baseRevision: syncMeta.revision,
          deletedIds: syncMeta.deletedIds,
        }),
      });
      adoptServerPayload(merged);
      if (merged.mergedDuplicates > 0) {
        syncNotice = `${merged.mergedDuplicates} lançamento(s) manual(is) feito(s) offline foram vinculados automaticamente ao banco sem duplicar.`;
      }
    }

    if (triggerPluggy) {
      const synced = await apiJson('/api/pluggy/sync', {
        method: 'POST',
        body: JSON.stringify(syncFromDate ? { syncFromDate } : {}),
      });
      adoptServerPayload(synced);
      const s = synced.summary || {};
      syncNotice = `Open Finance sincronizado: ${s.imported || 0} importado(s), ${s.review || 0} para revisar, ${s.skipped || 0} já processado(s).`;
    } else {
      const fresh = await apiJson('/api/state');
      adoptServerPayload(fresh);
    }

    syncStatus = 'online';
    updateSyncButton();
    render();
    autoBackup();
    scheduleReminders();
    return true;
  } catch (err) {
    syncStatus = 'offline';
    updateSyncButton();
    if (triggerPluggy) {
      syncNotice = `Não foi possível sincronizar agora: ${err.message}`;
      render();
    }
    return false;
  }
}

function scheduleReminders() {
  if (!demo) native?.setReminders(JSON.stringify(c.reminders(state)));
}

const native = window.Android;
const demo = Boolean(window.DEMO);
const dashed = (date) => c.formatDate(date).replaceAll('/', '-');
const backupName = () => `financas-${dashed(c.today())}.json`;

function autoBackup() {
  const json = JSON.stringify(state);
  if (!native || demo || json === JSON.stringify(c.emptyState())) return;
  if (!native.backup(backupName(), json)) alert('O backup automático falhou. Escolha a pasta de novo em ⚙.');
}

window.onFolderChosen = () => {
  dialog.close();
  render();
  autoBackup();
};

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const money = c.formatMoney;
const day = c.formatDate;
const monthName = (m) => new Date(`${m}-15T12:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
const shortMonthLabel = (m) => {
  const [y, mo] = m.split('-').map(Number);
  const name = new Date(y, mo - 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  return `${name} ${String(y).slice(2)}`;
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const centsToInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));

const bar = (value, max) => {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return `<div class="bar ${value > max ? 'over' : ''}"><i style="width:${pct}%"></i></div>`;
};
const section = (title, body, attrs = '') => `<section ${attrs}><h2>${title}</h2>${body}</section>`;
const colorOf = (card) => (/^#[0-9a-f]{6}$/i.test(card?.color) ? card.color : '');
const tint = (card) => (colorOf(card) ? `style="--card-color:${colorOf(card)}"` : '');
const dot = (card) => `<span class="dot" ${tint(card)}></span>`;
const nothing = (text) => `<p class="muted">${text}</p>`;
const button = (label, act, id = '', cls = 'btn ghost wide') =>
  `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id)}">${label}</button>`;

function friendlyDay(date) {
  const now = c.today();
  const yest = c.addDays(now, -1);
  const d = new Date(`${date}T12:00`);
  const short = d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
  if (date === now) return `Hoje, ${short}`;
  if (date === yest) return `Ontem, ${short}`;
  return `${short}${date > now ? ' · agendado' : ''}`;
}

function entryRow({ tx, cents, part, of }) {
  const card = tx.cardId && state.cards.find((x) => x.id === tx.cardId);
  const info = [day(tx.date), tx.category, of > 1 && `${part}/${of}`].filter(Boolean);
  const plus = tx.type !== 'expense';
  if (tx.type === 'refund') info.push('estorno');
  if (tx.note) info.push(tx.note);
  const icKind = tx.type === 'income' ? 'income' : tx.cardId ? 'card-ic' : '';
  return `<button type="button" class="row" data-act="editTx" data-id="${esc(tx.id)}">
    <span class="tx-ic ${icKind}">${catIcon(tx.category, tx.type)}</span>
    <div class="row-body"><div class="tx-title">${esc(tx.description || tx.category)}</div>
      <div class="tx-sub">${info.map(esc).join(' · ')}</div></div>
    <div class="value ${plus ? 'good' : 'out'}">${plus ? '+ ' : '− '}${money(Math.abs(cents))}</div></button>`;
}

function statementRow({ tx, kind, cents, before, after, cardId, month: invoiceOf }) {
  const card = state.cards.find((x) => x.id === (tx ? tx.cardId : cardId));
  const title = tx ? tx.description || tx.category : `Pagamento fatura ${card ? card.name : ''}`;
  const info = tx ? [tx.category] : [`fatura ${monthName(invoiceOf)}`];
  if (tx?.note) info.push(tx.note);
  if (kind === 'card') info.push(`crédito ${card?.name || ''}${tx.installments > 1 ? ` · ${tx.installments}x` : ''}`);
  if (kind === 'refund') info.push(`estorno ${card?.name || ''}`);
  const plus = kind === 'income' || kind === 'refund';
  const icCls = plus ? 'income' : kind === 'card' ? 'card-ic' : '';
  const attrs = tx ? `data-act="editTx" data-id="${esc(tx.id)}"` : 'data-act="goCards"';
  return `<button type="button" class="row" ${attrs}>
    <span class="tx-ic ${icCls}">${catIcon(tx?.category, kind)}</span>
    <div class="row-body"><div class="tx-title">${esc(title)}</div>
      <div class="tx-sub">${info.map(esc).join(' · ')}</div></div>
    <div class="value ${plus ? 'good' : 'out'}">${plus ? '+ ' : '− '}${money(cents)}</div></button>`;
}

const sum = (rows) => rows.reduce((total, r) => total + r.cents, 0);

function limitInfo(card) {
  const used = c.usedLimit(state, card);
  const pct = card.limit ? Math.floor((used / card.limit) * 100) : 0;
  const text = used > card.limit ? 'acima do limite' : used === card.limit ? 'limite esgotado' : pct >= 95 ? 'quase no limite' : pct >= 80 ? 'perto do limite' : '';
  return `<div class="limit" ${tint(card)}>
    <div class="cc-limit-row"><span>Usado ${money(used)} de ${money(card.limit)}</span><span>${pct}%</span></div>
    ${bar(used, card.limit)}
    ${text ? `<div class="muted" style="margin-top:4px"><span class="bad">${text}</span></div>` : ''}</div>`;
}

function dueAlerts() {
  const now = c.today();
  const soon = c.addDays(now, 2);
  const rows = c.openInvoices(state).filter((i) => i.due <= soon).map(
    ({ card, month: invMonth, due, open }) => `<div class="row">
      <span class="tx-ic card-ic">${ICONS.cards}</span>
      <div class="row-body"><div class="tx-title">${dot(card)} ${esc(card.name)}</div>
        <div class="tx-sub"><span class="bad">${due < now ? 'vencida' : 'vence'} ${day(due)}</span> · ${money(open)}</div></div>
      ${button('Pagar', 'payInvoice', c.invoiceKey(card.id, invMonth), 'btn')}</div>`,
  );
  return rows.length ? section('Faturas a pagar', rows.join('')) : '';
}

function billAlerts() {
  const rows = c.dueBills(state).map(({ bill, due, month: billMonth }) => `<div class="row">
    <span class="tx-ic">${catIcon(bill.category)}</span>
    <div class="row-body"><div class="tx-title">${esc(bill.name)}</div>
      <div class="tx-sub">${esc(billMethod(bill))} · ${day(due)} · ${money(bill.cents)}</div></div>
    ${button('Confirmar', 'payBill', `${bill.id}|${billMonth}`, 'btn')}</div>`);
  return rows.length ? section('Contas para confirmar', rows.join('')) : '';
}

function billMethod(bill) {
  if (bill.method === 'auto') return 'débito automático';
  if (bill.method !== 'card') return 'pagamento manual';
  return `no crédito ${state.cards.find((x) => x.id === bill.cardId)?.name || ''}`;
}

const categories = (s) => Object.entries(s.byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

function reviewAlerts() {
  if (!pendingReviews.length) return '';
  const items = pendingReviews.slice(0, 15).map((item) => {
    const tx = item.mappedTx;
    const plus = tx.type === 'income' || tx.type === 'refund';
    const card = tx.cardId && find('cards', tx.cardId);
    const candTx = item.candidateTxId && find('transactions', item.candidateTxId);
    const candBill = item.candidateBillId && find('bills', item.candidateBillId);
    let reasonText = 'Novo lançamento do banco';
    let btns = '';

    if (item.reason === 'possible_duplicate' && candTx) {
      reasonText = `Possível duplicata de "${candTx.description || candTx.category}" (${day(candTx.date)})`;
      btns = button('Mesma compra (vincular)', 'reviewLink', item.externalId, 'btn') +
        button('Importar separada', 'reviewImport', item.externalId, 'btn ghost') +
        button('Ignorar', 'reviewIgnore', item.externalId, 'btn ghost');
    } else if (item.reason === 'matches_bill' && candBill) {
      reasonText = `Combina com a conta fixa "${candBill.name}"`;
      btns = button(`Dar baixa em ${esc(candBill.name)}`, 'reviewBill', item.externalId, 'btn') +
        button('Importar avulsa', 'reviewImport', item.externalId, 'btn ghost') +
        button('Ignorar', 'reviewIgnore', item.externalId, 'btn ghost');
    } else if (item.reason === 'card_invoice_payment') {
      const invMonth = item.candidateInvoiceKey ? item.candidateInvoiceKey.split('|')[1] : '';
      reasonText = `Pagamento de fatura${invMonth ? ` (${monthName(invMonth)})` : ''}`;
      btns = button('Registrar pagamento', 'reviewInvoice', item.externalId, 'btn') +
        button('Ignorar', 'reviewIgnore', item.externalId, 'btn ghost');
    } else if (item.reason === 'internal_transfer_unmatched') {
      reasonText = 'Transferência entre contas próprias (sem par encontrado)';
      btns = button('Importar', 'reviewImport', item.externalId, 'btn') +
        button('Ignorar (interna)', 'reviewIgnore', item.externalId, 'btn ghost');
    } else {
      btns = button('Importar', 'reviewImport', item.externalId, 'btn') +
        button('Ignorar', 'reviewIgnore', item.externalId, 'btn ghost');
    }

    const meta = [day(tx.date), item.bankName, card ? `crédito ${card.name}` : 'conta', tx.category].filter(Boolean);
    return `<div class="review-item">
      <div class="review-head">
        <div><div class="tx-title">${esc(tx.description || tx.category)}</div>
          <div class="tx-sub">${meta.map(esc).join(' · ')}</div>
          <div class="tx-sub">${esc(reasonText)}</div></div>
        <div class="value ${plus ? 'good' : 'out'}">${plus ? '+ ' : '− '}${money(tx.cents)}</div>
      </div>
      <div class="review-actions">${btns}</div>
    </div>`;
  });
  const extra = pendingReviews.length > 15 ? nothing(`Mostrando 15 de ${pendingReviews.length} itens pendentes.`) : '';
  return section(`<span>Revisar do Open Finance</span><span class="pill-badge">${pendingReviews.length}</span>`, items.join('') + extra);
}

function syncBanner() {
  if (demo) return '';
  const parts = [];
  if (syncStatus === 'offline' && syncMeta.dirty) {
    parts.push('Servidor offline — seus lançamentos manuais estão salvos no aparelho e serão sincronizados sem duplicar quando o servidor voltar.');
  }
  if (syncNotice) parts.push(syncNotice);
  if (!parts.length) return '';
  return section('Sincronização', parts.map((p) => `<p class="sync-notice">${esc(p)}</p>`).join('') +
    (syncNotice ? button('Ok', 'dismissNotice', '', 'btn ghost') : ''));
}

function visualCardHtml(card, showEdit = true) {
  const limitText = card.limit ? money(card.limit) : 'Sem limite';
  const badge = card.pluggyAccountId ? 'Open Finance' : 'Manual';
  return `<div class="cc-visual" ${tint(card)}>
    <div class="cc-top">
      <div class="cc-brand">${esc(card.name)}</div>
      <div style="display:flex;align-items:center;gap:8px">
        ${ICONS.nfc}
        ${showEdit ? `<button type="button" class="cc-edit-ic" data-act="editCard" data-id="${esc(card.id)}" aria-label="Editar cartão">${ICONS.edit}</button>` : ''}
      </div>
    </div>
    <div class="cc-mid">
      ${ICONS.chip}
      <div class="cc-digits">•••• ••••</div>
    </div>
    <div class="cc-bot">
      <div><div class="cc-meta-label">Vencimento / Fecha</div><div class="cc-meta-val">Dia ${card.dueDay} · Fecha ${card.closingDay}</div></div>
      <div style="text-align:right"><div class="cc-meta-label">Limite · ${badge}</div><div class="cc-meta-val">${limitText}</div></div>
    </div>
  </div>`;
}

// ---------- Telas ----------

function renderStatementRows() {
  const period = filter.from || filter.to;
  const rows = c.statement(state).filter((r) =>
    period ? (!filter.from || r.date >= filter.from) && (!filter.to || r.date <= filter.to) : r.date.startsWith(month));
  const isIncome = (r) => r.kind === 'income' || r.kind === 'refund';
  const q = filter.q.trim().toLowerCase();

  const shown = rows.filter((r) => {
    if (filter.type === 'income' && !isIncome(r)) return false;
    if (filter.type === 'expense' && isIncome(r)) return false;
    if (filter.type === 'card' && r.kind !== 'card' && r.kind !== 'refund') return false;
    if (filter.type === 'account' && (r.kind === 'card' || r.kind === 'refund')) return false;
    if (q) {
      const card = state.cards.find((x) => x.id === (r.tx ? r.tx.cardId : r.cardId));
      const hay = [r.tx?.description, r.tx?.category, r.tx?.note, card?.name, r.kind === 'payment' ? 'pagamento fatura' : '']
        .filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const days = [...new Set(shown.map((r) => r.date))];
  const inSum = sum(shown.filter((r) => r.kind === 'income'));
  const outSum = sum(shown.filter((r) => r.kind === 'expense' || r.kind === 'payment'));
  const cardSum = sum(shown.filter((r) => r.kind === 'card'));

  const strip = `<div class="summary-strip">
    <div class="summary-mini"><div class="muted">Entrou</div><div class="val good">${money(inSum)}</div></div>
    <div class="summary-mini"><div class="muted">Saiu conta</div><div class="val out">${money(outSum)}</div></div>
    <div class="summary-mini"><div class="muted">No crédito</div><div class="val out">${money(cardSum)}</div></div>
  </div>`;

  const blocks = days.slice(0, filter.days).map((date) => {
    const closing = rows.find((r) => r.date === date).after;
    return `<div class="day-head"><span>${esc(friendlyDay(date))}</span><span>saldo ${money(closing)}</span></div>
      <section class="day-card">${shown.filter((r) => r.date === date).map(statementRow).join('')}</section>`;
  });
  const hidden = days.length - blocks.length;

  return strip +
    (blocks.join('') || section('Extrato', nothing('Nenhum lançamento encontrado para este filtro.'))) +
    (hidden > 0 ? button(`Mostrar mais (${hidden} ${hidden === 1 ? 'dia' : 'dias'})`, 'more', '', 'btn ghost wide') : '');
}

const screens = {
  home() {
    const s = c.summary(state, month);
    const balance = c.accountBalance(state);
    const cats = categories(s);
    const totalCats = cats.reduce((acc, [, v]) => acc + v, 0);
    const due = dueAlerts();
    const near = state.cards
      .filter((card) => card.limit && c.usedLimit(state, card) >= card.limit * 0.8)
      .map((card) => `<div class="row"><div class="row-body"><div class="tx-title">${dot(card)} ${esc(card.name)}</div>${limitInfo(card)}</div></div>`);
    const setup = demo
      ? section('Demonstração', nothing('Os dados desta versão são fictícios.') + button('Recomeçar a demonstração', 'resetDemo'))
      : native && !native.hasFolder()
      ? section('Backup automático', nothing('Escolha uma pasta do celular para guardar cópias dos seus dados.') + button('Escolher pasta', 'chooseFolder', '', 'btn wide'))
      : '';

    const heroBadge = syncMeta.mode === 'manual'
      ? '<span class="pill-badge muted-pill">Offline / Manual</span>'
      : isDirectMode()
      ? `<span class="pill-badge">${pluggyConfigured ? 'Open Finance direto' : 'Configurar Pluggy'}</span>`
      : syncStatus === 'online'
      ? '<span class="pill-badge">Open Finance ativo</span>'
      : syncStatus === 'offline'
      ? '<span class="pill-badge muted-pill">Modo offline</span>'
      : '';

    const hero = `<section class="hero-card">
      <div class="hero-label">Saldo em conta hoje</div>
      <div class="hero-row">
        <div class="big ${balance < 0 ? 'bad' : ''}">${money(balance)}</div>
        ${heroBadge}
      </div>
    </section>`;

    const kpis = `<div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Receitas</span><span class="kpi-ic good">${ICONS.trendUp}</span></div>
        <div class="kpi-val good">${money(s.income)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Despesas</span><span class="kpi-ic bad">${ICONS.trendDown}</span></div>
        <div class="kpi-val out">${money(s.expense)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Contas a pagar</span><span class="kpi-ic">${ICONS.calendar}</span></div>
        <div class="kpi-val ${s.pendingBills > 0 ? 'out' : ''}">${money(s.pendingBills)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Sobra prevista</span><span class="kpi-ic accent">${ICONS.wallet}</span></div>
        <div class="kpi-val ${s.forecast < 0 ? 'bad' : 'good'}">${money(s.forecast)}</div>
      </div>
    </div>`;

    const catBlock = section(
      `<span>Gastos por categoria</span><span class="h2-sub">${totalCats ? money(totalCats) : ''}</span>`,
      cats.length
        ? cats.map(([name, v]) => {
            const pct = totalCats ? Math.round((v / totalCats) * 100) : 0;
            return `<div class="cat-row">
              <div class="cat-head">
                <div class="cat-left">${esc(name)}</div>
                <div class="cat-right"><span>${money(v)}</span><span class="cat-pct">${pct}%</span></div>
              </div>
              ${bar(v, totalCats).replace(' over', '')}
            </div>`;
          }).join('')
        : nothing('Nenhum gasto neste mês. Toque no + abaixo para lançar.'),
    );

    return (
      setup +
      syncBanner() +
      reviewAlerts() +
      hero +
      kpis +
      due +
      billAlerts() +
      (near.length ? section('Atenção ao limite', near.join('')) : '') +
      catBlock +
      button('Relatório completo do mês', 'report', '', 'btn ghost wide')
    );
  },

  list() {
    const period = filter.from || filter.to;
    const chips = [
      ['all', 'Todos'],
      ['income', 'Entradas'],
      ['expense', 'Saídas'],
      ['card', 'Cartão'],
      ['account', 'Conta / Pix'],
    ]
      .map(([v, text]) => `<button type="button" class="chip ${filter.type === v ? 'active' : ''}" data-act="filterType" data-id="${v}">${text}</button>`)
      .join('');

    const periodToggle = `<button type="button" class="chip ${filter.showPeriod || period ? 'active' : ''}" data-act="togglePeriod">Período</button>`;

    const periodBox = filter.showPeriod || period
      ? `<section style="padding:12px 14px">
          <div class="period">
            ${dateField('De', 'from', filter.from, 'data-filter="from"')}
            ${dateField('Até', 'to', filter.to, 'data-filter="to"')}
          </div>
          ${period ? button('Voltar para o mês', 'clearPeriod') : ''}
        </section>`
      : '';

    return `
      <div class="search-box">
        ${ICONS.search}
        <input id="txSearch" type="search" value="${esc(filter.q)}" placeholder="Buscar transação, categoria ou cartão…" autocomplete="off">
      </div>
      <div class="chips">${chips}${periodToggle}</div>
      ${periodBox}
      <div id="listResults">${renderStatementRows()}</div>
    `;
  },

  cards() {
    const nextMonth = c.addMonths(month, 1);
    const blocks = state.cards.map((card) => {
      const inv = c.invoice(state, card, month);
      const nextInv = c.invoice(state, card, nextMonth);
      const used = c.usedLimit(state, card);
      const avail = card.limit ? Math.max(0, card.limit - used) : 0;
      const pct = card.limit ? Math.floor((used / card.limit) * 100) : 0;
      const statusPill = inv.total && !inv.open
        ? '<span class="pill-badge">Paga</span>'
        : inv.paid
        ? `<span class="pill-badge muted-pill">Falta ${money(inv.open)}</span>`
        : '';

      const recent = inv.entries.slice(0, 3);
      const recentHtml = recent.length
        ? `<div class="cc-recent">
            <div class="cc-recent-title">Últimas compras nesta fatura</div>
            ${recent.map(entryRow).join('')}
          </div>`
        : '';

      return `<div class="cc-wrap">
        ${visualCardHtml(card, true)}
        <div class="cc-body">
          <div class="cc-metrics">
            <div class="cc-metric-box">
              <div class="muted">Fatura atual</div>
              <div class="cc-metric-val ${inv.open ? 'out' : ''}">${money(inv.total)}</div>
              <div class="muted">Vence ${day(inv.due)} ${statusPill}</div>
            </div>
            <div class="cc-metric-box">
              <div class="muted">Limite disponível</div>
              <div class="cc-metric-val">${card.limit ? money(avail) : '—'}</div>
              <div class="muted">${card.limit ? `de ${money(card.limit)}` : 'Sem limite'}</div>
            </div>
          </div>
          ${card.limit ? `<div class="limit" ${tint(card)}>
            <div class="cc-limit-row"><span>Limite utilizado: ${money(used)}</span><span>${pct}%</span></div>
            ${bar(used, card.limit)}
          </div>` : ''}
          ${nextInv.total ? `<div class="cc-next">Próxima fatura (${shortMonthLabel(nextMonth)}): <b>${money(nextInv.total)}</b></div>` : ''}
          <div class="cc-actions">
            ${button(`Ver fatura (${inv.entries.length})`, 'openCard', card.id, 'btn ghost')}
            ${inv.open ? button('Pagar fatura', 'payInvoice', c.invoiceKey(card.id, month), 'btn') : button('Fatura paga', 'openCard', card.id, 'btn ghost')}
          </div>
          ${recentHtml}
        </div>
      </div>`;
    });

    return `
      <div class="section-bar">
        <span class="muted">${state.cards.length} ${state.cards.length === 1 ? 'cartão' : 'cartões'}</span>
        <button type="button" class="btn-pill" data-act="newCard">+ Novo cartão</button>
      </div>
      ${dueAlerts()}
      ${blocks.join('') || section('Cartões', nothing('Cadastre um cartão para controlar faturas, parcelas e limite.'))}
    `;
  },

  card() {
    const card = find('cards', cardId);
    if (!card) return screens.cards();
    const inv = c.invoice(state, card, month);
    const key = c.invoiceKey(card.id, month);
    const paid = c.payments(state, key).map((p) => `<div class="row">
      <span class="tx-ic income">${ICONS.cards}</span>
      <div class="row-body"><div class="tx-title">${day(p.date)}</div>
        <div class="tx-sub">${p.outside ? 'já estava paga' : 'saiu da conta'}</div></div>
      <div class="value good">${money(p.cents)}</div></div>`);

    return `
      <div class="cc-wrap">
        ${visualCardHtml(card, true)}
        <div class="cc-body">
          <div class="cc-metrics">
            <div class="cc-metric-box">
              <div class="muted">Fatura ${shortMonthLabel(month)}</div>
              <div class="cc-metric-val">${money(inv.total)}</div>
              <div class="muted">Vence ${day(inv.due)}</div>
            </div>
            <div class="cc-metric-box">
              <div class="muted">${inv.open ? 'Em aberto' : 'Status'}</div>
              <div class="cc-metric-val ${inv.open ? '' : 'good'}">${inv.open ? money(inv.open) : 'Paga'}</div>
              <div class="muted">${inv.paid ? `Pago ${money(inv.paid)}` : `Fecha dia ${card.closingDay}`}</div>
            </div>
          </div>
          ${card.limit ? limitInfo(card) : ''}
          ${inv.open ? button('Registrar pagamento', 'payInvoice', key, 'btn wide') : ''}
        </div>
      </div>
      ${paid.length ? section('Pagamentos', paid.join('') + button('Desfazer o último pagamento', 'unpayInvoice', key)) : ''}
      ${section(`<span>Lançamentos da fatura</span><span class="h2-sub">${inv.entries.length}</span>`, inv.entries.map(entryRow).join('') || nothing('Nenhum lançamento nesta fatura.'))}
      <button type="button" class="btn ghost wide" data-act="goCards" data-back>Voltar aos cartões</button>
    `;
  },

  bills() {
    const now = c.today();
    const list = c.billsForMonth(state, month);
    const totalPending = list.filter((x) => !x.paidTx).reduce((acc, x) => acc + x.bill.cents, 0);
    const rows = list.map(({ bill, due, paidTx }) => {
      const late = !paidTx && due < now;
      const pill = paidTx
        ? '<span class="pill-badge">Paga</span>'
        : late
        ? '<span class="pill-badge bad-pill">Atrasada</span>'
        : '<span class="pill-badge muted-pill">A pagar</span>';
      const how = paidTx && [paidTx.cardId ? `crédito ${find('cards', paidTx.cardId)?.name || ''}` : paidTx.how === 'auto' ? 'débito automático' : 'pela conta', paidTx.note].filter(Boolean).join(' · ');
      const action = paidTx
        ? button('Desfazer', 'unpayBill', bill.id, 'btn ghost')
        : button(bill.method === 'auto' || bill.method === 'card' ? 'Confirmar' : 'Pagar', 'payBill', `${bill.id}|${month}`, 'btn');
      return `<div class="row">
        <span class="tx-ic ${paidTx ? 'income' : ''}">${catIcon(bill.category)}</span>
        <div class="row-body" data-act="editBill" data-id="${esc(bill.id)}" role="button" tabindex="0">
          <div class="tx-title">${esc(bill.name)}</div>
          <div class="tx-sub">Vence ${day(due)} · <b>${money(paidTx ? paidTx.cents : bill.cents)}</b> · ${pill}</div>
          <div class="tx-sub">${esc(how || billMethod(bill))}</div>
        </div>
        ${action}
      </div>`;
    });
    return `
      <div class="section-bar">
        <span class="muted">A pagar no mês: <b>${money(totalPending)}</b></span>
        <button type="button" class="btn-pill" data-act="newBill">+ Nova conta</button>
      </div>
      ${section('Contas do mês', rows.join('') || nothing('Nenhuma conta cadastrada para este mês.'))}
    `;
  },

  report() {
    const s = c.summary(state, month);
    const entries = c.entriesForMonth(state, month);
    const total = categories(s).reduce((t, [, v]) => t + v, 0);
    const blocks = categories(s).map(([name, value]) =>
      section(
        `<span>${esc(name)} · ${Math.round((value / total) * 100)}%</span><span class="h2-sub">${money(value)}</span>`,
        entries.filter((e) => e.tx.type !== 'income' && e.tx.category === name).reverse().map(entryRow).join(''),
      ));
    return (
      section(
        'Relatório do mês',
        `<div class="row"><div class="row-body">Receitas</div><div class="value good">${money(s.income)}</div></div>
         <div class="row"><div class="row-body">Despesas</div><div class="value out">${money(s.expense)}</div></div>
         <div class="row"><div class="row-body"><b>Resultado</b></div><div class="value ${s.income < s.expense ? 'bad' : 'good'}"><b>${money(s.income - s.expense)}</b></div></div>
         ${nothing('Compras no crédito contam no mês em que a fatura vence.')}`,
      ) +
      (blocks.join('') || section('Categorias', nothing('Nenhum gasto neste mês.'))) +
      `<div class="no-print">${button('Salvar em PDF', 'pdf', '', 'btn wide')}${button('Exportar CSV (planilha)', 'csv')}<button type="button" class="btn ghost wide" data-act="home" data-back>Voltar</button></div>`
    );
  },

  goals() {
    const spent = c.summary(state, month).byCategory;
    const budgets = Object.entries(state.budgets).map(
      ([cat, limit]) => `<button type="button" class="row" data-act="editBudget" data-id="${esc(cat)}">
        <span class="tx-ic">${catIcon(cat)}</span>
        <div class="row-body">
          <div class="tx-title">${esc(cat)}</div>
          ${bar(spent[cat] || 0, limit)}
          <div class="tx-sub">${money(spent[cat] || 0)} de ${money(limit)}${spent[cat] > limit ? ' · <span class="bad">estourou</span>' : ''}</div>
        </div></button>`,
    );
    const goals = state.goals.map(
      (g) => {
        const pct = g.target ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 0;
        return `<div class="row">
          <span class="tx-ic income">${ICONS.goals}</span>
          <div class="row-body" data-act="editGoal" data-id="${esc(g.id)}" role="button" tabindex="0">
            <div class="tx-title">${esc(g.name)} <span class="muted">· ${pct}%</span></div>
            ${bar(g.saved, g.target).replace(' over', '')}
            <div class="tx-sub">${money(g.saved)} de ${money(g.target)}</div>
          </div>
          ${button('Guardar', 'saveGoal', g.id, 'btn')}
        </div>`;
      },
    );
    return (
      section('Orçamento do mês', (budgets.join('') || nothing('Defina um limite mensal por categoria.')) + button('Definir limite', 'newBudget')) +
      section('Metas de economia', (goals.join('') || nothing('Crie um objetivo para guardar dinheiro.')) + button('Nova meta', 'newGoal'))
    );
  },
};

function renderTopbar() {
  $('#month').textContent = shortMonthLabel(month);
  const left = $('#topbar-left');
  if (tab === 'home') {
    const greet = syncMeta.userName ? `Olá, ${esc(syncMeta.userName)}` : 'Minhas Finanças';
    left.innerHTML = `<div class="avatar"><img src="icon-192.png" alt="Finanças"></div>
      <div><div class="greeting-title">${greet}</div><div class="greeting-sub">Visão geral</div></div>`;
  } else {
    const titles = { list: 'Extrato', cards: 'Cartões', card: 'Fatura', bills: 'Contas', goals: 'Metas', report: 'Relatório' };
    left.innerHTML = `<h1 class="page-title">${titles[tab] || 'Finanças'}</h1>`;
  }
}

function render() {
  renderTopbar();
  view.innerHTML = screens[tab]();
  const activeTab = tab === 'card' ? 'cards' : tab === 'report' ? 'home' : tab;
  document.querySelectorAll('nav [data-tab]').forEach((b) => b.toggleAttribute('aria-current', b.dataset.tab === activeTab));
}

// ---------- Formulários ----------

const field = (label, name, value = '', attrs = '') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const moneyField = (label, name, cents) => field(label, name, centsToInput(cents), 'inputmode="decimal" required placeholder="0,00"');
const dayField = (label, name, value) => field(label, name, value ?? '', 'type="number" inputmode="numeric" min="1" max="31" required');
const select = (label, name, options, value) =>
  `<label>${label}<select name="${name}">${options
    .map(([v, text]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(text)}</option>`)
    .join('')}</select></label>`;
const pairs = (list) => list.map((x) => [x, x]);
const dateField = (label, name, iso, attrs = '') =>
  `<label>${label}<span class="date">
    <input name="${name}" value="${iso ? day(iso) : ''}" inputmode="numeric" maxlength="10" placeholder="dd/mm/aaaa" data-mask ${attrs}>
    <span class="cal">${ICONS.calendar}<input type="date" value="${iso}" aria-label="Abrir calendário"></span></span></label>`;

function openForm(title, body, onSave, onDelete) {
  form.innerHTML = `<h2>${title}</h2>${body}<p class="error" role="alert"></p>
    <div class="actions">${onDelete ? '<button type="button" class="btn danger" id="del">Excluir</button>' : ''}
    <button type="button" class="btn ghost" id="cancel">Cancelar</button><button class="btn">Salvar</button></div>`;
  form.onsubmit = (event) => {
    event.preventDefault();
    const error = onSave(Object.fromEntries(new FormData(form)));
    if (error) form.querySelector('.error').textContent = error;
    else { dialog.close(); save(); }
  };
  $('#cancel').onclick = () => dialog.close();
  if (onDelete) $('#del').onclick = () => {
    if (!confirm('Excluir? Não dá para desfazer.')) return;
    onDelete();
    dialog.close();
    save();
  };
  dialog.showModal();
}

function upsert(list, item) {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) list.push(item);
  else list[i] = item;
}
const remove = (key, id) => () => {
  state[key] = state[key].filter((x) => x.id !== id);
  if (key === 'transactions' && isDirectMode()) {
    localDb.markSeenByTxId(id, 'ignored');
  }
  if (syncMeta.deletedIds[key] && !syncMeta.deletedIds[key].includes(id)) {
    syncMeta.deletedIds[key].push(id);
  }
};
const BAD_VALUE = 'Digite um valor maior que zero, como 25,90.';
const BAD_DATE = 'Data inválida. Use dia/mês/ano, como 08/12/2026.';

function txForm(tx) {
  const old = tx || { type: 'expense', date: c.today(), category: 'Mercado', installments: 1 };
  openForm(
    tx ? 'Editar lançamento' : 'Novo lançamento',
    select('Tipo', 'type', [['expense', 'Despesa'], ['income', 'Receita'], ...(state.cards.length ? [['refund', 'Estorno no cartão']] : [])], old.type) +
      moneyField('Valor total', 'value', old.cents) +
      field('Descrição', 'description', old.description, 'maxlength="60" placeholder="Opcional"') +
      select('Categoria', 'category', pairs(old.type === 'income' ? INCOME : EXPENSE), old.category) +
      dateField('Data', 'date', old.date) +
      select('Forma de pagamento', 'cardId', [['', 'Dinheiro, débito ou Pix'], ...state.cards.map((x) => [x.id, `Crédito: ${x.name}`])], old.cardId || '') +
      field('Parcelas', 'installments', old.installments || 1, 'type="number" inputmode="numeric" min="1" max="48" required'),
    (data) => {
      const cents = c.parseMoney(data.value);
      if (!cents) return BAD_VALUE;
      const date = c.parseDate(data.date);
      if (!date) return BAD_DATE;
      const cid = data.type === 'income' ? '' : data.cardId;
      if (data.type === 'refund' && !cid) return 'Escolha o cartão que recebeu o estorno.';
      const item = { id: old.id || uid(), type: data.type, cents, description: data.description.trim(), category: data.category, date };
      if (old.note) item.note = old.note;
      if (old.how && !cid) item.how = old.how;
      if (old.externalId) item.externalId = old.externalId;
      if (old.source) item.source = old.source;
      if (old.bankName) item.bankName = old.bankName;
      if (old.invoiceMonth && cid === old.cardId) item.invoiceMonth = old.invoiceMonth;
      if (cid) Object.assign(item, { cardId: cid, installments: data.type === 'refund' ? 1 : Number(data.installments) });
      if (old.billId) Object.assign(item, { billId: old.billId, billMonth: old.billMonth });
      upsert(state.transactions, item);
      if (!tx && tab === 'list') {
        month = item.date.slice(0, 7);
        Object.assign(filter, { type: 'all', from: '', to: '', days: 10, q: '' });
      }
    },
    tx && remove('transactions', old.id),
  );

  const { type, category, cardId: cardEl, installments } = form.elements;
  const syncFields = () => {
    const refund = type.value === 'refund';
    cardEl.closest('label').hidden = type.value === 'income' || !state.cards.length;
    cardEl.options[0].disabled = refund;
    if (refund && !cardEl.value) cardEl.selectedIndex = 1;
    installments.closest('label').hidden = type.value !== 'expense' || !cardEl.value;
    if (installments.closest('label').hidden) installments.value = 1;
  };
  type.onchange = () => {
    category.innerHTML = (type.value === 'income' ? INCOME : EXPENSE).map((x) => `<option>${x}</option>`).join('');
    syncFields();
  };
  cardEl.onchange = syncFields;
  syncFields();
}

function cardForm(card) {
  const old = card || {};
  openForm(
    card ? 'Editar cartão' : 'Novo cartão',
    field('Nome', 'name', old.name, 'required maxlength="30"') +
      dayField('Dia em que a fatura fecha', 'closingDay', old.closingDay) +
      dayField('Dia do vencimento', 'dueDay', old.dueDay) +
      field('Limite do cartão', 'limit', centsToInput(old.limit), 'inputmode="decimal" placeholder="Opcional"') +
      `<fieldset class="colors"><legend>Cor do cartão</legend>${COLORS.map(([value, name]) =>
        `<label title="${name}"><input type="radio" name="color" value="${value}" aria-label="${name}" ${value === colorOf(old) ? 'checked' : ''}><span ${tint({ color: value })}></span></label>`).join('')}</fieldset>`,
    (d) => {
      const limit = d.limit.trim() ? c.parseMoney(d.limit) : 0;
      if (limit == null) return 'Limite inválido. Exemplo: 1500,00.';
      const item = { id: old.id || uid(), name: d.name.trim(), closingDay: Number(d.closingDay), dueDay: Number(d.dueDay) };
      if (limit) item.limit = limit;
      if (d.color) item.color = d.color;
      if (old.pluggyAccountId) item.pluggyAccountId = old.pluggyAccountId;
      upsert(state.cards, item);
    },
    card && (() => {
      state.transactions = state.transactions.filter((t) => t.cardId !== card.id);
      for (const b of state.bills) if (b.cardId === card.id) { b.method = 'manual'; delete b.cardId; }
      remove('cards', card.id)();
    }),
  );
  if (card) form.querySelector('h2').insertAdjacentHTML('afterend', nothing('Excluir o cartão apaga também as compras dele. Faturas já pagas continuam descontadas do saldo.'));
}

function payForm(key) {
  const [id, invoiceOf] = key.split('|');
  const card = find('cards', id);
  const inv = c.invoice(state, card, invoiceOf);
  openForm(
    `Fatura ${esc(card.name)}`,
    nothing(`Falta pagar ${money(inv.open)} · vencimento ${day(inv.due)}`) +
      moneyField('Valor pago (pode ser só uma parte)', 'value', inv.open) +
      select('Como foi paga', 'source', [['account', 'Com o saldo da conta'], ['outside', 'Já estava paga (não mexe no saldo)']], 'account') +
      dateField('Data do pagamento', 'date', c.today()),
    (d) => {
      const cents = c.parseMoney(d.value);
      const date = c.parseDate(d.date);
      if (!cents) return BAD_VALUE;
      if (cents > inv.open) return `O máximo é ${money(inv.open)}.`;
      if (!date) return BAD_DATE;
      const payment = { cents, date };
      if (d.source === 'outside') payment.outside = true;
      state.paidInvoices[key] = [...c.payments(state, key), payment];
    },
  );
}

const cardOptions = (prefix) => state.cards.map((x) => [`card:${x.id}`, `${prefix} ${x.name}`]);

function billPayForm(key) {
  const [id, billMonth] = key.split('|');
  const bill = find('bills', id);
  const due = c.dateInMonth(billMonth, bill.dueDay);
  const expected = bill.method === 'card' ? `card:${bill.cardId}` : bill.method === 'auto' ? 'auto' : 'account';
  const linked = expected !== 'account';
  openForm(
    esc(bill.name),
    select('Como foi pago', 'how', [['account', 'Pix, dinheiro ou débito'], ['auto', 'Débito automático'], ...cardOptions('No crédito:')], expected) +
      moneyField('Valor cobrado', 'value', bill.cents) +
      dateField('Data', 'date', linked && due <= c.today() ? due : c.today()) +
      field('Justificativa', 'note', '', `maxlength="80" placeholder="${linked ? 'Obrigatória se pagou de outro jeito' : 'Opcional'}"`),
    (d) => {
      const cents = c.parseMoney(d.value);
      const date = c.parseDate(d.date);
      const note = d.note.trim();
      if (!cents) return BAD_VALUE;
      if (!date) return BAD_DATE;
      if (linked && d.how !== expected && !note) return 'Diga por que foi pago de outro jeito.';
      const item = { id: uid(), type: 'expense', cents, description: bill.name, category: bill.category, date, billId: id, billMonth };
      if (d.how.startsWith('card:')) Object.assign(item, { cardId: d.how.slice(5), installments: 1 });
      else if (d.how === 'auto') item.how = 'auto';
      if (note) item.note = note;
      state.transactions.push(item);
    },
  );
}

function billForm(bill) {
  const old = bill || { recurring: true, start: month, category: 'Casa' };
  const method = old.method === 'card' ? `card:${old.cardId}` : old.method || 'manual';
  const now = c.today().slice(0, 7);
  const months = [...new Set([old.start, ...Array.from({ length: 37 }, (_, i) => c.addMonths(now, i - 24))])].sort();
  openForm(
    bill ? 'Editar conta' : 'Nova conta',
    field('Nome', 'name', old.name, 'required maxlength="40" placeholder="Internet, aluguel…"') +
      moneyField('Valor', 'value', old.cents) +
      dayField('Dia do vencimento', 'dueDay', old.dueDay) +
      select('Categoria', 'category', pairs(EXPENSE), old.category) +
      select('Como é cobrada', 'method', [['manual', 'Eu pago (Pix, boleto, dinheiro)'], ['auto', 'Débito automático na conta'], ...cardOptions('No crédito:')], method) +
      select('A partir de', 'start', months.map((m) => [m, monthName(m)]), old.start) +
      `<label><input type="checkbox" name="recurring" ${old.recurring ? 'checked' : ''}>Repete todo mês</label>` +
      `<label><input type="checkbox" name="notify" ${old.notify === false ? '' : 'checked'}>Avisar no dia para confirmar</label>`,
    (d) => {
      const cents = c.parseMoney(d.value);
      if (!cents) return BAD_VALUE;
      const item = { id: old.id || uid(), name: d.name.trim(), cents, dueDay: Number(d.dueDay), category: d.category, start: d.start, recurring: !!d.recurring, notify: !!d.notify };
      if (old.pluggyOverdraftAccountId) item.pluggyOverdraftAccountId = old.pluggyOverdraftAccountId;
      if (d.method.startsWith('card:')) Object.assign(item, { method: 'card', cardId: d.method.slice(5) });
      else item.method = d.method;
      upsert(state.bills, item);
    },
    bill && remove('bills', old.id),
  );
}

function budgetForm(category) {
  openForm(
    'Limite mensal',
    select('Categoria', 'category', pairs(EXPENSE), category || 'Mercado') + moneyField('Limite', 'value', state.budgets[category]),
    (d) => {
      const cents = c.parseMoney(d.value);
      if (!cents) return BAD_VALUE;
      if (category) delete state.budgets[category];
      state.budgets[d.category] = cents;
    },
    category && (() => delete state.budgets[category]),
  );
}

function goalForm(goal) {
  const old = goal || { saved: 0 };
  openForm(
    goal ? 'Editar meta' : 'Nova meta',
    field('Nome', 'name', old.name, 'required maxlength="40"') +
      moneyField('Quanto quer juntar', 'target', old.target) +
      moneyField('Quanto já tem guardado', 'saved', old.saved),
    (d) => {
      const target = c.parseMoney(d.target);
      const saved = c.parseMoney(d.saved);
      if (!target || saved == null) return BAD_VALUE;
      upsert(state.goals, { id: old.id || uid(), name: d.name.trim(), target, saved });
    },
    goal && remove('goals', old.id),
  );
}

function settingsForm() {
  const sign = state.initialBalance < 0 ? '-' : '';
  const cfg = (isDirectMode() ? localDb.getConfig() : serverConfig) || { autoImport: true, importFutureInstallments: true, ignoreInternalTransfers: true, syncFromDate: '' };
  const dp = syncMeta.directPluggy || {};
  const banksHtml = Object.values(cfg.bankMeta || {})
    .map((b) => {
      const bankAccs = (b.accounts || []).filter((a) => a.type === 'BANK' && typeof a.balance === 'number');
      const balSum = bankAccs.reduce((acc, a) => acc + Math.round(a.balance * 100), 0);
      const balText = bankAccs.length ? ` · conta ${money(balSum)}` : '';
      return `<div class="muted">${esc(b.name)}: ${b.status === 'UPDATED' ? 'conectado' : esc(b.status || 'aguardando')}${balText}</div>`;
    })
    .join('');

  const modeStatus = isDirectMode()
    ? (cfg.lastSyncAt ? `Modo direto (sem servidor) · última sync ${new Date(cfg.lastSyncAt).toLocaleString('pt-BR')}` : 'Modo direto no aparelho (Pluggy Passport, somente leitura).')
    : isServerMode()
    ? (syncStatus === 'online' ? `Servidor online${cfg.lastSyncAt ? ` · última sync ${new Date(cfg.lastSyncAt).toLocaleString('pt-BR')}` : ''}` : 'Servidor offline (funcionando localmente).')
    : 'Funcionando 100% offline e manual neste aparelho.';

  const syncBlock = demo
    ? ''
    : `<div class="settings-group">
        <h3>Open Finance & Sincronização</h3>
        ${select('Modo de uso', 'syncMode', [
          ['manual', 'Somente manual (100% offline)'],
          ['direct', 'Open Finance direto no aparelho (sem servidor)'],
          ['server', 'Servidor próprio (Docker / Homelab)'],
        ], syncMeta.mode)}
        ${nothing(modeStatus)}
        ${banksHtml}
        <div id="serverFields">
          ${field('URL do servidor (vazio = mesmo endereço)', 'serverUrl', syncMeta.serverUrl, 'placeholder="http://seu-servidor:3003"')}
        </div>
        <div id="directFields">
          ${nothing('Suas chaves do Pluggy Passport ficam salvas apenas neste aparelho (acesso somente leitura).')}
          ${field('Pluggy Client ID', 'pluggyClientId', dp.clientId || '', 'placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" autocomplete="off"')}
          ${field('Pluggy Client Secret', 'pluggyClientSecret', dp.clientSecret || '', 'type="password" placeholder="Seu clientSecret" autocomplete="off"')}
          <label>Bancos conectados (Nome:itemId, um por linha)<textarea name="pluggyItems" placeholder="Nubank:uuid-do-item&#10;Itau:uuid-do-item">${esc(dp.itemsText || '')}</textarea></label>
        </div>
        <div id="openFinanceOpts">
          ${dateField('Sincronizar bancos a partir de', 'syncFromDate', cfg.syncFromDate || '')}
          <label><input type="checkbox" name="autoImport" ${cfg.autoImport !== false ? 'checked' : ''}>Importar automaticamente (só duplicatas pedem confirmação)</label>
          <label><input type="checkbox" name="importFutureInstallments" ${cfg.importFutureInstallments !== false ? 'checked' : ''}>Importar parcelas futuras do cartão</label>
          <label><input type="checkbox" name="ignoreInternalTransfers" ${cfg.ignoreInternalTransfers !== false ? 'checked' : ''}>Ignorar transferências entre seus próprios bancos</label>
          ${button('Sincronizar bancos agora (Open Finance)', 'pluggySync', '', 'btn wide')}
          ${button('Calibrar saldo com os bancos', 'calibrateBalance', '', 'btn ghost wide')}
          ${button('Recomeçar limpo do Open Finance', 'cleanResync', '', 'btn ghost wide')}
        </div>
      </div>`;

  openForm(
    'Ajustes',
    field('Seu nome (saudação na tela inicial)', 'userName', syncMeta.userName || '', 'maxlength="24" placeholder="Opcional"') +
      field('Saldo inicial (quanto você tinha ao começar)', 'balance', sign + centsToInput(Math.abs(state.initialBalance)), 'inputmode="text" required') +
      syncBlock +
      '<div class="settings-group"><h3>Backup</h3>' +
      (native && !demo
        ? nothing(native.hasFolder() ? `Backup automático ligado. Último: ${esc(native.lastBackup() || 'ainda nenhum')}` : 'Backup automático desligado.') +
          button('Escolher pasta do backup automático', 'chooseFolder') +
          button('Testar aviso', 'testReminder')
        : '') +
      button(native ? 'Salvar uma cópia em…' : 'Baixar backup', 'export') +
      '<label>Restaurar backup<input type="file" id="file" accept="application/json,.json"></label></div>',
    (d) => {
      const negative = d.balance.trim().startsWith('-');
      const cents = c.parseMoney(d.balance.trim().replace(/^-/, ''));
      if (cents == null) return 'Saldo inválido.';
      let parsedFrom = '';
      if (d.syncFromDate && d.syncFromDate.trim()) {
        parsedFrom = c.parseDate(d.syncFromDate);
        if (!parsedFrom) return BAD_DATE;
      }
      state.initialBalance = negative ? -cents : cents;
      if (!demo) {
        syncMeta.userName = (d.userName || '').trim();
        syncMeta.mode = d.syncMode || syncMeta.mode;
        syncMeta.serverUrl = (d.serverUrl || '').trim();
        syncMeta.directPluggy = {
          clientId: (d.pluggyClientId || '').trim(),
          clientSecret: (d.pluggyClientSecret || '').trim(),
          itemsText: (d.pluggyItems || '').trim(),
        };
        saveSyncMeta();
        const cfgPayload = {
          syncFromDate: parsedFrom,
          autoImport: Boolean(d.autoImport),
          importFutureInstallments: Boolean(d.importFutureInstallments),
          ignoreInternalTransfers: Boolean(d.ignoreInternalTransfers),
        };
        if (isDirectMode()) {
          serverConfig = localDb.setConfig(cfgPayload);
          pluggyConfigured = buildDirectPluggy().isConfigured();
        } else if (isServerMode()) {
          apiJson('/api/config', { method: 'PUT', body: JSON.stringify(cfgPayload) })
            .then((r) => { serverConfig = r.config; })
            .catch(() => {});
        }
      }
    },
  );

  const modeEl = form.elements.syncMode;
  if (modeEl) {
    const toggleModeFields = () => {
      const m = modeEl.value;
      $('#serverFields').hidden = m !== 'server';
      $('#directFields').hidden = m !== 'direct';
      $('#openFinanceOpts').hidden = m === 'manual';
    };
    modeEl.onchange = toggleModeFields;
    toggleModeFields();
  }

  $('#file').onchange = async (event) => {
    try {
      const data = c.readBackup(await event.target.files[0].text());
      if (!confirm('Substituir todos os dados atuais pelo backup?')) return;
      state = data;
      dialog.close();
      save({ skipRemote: true });
      if (!demo && isDirectMode()) {
        localDb.clearAllPendingReviews();
        pendingReviews = [];
        syncNotice = 'Backup restaurado localmente. Toque em sincronizar para atualizar o Open Finance.';
        render();
      } else if (!demo && isServerMode()) {
        try {
          const restored = await apiJson('/api/state/restore', {
            method: 'POST',
            body: JSON.stringify({ state, resetSyncFromDate: true }),
          });
          adoptServerPayload(restored);
          syncNotice = 'Backup restaurado no servidor. Toque em sincronizar para puxar o Open Finance.';
          render();
        } catch {
          syncMeta.dirty = true;
          saveSyncMeta();
        }
      }
    } catch {
      form.querySelector('.error').textContent = 'Esse arquivo não é um backup válido.';
    }
  };
}

function saveFile(name, mime, text) {
  if (native) return native.saveFile(name, mime, text);
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- Ações ----------

const find = (key, id) => state[key].find((x) => x.id === id);

const actions = {
  month: (_, el) => {
    month = c.addMonths(month, Number(el.dataset.n));
    Object.assign(filter, { from: '', to: '', days: 10 });
    render();
  },
  toggleTheme: () => applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'),
  filterType: (type) => { Object.assign(filter, { type, days: 10 }); render(); },
  togglePeriod: () => { filter.showPeriod = !filter.showPeriod; render(); },
  clearPeriod: () => { Object.assign(filter, { from: '', to: '', days: 10, showPeriod: false }); render(); },
  more: () => { filter.days += 10; render(); },
  resetDemo: () => {
    localStorage.removeItem(KEY);
    location.reload();
  },
  testReminder: () => {
    native.testReminder();
    alert('O aviso de teste chega em cerca de 1 minuto. Pode fechar o app.');
  },
  goCards: () => goTo('cards'),
  openCard: (id) => { cardId = id; goTo('card'); },
  report: () => goTo('report'),
  home: () => goTo('home'),
  csv: () => saveFile(`relatorio-${month.split('-').reverse().join('-')}.csv`, 'text/csv', c.monthCsv(state, month)),
  pdf: () => {
    const name = `relatorio-${month.split('-').reverse().join('-')}`;
    if (native) native.print(name);
    else window.print();
  },
  settings: settingsForm,
  syncNow: () => syncWithServer({ triggerPluggy: isDirectMode() || pluggyConfigured }),
  pluggySync: () => {
    const rawFrom = form.elements?.syncFromDate?.value?.trim() || '';
    const isoFrom = rawFrom ? c.parseDate(rawFrom) || '' : '';
    if (form.elements?.syncMode) {
      syncMeta.mode = form.elements.syncMode.value;
      syncMeta.serverUrl = (form.elements.serverUrl?.value || '').trim();
      syncMeta.directPluggy = {
        clientId: (form.elements.pluggyClientId?.value || '').trim(),
        clientSecret: (form.elements.pluggyClientSecret?.value || '').trim(),
        itemsText: (form.elements.pluggyItems?.value || '').trim(),
      };
      saveSyncMeta();
    }
    dialog.close();
    syncWithServer({ triggerPluggy: true, syncFromDate: isoFrom });
  },
  calibrateBalance: async () => {
    dialog.close();
    try {
      if (isDirectMode()) {
        const res = calibrateBalanceFromPluggy({ db: localDb });
        state = c.readBackup(JSON.stringify(res.state));
        syncNotice = `Saldo calibrado com os bancos: ${money(res.targetBalanceCents)}.`;
        render();
        return;
      }
      const res = await apiJson('/api/pluggy/calibrate-balance', { method: 'POST', body: '{}' });
      adoptServerPayload(res);
      syncNotice = `Saldo calibrado com os bancos: ${money(res.targetBalanceCents)}.`;
      render();
    } catch (err) {
      alert(`Não consegui calibrar: ${err.message}`);
    }
  },
  cleanResync: async () => {
    const rawFrom = form.elements?.syncFromDate?.value?.trim() || '';
    const isoFrom = (rawFrom ? c.parseDate(rawFrom) : '') || serverConfig?.syncFromDate || '2026-12-01';
    if (!confirm(`Limpar lançamentos e faturas pagas anteriores e reimportar tudo limpo do Open Finance a partir de ${day(isoFrom)}? (Seus cartões, contas fixas, orçamentos e metas serão mantidos.)`)) return;
    dialog.close();
    syncStatus = 'busy';
    updateSyncButton();
    try {
      let res;
      if (isDirectMode()) {
        const pluggy = buildDirectPluggy();
        if (!pluggy.isConfigured()) throw new Error('Configure Client ID, Client Secret e bancos primeiro.');
        res = await cleanResyncFromPluggy({ db: localDb, pluggy, syncFromDate: isoFrom, preserveUnlinkedCards: true, calibrateBalance: true });
        state = c.readBackup(JSON.stringify(res.state));
        pendingReviews = res.pendingReviews;
        serverConfig = res.config;
      } else {
        res = await apiJson('/api/pluggy/clean-resync', {
          method: 'POST',
          body: JSON.stringify({ syncFromDate: isoFrom, preserveUnlinkedCards: true, calibrateBalance: true }),
        });
        adoptServerPayload(res);
      }
      const s = res.summary || {};
      const bal = res.calibrated ? ` · saldo calibrado em ${money(res.calibrated.targetBalanceCents)}` : '';
      syncNotice = `Recomeço limpo concluído (${day(isoFrom)}): ${s.imported || 0} importado(s), ${s.review || 0} para revisar${bal}.`;
      syncStatus = 'online';
      updateSyncButton();
      render();
    } catch (err) {
      syncStatus = 'offline';
      updateSyncButton();
      alert(`Erro ao recomeçar limpo: ${err.message}`);
    }
  },
  dismissNotice: () => { syncNotice = ''; render(); },
  reviewImport: (id) => resolveReview(id, 'import'),
  reviewLink: (id) => resolveReview(id, 'link'),
  reviewBill: (id) => resolveReview(id, 'pay_bill'),
  reviewInvoice: (id) => resolveReview(id, 'pay_invoice'),
  reviewIgnore: (id) => resolveReview(id, 'ignore'),
  export: () => saveFile(backupName(), 'application/json', JSON.stringify(state)),
  chooseFolder: () => native.chooseFolder(),
  newTx: () => txForm(),
  editTx: (id) => txForm(find('transactions', id)),
  newCard: () => cardForm(),
  editCard: (id) => cardForm(find('cards', id)),
  payInvoice: (key) => payForm(key),
  unpayInvoice: (key) => {
    const rest = c.payments(state, key).slice(0, -1);
    if (rest.length) state.paidInvoices[key] = rest;
    else delete state.paidInvoices[key];
    save();
  },
  newBill: () => billForm(),
  editBill: (id) => billForm(find('bills', id)),
  payBill: (key) => billPayForm(key),
  unpayBill: (id) => {
    state.transactions = state.transactions.filter((t) => !(t.billId === id && t.billMonth === month));
    save();
  },
  newBudget: () => budgetForm(),
  editBudget: (cat) => budgetForm(cat),
  newGoal: () => goalForm(),
  editGoal: (id) => goalForm(find('goals', id)),
  saveGoal: (id) => {
    const goal = find('goals', id);
    openForm(`Guardar em ${esc(goal.name)}`, moneyField('Quanto', 'value'), (d) => {
      const cents = c.parseMoney(d.value);
      if (!cents) return BAD_VALUE;
      goal.saved += cents;
    });
  },
};

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-act], [data-tab]');
  if (!el) return;
  if (el.dataset.tab) goTo(el.dataset.tab);
  else actions[el.dataset.act]?.(el.dataset.id, el);
});

function goTo(name) {
  tab = name;
  render();
  window.scrollTo(0, 0);
}

view.addEventListener('change', (event) => {
  const key = event.target.dataset.filter;
  if (!key) return;
  const date = event.target.value ? c.parseDate(event.target.value) : '';
  if (date === null) return;
  filter[key] = date;
  filter.days = 10;
  render();
});

view.addEventListener('input', (event) => {
  if (event.target.id !== 'txSearch') return;
  filter.q = event.target.value;
  filter.days = 10;
  const box = $('#listResults');
  if (box) box.innerHTML = renderStatementRows();
});

document.addEventListener('input', (event) => {
  const el = event.target;
  if (!el.hasAttribute('data-mask') || event.inputType?.startsWith('delete')) return;
  const digits = el.value.replace(/\D/g, '').slice(0, 8);
  el.value = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
});

document.addEventListener('change', (event) => {
  const picker = event.target;
  if (picker.type !== 'date' || !picker.value) return;
  const text = picker.closest('.date').querySelector('[data-mask]');
  text.value = day(picker.value);
  text.dispatchEvent(new Event('change', { bubbles: true }));
});

document.addEventListener('click', (event) => {
  if (event.target.type !== 'date') return;
  try { event.target.showPicker(); } catch { /* o próprio toque já abre o calendário */ }
});

async function resolveReview(externalId, action) {
  try {
    if (isDirectMode()) {
      const res = resolvePendingReviewItem({ db: localDb, externalId, action });
      state = c.readBackup(JSON.stringify(res.state));
      pendingReviews = res.pendingReviews;
      render();
      autoBackup();
      scheduleReminders();
      return;
    }
    const res = await apiJson(`/api/pluggy/review/${encodeURIComponent(externalId)}`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    adoptServerPayload(res);
    render();
    autoBackup();
    scheduleReminders();
  } catch (err) {
    alert(`Erro ao processar revisão: ${err.message}`);
  }
}

// Monta ícones estáticos da barra superior e inferior
function mountShellIcons() {
  $('#syncBtn').innerHTML = ICONS.sync;
  $('#gearBtn').innerHTML = ICONS.gear;
  document.querySelectorAll('[data-ic]').forEach((el) => {
    const name = el.dataset.ic;
    if (ICONS[name]) el.innerHTML = ICONS[name];
  });
}

mountShellIcons();
applyTheme(localStorage.getItem(THEME_KEY));
render();
updateSyncButton();
scheduleReminders();
if (!demo) {
  syncWithServer();
  window.addEventListener('online', () => syncWithServer());
}
if (!native) navigator.serviceWorker?.register('sw.js');
navigator.storage?.persist?.();
