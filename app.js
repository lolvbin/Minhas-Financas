import * as c from './core.js';

const KEY = 'financas';
const SYNC_KEY = 'financas_sync';
const EXPENSE = ['Mercado', 'Alimentação', 'Transporte', 'Casa', 'Saúde', 'Lazer', 'Estudos', 'Compras', 'Assinaturas', 'Outros'];
const INCOME = ['Salário', 'Extra', 'Presente', 'Outros'];
// Cores dos cartões; a primeira é a padrão do app.
const COLORS = [['', 'Padrão'], ['#8a2be2', 'Roxo'], ['#ec7000', 'Laranja'], ['#009ee3', 'Azul'], ['#1e5bc6', 'Azul escuro'],
  ['#16a34a', 'Verde'], ['#d92d20', 'Vermelho'], ['#db2777', 'Rosa'], ['#c99700', 'Dourado'], ['#6b7280', 'Cinza']];

const $ = (sel) => document.querySelector(sel);
const view = $('#view');
const dialog = $('#dialog');
const form = $('#form');

let state = load();
let month = c.today().slice(0, 7);
let tab = 'home';
const filter = { type: 'all', from: '', to: '', days: 5 };
let cardId = ''; // cartão aberto na tela de lançamentos

const emptyDeleted = () => ({ transactions: [], cards: [], bills: [], goals: [] });
const defaultServerUrl = () =>
  window.Android || location.hostname === 'app.local' || !location.protocol.startsWith('http')
    ? 'http://100.96.172.97:3003'
    : '';
let syncMeta = loadSyncMeta();
let pendingReviews = [];
let serverConfig = null;
let pluggyConfigured = false;
let syncStatus = 'idle'; // idle | online | offline | busy
let syncNotice = '';
let syncTimer = null;

function loadSyncMeta() {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        serverUrl: typeof raw.serverUrl === 'string' ? raw.serverUrl : defaultServerUrl(),
        revision: Number(raw.revision || 0),
        dirty: Boolean(raw.dirty),
        deletedIds: { ...emptyDeleted(), ...(raw.deletedIds || {}) },
        lastSyncedAt: raw.lastSyncedAt || '',
      };
    }
  } catch { /* ignora meta corrompida */ }
  return { serverUrl: defaultServerUrl(), revision: 0, dirty: false, deletedIds: emptyDeleted(), lastSyncedAt: '' };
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
  btn.hidden = demo;
  btn.classList.remove('online', 'offline', 'dirty', 'busy');
  if (syncStatus === 'busy') btn.classList.add('busy');
  else if (syncStatus === 'offline') btn.classList.add(syncMeta.dirty ? 'dirty' : 'offline');
  else if (syncMeta.dirty) btn.classList.add('dirty');
  else if (syncStatus === 'online') btn.classList.add('online');
  btn.title = syncStatus === 'busy'
    ? 'Sincronizando…'
    : syncStatus === 'offline'
    ? (syncMeta.dirty ? 'Servidor offline · alterações salvas localmente' : 'Servidor offline')
    : 'Sincronizar com servidor e Open Finance';
}

function load() {
  const saved = localStorage.getItem(KEY);
  // Se o que está salvo estiver corrompido, o erro aparece e nada é sobrescrito.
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
  if (!skipRemote && !demo) {
    syncMeta.dirty = true;
    saveSyncMeta();
    scheduleServerSync();
  }
}

function scheduleServerSync(delay = 500) {
  if (demo) return;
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

async function syncWithServer({ triggerPluggy = false, syncFromDate = '' } = {}) {
  if (demo || syncStatus === 'busy') return false;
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

// window.Android só existe dentro do APK.
const native = window.Android;
// A demonstração não faz backup nem agenda avisos.
const demo = Boolean(window.DEMO);
const dashed = (date) => c.formatDate(date).replaceAll('/', '-');
const backupName = () => `financas-${dashed(c.today())}.json`;

function autoBackup() {
  const json = JSON.stringify(state);
  // Um app recém-instalado não pode sobrescrever um backup com dados vazios.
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
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const centsToInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));

const bar = (value, max) => {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return `<div class="bar ${value > max ? 'over' : ''}"><i style="width:${pct}%"></i></div>`;
};
const section = (title, body, attrs = '') => `<section ${attrs}><h2>${title}</h2>${body}</section>`;
// Só aceita cor no formato #rrggbb: o valor pode vir de um backup.
const colorOf = (card) => (/^#[0-9a-f]{6}$/i.test(card?.color) ? card.color : '');
const tint = (card) => (colorOf(card) ? `style="--card-color:${colorOf(card)}"` : '');
const dot = (card) => `<span class="dot" ${tint(card)}></span>`;
const cardSection = (card, title, body) => section(`<span>${dot(card)}${title}</span>`, body, `class="tinted" ${tint(card)}`);
const nothing = (text) => `<p class="muted">${text}</p>`;
const button = (label, act, id = '', cls = 'btn ghost wide') =>
  `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id)}">${label}</button>`;

function entryRow({ tx, cents, part, of }) {
  const card = tx.cardId && state.cards.find((x) => x.id === tx.cardId);
  const info = [day(tx.date), tx.category, card && card.name, of > 1 && `${part}/${of}`].filter(Boolean);
  const plus = tx.type !== 'expense';
  if (tx.type === 'refund') info.push('estorno');
  if (tx.note) info.push(tx.note);
  return `<button type="button" class="row" data-act="editTx" data-id="${esc(tx.id)}">
    <div>${esc(tx.description || tx.category)}<div class="muted">${info.map(esc).join(' · ')}</div></div>
    <div class="value ${plus ? 'good' : 'out'}">${plus ? '+' : '−'} ${money(Math.abs(cents))}</div></button>`;
}

// Linha do extrato: o que mexe na conta mostra o saldo de antes e de depois.
function statementRow({ tx, kind, cents, before, after, cardId, month: invoiceOf }) {
  const card = state.cards.find((x) => x.id === (tx ? tx.cardId : cardId));
  const title = tx ? tx.description || tx.category : `Pagamento de fatura${card ? ` ${card.name}` : ''}`;
  const info = tx ? [tx.category] : [`fatura de ${monthName(invoiceOf)}`];
  if (tx?.note) info.push(tx.note);
  if (kind === 'card') info.push(`crédito ${card?.name || ''}${tx.installments > 1 ? ` em ${tx.installments}x` : ''}`);
  if (kind === 'refund') info.push(`estorno ${card?.name || ''}`);
  const plus = kind === 'income' || kind === 'refund';
  const moves = before !== after;
  const attrs = tx ? `data-act="editTx" data-id="${esc(tx.id)}"` : 'data-act="goCards"';
  return `<button type="button" class="row" ${attrs}>
    <div>${esc(title)}<div class="muted">${info.map(esc).join(' · ')}</div>
      ${moves ? `<div class="muted">saldo ${money(before)} → ${money(after)}</div>` : ''}</div>
    <div class="value ${plus ? 'good' : 'out'}">${plus ? '+' : '−'} ${money(cents)}</div></button>`;
}

const longDay = (date) =>
  new Date(`${date}T12:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const sum = (rows) => rows.reduce((total, r) => total + r.cents, 0);

function limitInfo(card) {
  const used = c.usedLimit(state, card);
  // Arredonda para baixo: 100% só quando o limite acabou de fato.
  const pct = Math.floor((used / card.limit) * 100);
  const text = used > card.limit ? 'acima do limite' : used === card.limit ? 'limite esgotado' : pct >= 95 ? 'quase no limite' : pct >= 80 ? 'perto do limite' : '';
  return `<div class="limit" ${tint(card)}>${bar(used, card.limit)}
    <div class="muted">Usado ${money(used)} de ${money(card.limit)} (${pct}%)</div>
    <div class="muted">Disponível ${money(Math.max(0, card.limit - used))}</div>
    ${text && `<div class="muted"><span class="bad">${text}</span></div>`}</div>`;
}

// Faturas vencidas ou que vencem em até 2 dias.
function dueAlerts() {
  const now = c.today();
  const soon = c.addDays(now, 2);
  const rows = c.openInvoices(state).filter((i) => i.due <= soon).map(
    ({ card, month, due, open }) => `<div class="row"><div>${dot(card)}${esc(card.name)}
      <div class="muted"><span class="bad">${due < now ? 'vencida' : 'vence'} ${day(due)}</span> · ${money(open)}</div></div>
      ${button('Pagar', 'payInvoice', c.invoiceKey(card.id, month), 'btn')}</div>`,
  );
  return rows.length ? section('Faturas a pagar', rows.join('')) : '';
}

// Contas que já deveriam ter sido cobradas e ainda não foram confirmadas.
function billAlerts() {
  const rows = c.dueBills(state).map(({ bill, due, month }) => `<div class="row"><div>${esc(bill.name)}
    <div class="muted">${esc(billMethod(bill))} · ${day(due)} · ${money(bill.cents)}</div></div>
    ${button('Confirmar', 'payBill', `${bill.id}|${month}`, 'btn')}</div>`);
  return rows.length ? section('Contas para confirmar', rows.join('')) : '';
}

function billMethod(bill) {
  if (bill.method === 'auto') return 'débito automático';
  if (bill.method !== 'card') return 'pagamento manual';
  return `no crédito ${state.cards.find((x) => x.id === bill.cardId)?.name || ''}`;
}

// Categorias com gasto no mês, da maior para a menor.
const categories = (s) => Object.entries(s.byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

function invoiceHeader(card, inv) {
  const status = inv.total && !inv.open ? '<div class="muted"><span class="good">paga</span></div>'
    : inv.paid ? `<div class="muted">Pago ${money(inv.paid)}, falta ${money(inv.open)}</div>` : '';
  return `<div class="big">${money(inv.total)}</div>
    <div class="muted">Vence ${day(inv.due)} · Fecha dia ${card.closingDay}</div>${status}
    ${card.limit ? limitInfo(card) : nothing('Sem limite informado: toque em Editar cartão.')}`;
}

const payButton = (card, inv) =>
  inv.open ? button('Registrar pagamento', 'payInvoice', c.invoiceKey(card.id, month), 'btn wide') : '';

// Itens do Open Finance que pedem confirmação (suspeita de duplicata, conta fixa ou fatura).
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
        <div><div>${esc(tx.description || tx.category)}</div>
          <div class="muted">${meta.map(esc).join(' · ')}</div>
          <div class="muted">${esc(reasonText)}</div></div>
        <div class="value ${plus ? 'good' : 'out'}">${plus ? '+' : '−'} ${money(tx.cents)}</div>
      </div>
      <div class="review-actions">${btns}</div>
    </div>`;
  });
  const extra = pendingReviews.length > 15 ? nothing(`Mostrando 15 de ${pendingReviews.length} itens pendentes.`) : '';
  return section(`Revisar do Open Finance (${pendingReviews.length})`, items.join('') + extra);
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

const screens = {
  home() {
    const s = c.summary(state, month);
    const balance = c.accountBalance(state);
    const cats = categories(s);
    const due = dueAlerts();
    const near = state.cards
      .filter((card) => card.limit && c.usedLimit(state, card) >= card.limit * 0.8)
      .map((card) => `<div class="row"><div>${dot(card)}${esc(card.name)}${limitInfo(card)}</div></div>`);
    const setup = demo
      ? section('Demonstração', nothing('Os dados desta versão são fictícios.') + button('Recomeçar a demonstração', 'resetDemo'))
      : native && !native.hasFolder()
      ? section('Backup automático', nothing('Escolha uma pasta do celular para guardar cópias dos seus dados.') + button('Escolher pasta', 'chooseFolder', '', 'btn wide'))
      : '';
    return (
      setup +
      syncBanner() +
      reviewAlerts() +
      due +
      billAlerts() +
      (near.length ? section('Atenção ao limite', near.join('')) : '') +
      section('Saldo em conta hoje', `<div class="big ${balance < 0 ? 'bad' : ''}">${money(balance)}</div>`) +
      section(
        'Neste mês',
        `<div class="row"><div>Receitas</div><div class="value good">${money(s.income)}</div></div>
         <div class="row"><div>Despesas<div class="muted">inclui a fatura que vence no mês</div></div><div class="value out">${money(s.expense)}</div></div>
         <div class="row"><div>Contas ainda a pagar</div><div class="value out">${money(s.pendingBills)}</div></div>
         <div class="row"><div><b>Sobra prevista</b></div><div class="value ${s.forecast < 0 ? 'bad' : 'good'}"><b>${money(s.forecast)}</b></div></div>`,
      ) +
      section(
        'Gastos por categoria',
        cats.length
          ? cats.map(([name, v]) => `<div class="row"><div>${esc(name)}${bar(v, cats[0][1]).replace(' over', '')}</div><div class="value">${money(v)}</div></div>`).join('')
          : nothing('Nenhum gasto neste mês. Toque no + para lançar.'),
      ) +
      button('Relatório do mês', 'report', '', 'btn wide')
    );
  },

  list() {
    const period = filter.from || filter.to;
    const rows = c.statement(state).filter((r) =>
      period ? (!filter.from || r.date >= filter.from) && (!filter.to || r.date <= filter.to) : r.date.startsWith(month));
    const isIncome = (r) => r.kind === 'income' || r.kind === 'refund';
    const shown = rows.filter((r) => filter.type === 'all' || (filter.type === 'income') === isIncome(r));
    const days = [...new Set(shown.map((r) => r.date))];

    const chips = [['all', 'Tudo'], ['income', 'Receitas'], ['expense', 'Despesas']]
      .map(([v, text]) => button(text, 'filterType', v, filter.type === v ? 'btn' : 'btn ghost'))
      .join('');
    const filters = `<section><div class="chips">${chips}</div>
      <div class="period">
        ${dateField('De', 'from', filter.from, 'data-filter="from"')}
        ${dateField('Até', 'to', filter.to, 'data-filter="to"')}
      </div>
      ${period ? button('Voltar para o mês', 'clearPeriod') : ''}
      <div class="row"><div>Entrou na conta</div><div class="value good">${money(sum(shown.filter((r) => r.kind === 'income')))}</div></div>
      <div class="row"><div>Saiu da conta</div><div class="value out">${money(sum(shown.filter((r) => r.kind === 'expense' || r.kind === 'payment')))}</div></div>
      <div class="row"><div>Compras no crédito</div><div class="value out">${money(sum(shown.filter((r) => r.kind === 'card')))}</div></div>
    </section>`;

    const blocks = days.slice(0, filter.days).map((date) => {
      // O saldo do dia considera tudo o que aconteceu nele, mesmo o que o filtro esconde.
      const closing = rows.find((r) => r.date === date).after;
      return section(
        `<span>${longDay(date)}${date > c.today() ? ' · agendado' : ''}</span><span>saldo ${money(closing)}</span>`,
        shown.filter((r) => r.date === date).map(statementRow).join(''),
      );
    });
    const hidden = days.length - blocks.length;
    return filters + (blocks.join('') || section('Extrato', nothing('Nada para mostrar neste período.'))) +
      (hidden ? button(`Mostrar mais (${hidden} ${hidden === 1 ? 'dia' : 'dias'})`, 'more', '', 'btn ghost wide') : '');
  },

  cards() {
    const blocks = state.cards.map((card) => {
      const inv = c.invoice(state, card, month);
      const count = inv.entries.length;
      return cardSection(
        card,
        esc(card.name),
        `${invoiceHeader(card, inv)}
         ${button(`Ver lançamentos (${count})`, 'openCard', card.id)}
         ${payButton(card, inv)}${button('Editar cartão', 'editCard', card.id)}`,
      );
    });
    return dueAlerts() + (blocks.join('') || section('Cartões', nothing('Cadastre um cartão para controlar faturas e parcelas.'))) +
      button('Adicionar cartão', 'newCard', '', 'btn wide');
  },

  card() {
    const card = find('cards', cardId);
    if (!card) return screens.cards();
    const inv = c.invoice(state, card, month);
    const key = c.invoiceKey(card.id, month);
    const paid = c.payments(state, key).map((p) => `<div class="row"><div>${day(p.date)}
      <div class="muted">${p.outside ? 'já estava paga' : 'saiu da conta'}</div></div><div class="value good">${money(p.cents)}</div></div>`);
    return (
      cardSection(card, `Fatura ${esc(card.name)}`, invoiceHeader(card, inv) + payButton(card, inv)) +
      (paid.length ? section('Pagamentos', paid.join('') + button('Desfazer o último pagamento', 'unpayInvoice', key)) : '') +
      section('Lançamentos da fatura', inv.entries.map(entryRow).join('') || nothing('Nenhum lançamento nesta fatura.')) +
      button('Editar cartão', 'editCard', card.id) +
      '<button type="button" class="btn ghost wide" data-act="goCards" data-back>Voltar</button>'
    );
  },

  bills() {
    const now = c.today();
    const rows = c.billsForMonth(state, month).map(({ bill, due, paidTx }) => {
      const late = !paidTx && due < now;
      const status = paidTx ? '<span class="good">paga</span>' : late ? '<span class="bad">atrasada</span>' : 'a pagar';
      const how = paidTx && [paidTx.cardId ? `no crédito ${find('cards', paidTx.cardId)?.name || ''}` : paidTx.how === 'auto' ? 'débito automático' : 'pela conta', paidTx.note].filter(Boolean).join(' · ');
      const action = paidTx
        ? button('Desfazer', 'unpayBill', bill.id, 'btn ghost')
        : button(bill.method === 'auto' || bill.method === 'card' ? 'Confirmar' : 'Pagar', 'payBill', `${bill.id}|${month}`, 'btn');
      return `<div class="row"><div data-act="editBill" data-id="${esc(bill.id)}" role="button" tabindex="0">${esc(bill.name)}
        <div class="muted">vence ${day(due)} · ${money(paidTx ? paidTx.cents : bill.cents)} · ${status}</div>
        <div class="muted">${esc(how || billMethod(bill))}</div></div>${action}</div>`;
    });
    return section('Contas do mês', rows.join('') || nothing('Nenhuma conta neste mês.')) +
      button('Adicionar conta', 'newBill', '', 'btn wide');
  },

  report() {
    const s = c.summary(state, month);
    const entries = c.entriesForMonth(state, month);
    const total = categories(s).reduce((t, [, v]) => t + v, 0);
    const blocks = categories(s).map(([name, value]) =>
      section(
        `<span>${esc(name)} · ${Math.round((value / total) * 100)}%</span><span>${money(value)}</span>`,
        entries.filter((e) => e.tx.type !== 'income' && e.tx.category === name).reverse().map(entryRow).join(''),
      ));
    return (
      section(
        'Relatório do mês',
        `<div class="row"><div>Receitas</div><div class="value good">${money(s.income)}</div></div>
         <div class="row"><div>Despesas</div><div class="value out">${money(s.expense)}</div></div>
         <div class="row"><div><b>Resultado</b></div><div class="value ${s.income < s.expense ? 'bad' : 'good'}"><b>${money(s.income - s.expense)}</b></div></div>
         ${nothing('Compras no crédito contam no mês em que a fatura vence.')}`,
      ) +
      (blocks.join('') || section('Categorias', nothing('Nenhum gasto neste mês.'))) +
      `<div class="no-print">${button('Salvar em PDF', 'pdf', '', 'btn wide')}${button('Exportar CSV (planilha)', 'csv')}<button type="button" class="btn ghost wide" data-act="home" data-back>Voltar</button></div>`
    );
  },

  goals() {
    const spent = c.summary(state, month).byCategory;
    const budgets = Object.entries(state.budgets).map(
      ([cat, limit]) => `<button type="button" class="row" data-act="editBudget" data-id="${esc(cat)}"><div>${esc(cat)}${bar(spent[cat] || 0, limit)}
        <div class="muted">${money(spent[cat] || 0)} de ${money(limit)}${spent[cat] > limit ? ' · <span class="bad">estourou</span>' : ''}</div></div></button>`,
    );
    const goals = state.goals.map(
      (g) => `<div class="row"><div data-act="editGoal" data-id="${esc(g.id)}" role="button" tabindex="0">${esc(g.name)}${bar(g.saved, g.target).replace(' over', '')}
        <div class="muted">${money(g.saved)} de ${money(g.target)}</div></div>${button('Guardar', 'saveGoal', g.id, 'btn')}</div>`,
    );
    return (
      section('Orçamento do mês', (budgets.join('') || nothing('Defina um limite por categoria.')) + button('Definir limite', 'newBudget')) +
      section('Metas', (goals.join('') || nothing('Crie um objetivo para guardar dinheiro.')) + button('Nova meta', 'newGoal'))
    );
  },
};

function render() {
  const [y, m] = month.split('-').map(Number);
  $('#month').textContent = new Date(y, m - 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  view.innerHTML = screens[tab]();
  document.querySelectorAll('nav button').forEach((b) => b.toggleAttribute('aria-current', b.dataset.tab === tab));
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
// Campo de data em dia/mês/ano, com um botão que abre o calendário do aparelho.
const dateField = (label, name, iso, attrs = '') =>
  `<label>${label}<span class="date">
    <input name="${name}" value="${iso ? day(iso) : ''}" inputmode="numeric" maxlength="10" placeholder="dd/mm/aaaa" data-mask ${attrs}>
    <span class="cal">📅<input type="date" value="${iso}" aria-label="Abrir calendário"></span></span></label>`;

// onSave devolve um texto de erro, ou nada se deu certo.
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
      const cardId = data.type === 'income' ? '' : data.cardId;
      if (data.type === 'refund' && !cardId) return 'Escolha o cartão que recebeu o estorno.';
      const item = { id: old.id || uid(), type: data.type, cents, description: data.description.trim(), category: data.category, date };
      if (old.note) item.note = old.note;
      if (old.how && !cardId) item.how = old.how;
      if (old.externalId) item.externalId = old.externalId;
      if (old.source) item.source = old.source;
      if (old.bankName) item.bankName = old.bankName;
      if (old.invoiceMonth && cardId === old.cardId) item.invoiceMonth = old.invoiceMonth;
      if (cardId) Object.assign(item, { cardId, installments: data.type === 'refund' ? 1 : Number(data.installments) });
      if (old.billId) Object.assign(item, { billId: old.billId, billMonth: old.billMonth });
      upsert(state.transactions, item);
      // No extrato, vai para o mês da data, para o lançamento não sumir da vista.
      if (!tx && tab === 'list') {
        month = item.date.slice(0, 7);
        Object.assign(filter, { type: 'all', from: '', to: '', days: 5 });
      }
    },
    tx && remove('transactions', old.id),
  );

  const { type, category, cardId, installments } = form.elements;
  const sync = () => {
    const refund = type.value === 'refund';
    cardId.closest('label').hidden = type.value === 'income' || !state.cards.length;
    cardId.options[0].disabled = refund;
    if (refund && !cardId.value) cardId.selectedIndex = 1;
    installments.closest('label').hidden = type.value !== 'expense' || !cardId.value;
    if (installments.closest('label').hidden) installments.value = 1;
  };
  type.onchange = () => {
    category.innerHTML = (type.value === 'income' ? INCOME : EXPENSE).map((x) => `<option>${x}</option>`).join('');
    sync();
  };
  cardId.onchange = sync;
  sync();
}

function cardForm(card) {
  const old = card || {};
  openForm(
    card ? 'Editar cartão' : 'Novo cartão',
    field('Nome', 'name', old.name, 'required maxlength="30"') +
      dayField('Dia em que a fatura fecha', 'closingDay', old.closingDay) +
      dayField('Dia do vencimento', 'dueDay', old.dueDay) +
      field('Limite do cartão', 'limit', centsToInput(old.limit), 'inputmode="decimal" placeholder="Opcional"') +
      `<fieldset class="colors"><legend>Cor</legend>${COLORS.map(([value, name]) =>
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
      // As faturas já pagas ficam: esse dinheiro saiu mesmo da conta.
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

// Confirma uma cobrança, do jeito previsto ou por outra via.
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
  const cfg = serverConfig || { autoImport: true, importFutureInstallments: true, ignoreInternalTransfers: true, syncFromDate: '' };
  const banksHtml = Object.values(cfg.bankMeta || {})
    .map((b) => {
      const bankAccs = (b.accounts || []).filter((a) => a.type === 'BANK' && typeof a.balance === 'number');
      const balSum = bankAccs.reduce((acc, a) => acc + Math.round(a.balance * 100), 0);
      const balText = bankAccs.length ? ` · conta ${money(balSum)}` : '';
      return `<div class="muted">${esc(b.name)}: ${b.status === 'UPDATED' ? 'conectado' : esc(b.status || 'aguardando')}${balText}</div>`;
    })
    .join('');
  const syncBlock = demo
    ? ''
    : `<div class="settings-group">
        <h3>Servidor & Open Finance</h3>
        ${nothing(syncStatus === 'online' ? `Servidor online${cfg.lastSyncAt ? ` · última sync ${new Date(cfg.lastSyncAt).toLocaleString('pt-BR')}` : ''}` : 'Servidor offline (funcionando localmente).')}
        ${banksHtml}
        ${field('URL do servidor (vazio = mesmo endereço)', 'serverUrl', syncMeta.serverUrl, 'placeholder="http://100.96.172.97:3003"')}
        ${dateField('Sincronizar bancos a partir de', 'syncFromDate', cfg.syncFromDate || '')}
        <label><input type="checkbox" name="autoImport" ${cfg.autoImport !== false ? 'checked' : ''}>Importar automaticamente (só duplicatas pedem confirmação)</label>
        <label><input type="checkbox" name="importFutureInstallments" ${cfg.importFutureInstallments !== false ? 'checked' : ''}>Importar parcelas futuras do cartão</label>
        <label><input type="checkbox" name="ignoreInternalTransfers" ${cfg.ignoreInternalTransfers !== false ? 'checked' : ''}>Ignorar transferências entre seus próprios bancos</label>
        ${button('Sincronizar bancos agora (Open Finance)', 'pluggySync', '', 'btn wide')}
        ${button('Calibrar saldo com os bancos', 'calibrateBalance', '', 'btn ghost wide')}
        ${button('Recomeçar limpo do Open Finance', 'cleanResync', '', 'btn ghost wide')}
      </div>`;

  openForm(
    'Ajustes',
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
        syncMeta.serverUrl = (d.serverUrl || '').trim();
        saveSyncMeta();
        apiJson('/api/config', {
          method: 'PUT',
          body: JSON.stringify({
            syncFromDate: parsedFrom,
            autoImport: Boolean(d.autoImport),
            importFutureInstallments: Boolean(d.importFutureInstallments),
            ignoreInternalTransfers: Boolean(d.ignoreInternalTransfers),
          }),
        }).then((r) => { serverConfig = r.config; }).catch(() => {});
      }
    },
  );
  $('#file').onchange = async (event) => {
    try {
      const data = c.readBackup(await event.target.files[0].text());
      if (!confirm('Substituir todos os dados atuais pelo backup?')) return;
      state = data;
      dialog.close();
      save({ skipRemote: true });
      if (!demo) {
        try {
          const restored = await apiJson('/api/state/restore', {
            method: 'POST',
            body: JSON.stringify({ state, resetSyncFromDate: true }),
          });
          adoptServerPayload(restored);
          syncNotice = 'Backup restaurado no servidor. Toque em ↻ para sincronizar o Open Finance a partir do último lançamento.';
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
    Object.assign(filter, { from: '', to: '', days: 5 });
    render();
  },
  filterType: (type) => { Object.assign(filter, { type, days: 5 }); render(); },
  clearPeriod: () => { Object.assign(filter, { from: '', to: '', days: 5 }); render(); },
  more: () => { filter.days += 5; render(); },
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
  syncNow: () => syncWithServer({ triggerPluggy: pluggyConfigured }),
  pluggySync: () => {
    const rawFrom = form.elements?.syncFromDate?.value?.trim() || '';
    const isoFrom = rawFrom ? c.parseDate(rawFrom) || '' : '';
    dialog.close();
    syncWithServer({ triggerPluggy: true, syncFromDate: isoFrom });
  },
  calibrateBalance: async () => {
    dialog.close();
    try {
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
      const res = await apiJson('/api/pluggy/clean-resync', {
        method: 'POST',
        body: JSON.stringify({ syncFromDate: isoFrom, calibrateBalance: true }),
      });
      adoptServerPayload(res);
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
  else actions[el.dataset.act](el.dataset.id, el);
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
  filter.days = 5;
  render();
});

// Coloca as barras enquanto a data é digitada.
document.addEventListener('input', (event) => {
  const el = event.target;
  if (!el.hasAttribute('data-mask') || event.inputType?.startsWith('delete')) return;
  const digits = el.value.replace(/\D/g, '').slice(0, 8);
  el.value = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
});

// Data escolhida no calendário vai para o campo de texto.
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

render();
updateSyncButton();
scheduleReminders();
if (!demo) {
  syncWithServer();
  window.addEventListener('online', () => syncWithServer());
}
if (!native) navigator.serviceWorker?.register('sw.js');
// Pede ao navegador para não apagar os dados quando faltar espaço.
navigator.storage?.persist?.();
