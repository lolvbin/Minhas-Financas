import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.js';
import {
  runPluggySync,
  mergeOfflineClientState,
  resolvePendingReviewItem,
  mapCategory,
  calibrateBalanceFromPluggy,
  cleanResyncFromPluggy,
} from './sync.js';
import * as core from '../core.js';
import { createLocalStore } from '../local-store.js';

function makeMockPluggy({ items, accountsByItemId, txsByAccountId }) {
  return {
    isConfigured: () => true,
    getConfiguredItems: () => items,
    async getItem(id) {
      return { id, status: 'UPDATED', lastUpdatedAt: '2026-12-29T17:00:00Z' };
    },
    async getAccounts(id) {
      return accountsByItemId[id] || [];
    },
    async getTransactions(accountId) {
      return txsByAccountId[accountId] || [];
    },
  };
}

test('mapCategory maps Pluggy categories and Portuguese keywords', () => {
  assert.equal(mapCategory('Groceries', 'Supermercado', false), 'Mercado');
  assert.equal(mapCategory('Eating out', 'Padaria', false), 'Alimentação');
  assert.equal(mapCategory('Taxi and ride-hailing', 'Uber', false), 'Transporte');
  assert.equal(mapCategory('Digital services', 'Netflix', false), 'Assinaturas');
  assert.equal(mapCategory('Other', 'PIX RECEBIDO SALARIO', true), 'Salário');
  assert.equal(mapCategory('Cashback', 'Cashback Nubank', true), 'Extra');
});

test('auto-imports checking and credit card transactions, updates card limits, and never duplicates on re-sync', async () => {
  const db = openDb(':memory:');
  db.setConfig({ syncFromDate: '2026-12-01', autoImport: true });

  const pluggy = makeMockPluggy({
    items: [
      { name: 'Itaú', id: 'item-itau' },
      { name: 'Nubank', id: 'item-nu' },
    ],
    accountsByItemId: {
      'item-itau': [{ id: 'acc-itau-chk', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'itau', balance: 1500 }],
      'item-nu': [
        { id: 'acc-nu-chk', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'Nubank', balance: 500 },
        {
          id: 'acc-nu-card',
          type: 'CREDIT',
          subtype: 'CREDIT_CARD',
          name: 'gold',
          creditData: { creditLimit: 1700, balanceDueDate: '2026-12-14' },
        },
      ],
    },
    txsByAccountId: {
      'acc-itau-chk': [
        { id: 'tx-1', date: '2026-12-26T00:00:00Z', type: 'DEBIT', amount: -34.5, status: 'POSTED', category: 'Groceries', description: 'MERCADO CENTRAL' },
        { id: 'tx-2', date: '2026-12-27T00:00:00Z', type: 'CREDIT', amount: 2500, status: 'POSTED', category: 'Salary', description: 'SALARIO EMPRESA' },
      ],
      'acc-nu-chk': [],
      'acc-nu-card': [
        {
          id: 'tx-card-1',
          date: '2026-12-28T00:00:00Z',
          type: 'DEBIT',
          amount: 120.45,
          status: 'POSTED',
          category: 'Food delivery',
          description: 'IFOOD',
          creditCardMetadata: { installmentNumber: 2, totalInstallments: 4 },
        },
        {
          id: 'tx-card-refund',
          date: '2026-12-28T00:00:00Z',
          type: 'CREDIT',
          amount: -20.0,
          status: 'POSTED',
          category: 'Cashback',
          description: 'ESTORNO IFOOD',
        },
      ],
    },
  });

  const first = await runPluggySync({ db, pluggy });
  assert.equal(first.summary.imported, 4);
  assert.equal(first.summary.review, 0);
  assert.equal(first.state.cards.length, 1);
  assert.equal(first.state.cards[0].limit, 170000);

  const cardPurchase = first.state.transactions.find((t) => t.externalId === 'tx-card-1');
  assert.equal(cardPurchase.type, 'expense');
  assert.equal(cardPurchase.cents, 12045);
  assert.equal(cardPurchase.installments, 1);
  assert.match(cardPurchase.description, /\(2\/4\)/);

  const cardRefund = first.state.transactions.find((t) => t.externalId === 'tx-card-refund');
  assert.equal(cardRefund.type, 'refund');
  assert.equal(cardRefund.cents, 2000);

  // Second sync must import 0 duplicates!
  const second = await runPluggySync({ db, pluggy });
  assert.equal(second.summary.imported, 0);
  assert.equal(second.summary.skipped, 4);
  assert.equal(second.state.transactions.length, 4);

  db.close();
});

test('skips paired internal transfers between own banks and detects credit card invoice payment', async () => {
  const db = openDb(':memory:');
  db.setConfig({ syncFromDate: '2026-12-01', autoImport: true, ignoreInternalTransfers: true });

  const pluggy = makeMockPluggy({
    items: [
      { name: 'Itaú', id: 'item-itau' },
      { name: 'Nubank', id: 'item-nu' },
    ],
    accountsByItemId: {
      'item-itau': [{ id: 'acc-itau', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'itau' }],
      'item-nu': [
        { id: 'acc-nu', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'Nubank' },
        { id: 'acc-nu-card', type: 'CREDIT', subtype: 'CREDIT_CARD', name: 'gold', creditData: { creditLimit: 1700, balanceDueDate: '2026-12-14' } },
      ],
    },
    txsByAccountId: {
      'acc-itau': [
        { id: 'int-out', date: '2026-12-18', type: 'DEBIT', amount: -1000, status: 'POSTED', category: 'Same person transfer', operationType: 'PIX', description: 'PIX ENVIADO' },
      ],
      'acc-nu': [
        { id: 'int-in', date: '2026-12-18', type: 'CREDIT', amount: 1000, status: 'POSTED', category: 'Same person transfer', operationType: 'PIX', description: 'PIX RECEBIDO' },
        { id: 'bill-pay-deb', date: '2026-12-18', type: 'DEBIT', amount: -960.45, status: 'POSTED', category: 'Transfers', operationType: 'OUTROS', description: 'Pagamento fatura' },
      ],
      'acc-nu-card': [
        { id: 'bill-pay-crd', date: '2026-12-18', type: 'CREDIT', amount: -960.45, status: 'POSTED', category: 'Credit card payment', operationType: 'PAGAMENTO_FATURA', description: 'Pagamento recebido' },
      ],
    },
  });

  const res = await runPluggySync({ db, pluggy });
  assert.equal(res.summary.imported, 0);
  assert.equal(res.summary.review, 1);
  assert.equal(res.pendingReviews[0].reason, 'card_invoice_payment');
  assert.equal(res.pendingReviews[0].mappedTx.cents, 96045);

  // Confirming the invoice payment records paidInvoices without adding a duplicate transaction
  const resolved = resolvePendingReviewItem({
    db,
    externalId: 'bill-pay-crd',
    action: 'pay_invoice',
  });
  assert.equal(resolved.pendingReviews.length, 0);
  assert.equal(Object.values(resolved.state.paidInvoices).flat().length, 1);
  assert.equal(resolved.state.transactions.length, 0);

  db.close();
});

test('detects manual duplicate before sync and links without duplicating', async () => {
  const db = openDb(':memory:');
  db.setConfig({ syncFromDate: '2026-12-01', autoImport: true });

  const { state } = db.getState();
  state.transactions.push({
    id: 'manual-1',
    type: 'expense',
    cents: 8540,
    description: 'Supermercado Bairro',
    category: 'Mercado',
    date: '2026-12-27',
  });
  db.saveState(state);

  const pluggy = makeMockPluggy({
    items: [{ name: 'Itaú', id: 'item-itau' }],
    accountsByItemId: {
      'item-itau': [{ id: 'acc-itau', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'itau' }],
    },
    txsByAccountId: {
      'acc-itau': [
        { id: 'pluggy-dup-1', date: '2026-12-28', type: 'DEBIT', amount: -85.4, status: 'POSTED', category: 'Groceries', description: 'COMPRA DEB SUPERMERC' },
      ],
    },
  });

  const res = await runPluggySync({ db, pluggy });
  assert.equal(res.summary.imported, 0);
  assert.equal(res.summary.review, 1);
  assert.equal(res.pendingReviews[0].reason, 'possible_duplicate');
  assert.equal(res.pendingReviews[0].candidateTxId, 'manual-1');

  const linked = resolvePendingReviewItem({ db, externalId: 'pluggy-dup-1', action: 'link' });
  assert.equal(linked.state.transactions.length, 1);
  assert.equal(linked.state.transactions[0].description, 'Supermercado Bairro');
  assert.equal(linked.state.transactions[0].externalId, 'pluggy-dup-1');

  db.close();
});

test('offline recovery: manual entry made while server was down deduplicates against Pluggy import made after server returned', async () => {
  const db = openDb(':memory:');
  db.setConfig({ syncFromDate: '2026-12-01', autoImport: true });

  // Client had revision 1 before going offline
  const clientBeforeOffline = db.getState();
  assert.equal(clientBeforeOffline.revision, 1);

  // Server comes back and Pluggy auto-imports R$ 50,00 on 2026-12-28
  const pluggy = makeMockPluggy({
    items: [{ name: 'Itaú', id: 'item-itau' }],
    accountsByItemId: {
      'item-itau': [{ id: 'acc-itau', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'itau' }],
    },
    txsByAccountId: {
      'acc-itau': [
        { id: 'pluggy-50', date: '2026-12-28', type: 'DEBIT', amount: -50.0, status: 'POSTED', category: 'Eating out', description: 'PADARIA DO JOAO' },
        { id: 'pluggy-99', date: '2026-12-29', type: 'DEBIT', amount: -99.0, status: 'POSTED', category: 'Internet', description: 'VIVO FIBRA' },
      ],
    },
  });
  await runPluggySync({ db, pluggy });
  assert.equal(db.getState().state.transactions.length, 2);

  // Meanwhile, while offline, user manually entered the same R$ 50,00 purchase on 2026-12-27!
  const clientState = structuredClone(clientBeforeOffline.state);
  clientState.transactions.push({
    id: 'offline-manual-50',
    type: 'expense',
    cents: 5000,
    description: 'Padaria café da manhã',
    category: 'Alimentação',
    date: '2026-12-27',
  });

  // Client reconnects and merges against server (baseRevision 1 < current server revision 2)
  const merged = mergeOfflineClientState({
    db,
    clientState,
    baseRevision: 1,
    deletedIds: {},
  });

  assert.equal(merged.mergedDuplicates, 1);
  // Only 2 total transactions: user's manual R$ 50 (now linked to pluggy-50) + Pluggy's R$ 99!
  assert.equal(merged.state.transactions.length, 2);
  const padaria = merged.state.transactions.find((t) => t.id === 'offline-manual-50');
  assert.equal(padaria.externalId, 'pluggy-50');
  assert.equal(padaria.description, 'Padaria café da manhã');

  // Re-syncing Pluggy afterward still imports 0 duplicates!
  const resync = await runPluggySync({ db, pluggy });
  assert.equal(resync.summary.imported, 0);
  assert.equal(resync.state.transactions.length, 2);

  db.close();
});

test('fingerprint prevents duplicate when PENDING installment changes UUID upon posting', async () => {
  const db = openDb(':memory:');
  db.setConfig({ syncFromDate: '2026-12-01', autoImport: true, importFutureInstallments: true });

  const accountsByItemId = {
    'item-nu': [
      { id: 'acc-nu-card', type: 'CREDIT', subtype: 'CREDIT_CARD', name: 'gold', creditData: { creditLimit: 1700, balanceDueDate: '2026-12-14' } },
    ],
  };

  const pluggyPending = makeMockPluggy({
    items: [{ name: 'Nubank', id: 'item-nu' }],
    accountsByItemId,
    txsByAccountId: {
      'acc-nu-card': [
        {
          id: 'pending-uuid-1',
          date: '2027-01-15',
          type: 'DEBIT',
          amount: 100.0,
          status: 'PENDING',
          category: 'Shopping',
          description: 'LOJA XYZ',
          creditCardMetadata: { installmentNumber: 2, totalInstallments: 6 },
        },
      ],
    },
  });

  const r1 = await runPluggySync({ db, pluggy: pluggyPending });
  assert.equal(r1.summary.imported, 1);

  // Later, Pluggy posts the same installment with a DIFFERENT UUID
  const pluggyPosted = makeMockPluggy({
    items: [{ name: 'Nubank', id: 'item-nu' }],
    accountsByItemId,
    txsByAccountId: {
      'acc-nu-card': [
        {
          id: 'posted-uuid-999',
          date: '2027-01-15',
          type: 'DEBIT',
          amount: 100.0,
          status: 'POSTED',
          category: 'Shopping',
          description: 'LOJA XYZ',
          creditCardMetadata: { installmentNumber: 2, totalInstallments: 6 },
        },
      ],
    },
  });

  const r2 = await runPluggySync({ db, pluggy: pluggyPosted });
  assert.equal(r2.summary.imported, 0);
  assert.equal(r2.summary.skipped, 1);
  assert.equal(r2.state.transactions.length, 1);

  db.close();
});

test('cleanResyncFromPluggy keeps cards/bills/goals, resets old transactions, and calibrates balance to real banks', async () => {
  const db = openDb(':memory:');
  const { state } = db.getState();
  state.initialBalance = 999999;
  state.cards.push({ id: 'c-nu', name: 'Nubank', closingDay: 6, dueDay: 14, limit: 170000 });
  state.bills.push({ id: 'b-1', name: 'Internet', cents: 10000, dueDay: 10, category: 'Casa', start: '2026-12', recurring: true, method: 'manual' });
  state.goals.push({ id: 'g-1', name: 'Reserva', target: 500000, saved: 100000 });
  state.transactions.push({ id: 'old-manual', type: 'expense', cents: 5000, description: 'Antigo', category: 'Outros', date: '2026-10-01' });
  state.paidInvoices['c-nu|2026-11'] = [{ cents: 50000, date: '2026-11-14' }];
  db.saveState(state);

  const pluggy = makeMockPluggy({
    items: [
      { name: 'Itau', id: 'item-itau' },
      { name: 'Mercado Pago', id: 'item-mp' },
    ],
    accountsByItemId: {
      'item-itau': [{ id: 'acc-itau', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'itau', balance: -1592.51 }],
      'item-mp': [{ id: 'acc-mp', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'MP', balance: 2993.04 }],
    },
    txsByAccountId: {
      'acc-itau': [
        { id: 'new-1', date: '2026-12-10', type: 'DEBIT', amount: -50, status: 'POSTED', category: 'Groceries', description: 'MERCADO' },
      ],
      'acc-mp': [
        { id: 'new-2', date: '2026-12-20', type: 'CREDIT', amount: 300, status: 'POSTED', category: 'Salary', description: 'EXTRA' },
      ],
    },
  });

  const res = await cleanResyncFromPluggy({ db, pluggy, syncFromDate: '2026-12-01', calibrateBalance: true });
  assert.equal(res.state.cards.length, 1);
  // Original bill (Internet) + automatic overdraft bill for negative Itau account!
  assert.equal(res.state.bills.length, 2);
  const odBill = res.state.bills.find((b) => b.pluggyOverdraftAccountId === 'acc-itau');
  assert.ok(odBill);
  assert.equal(odBill.cents, 159251);
  assert.equal(res.state.goals.length, 1);
  assert.equal(Object.keys(res.state.paidInvoices).length, 0);
  assert.equal(res.state.transactions.length, 2);
  // Positive cash balance only: Mercado Pago R$ 2.993,04 (299304 cents); negative Itau stays in bills!
  assert.equal(core.accountBalance(res.state), 299304);

  // Calling calibrateBalanceFromPluggy directly stays exact
  const cal = calibrateBalanceFromPluggy({ db });
  assert.equal(cal.targetBalanceCents, 299304);
  assert.equal(core.accountBalance(cal.state), 299304);

  db.close();
});

test('billId locks closing-day installments and late fees to the closed bill month instead of spilling into next month', async () => {
  const db = openDb(':memory:');
  const { state } = db.getState();
  state.cards.push({ id: 'c-mp', name: 'Mercado Pago', closingDay: 12, dueDay: 17, limit: 460000, pluggyAccountId: 'acc-mp-card' });
  db.saveState(state);
  db.setConfig({ syncFromDate: '2026-12-01', autoImport: true });

  const pluggy = makeMockPluggy({
    items: [{ name: 'Mercado Pago', id: 'item-mp' }],
    accountsByItemId: {
      'item-mp': [{ id: 'acc-mp-card', type: 'CREDIT', subtype: 'CREDIT_CARD', name: 'Mercado Pago', creditData: { creditLimit: 4600, balanceDueDate: '2026-12-17' } }],
    },
    txsByAccountId: {
      'acc-mp-card': [
        { id: 'dec-1', date: '2026-12-01', type: 'DEBIT', amount: 12.99, status: 'POSTED', category: 'Insurance', description: 'Seguro', creditCardMetadata: { billId: 'bill-dec' } },
        { id: 'dec-2', date: '2026-12-12', type: 'DEBIT', amount: 516.61, status: 'POSTED', category: 'Shopping', description: 'Parcela 5/6', creditCardMetadata: { billId: 'bill-dec', installmentNumber: 5, totalInstallments: 6 } },
        { id: 'dec-3', date: '2026-12-13', type: 'DEBIT', amount: 78.44, status: 'POSTED', category: 'Interests charged', description: 'Juros', creditCardMetadata: { billId: 'bill-dec' } },
        { id: 'jan-1', date: '2026-12-14', type: 'DEBIT', amount: 16.9, status: 'PENDING', category: 'Internet', description: 'YouTube' },
        { id: 'jan-2', date: '2027-01-07', type: 'DEBIT', amount: 516.61, status: 'PENDING', category: 'Shopping', description: 'Parcela 6/6', creditCardMetadata: { installmentNumber: 6, totalInstallments: 6 } },
      ],
    },
  });

  const res = await runPluggySync({ db, pluggy });
  const card = res.state.cards[0];
  const decInv = core.invoice(res.state, card, '2026-12');
  const janInv = core.invoice(res.state, card, '2027-01');

  assert.equal(decInv.total, 1299 + 51661 + 7844);
  assert.equal(janInv.total, 1690 + 51661);

  db.close();
});

test('serverless direct mode (localStorage adapter) runs full Pluggy sync, dedup, overdraft bill, and balance calibration without backend', async () => {
  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const db = createLocalStore(fakeStorage);
  db.setConfig({ syncFromDate: '2026-12-01', autoImport: true });

  const pluggy = makeMockPluggy({
    items: [{ name: 'Nubank', id: 'item-nu' }],
    accountsByItemId: {
      'item-nu': [
        { id: 'acc-nu-chk', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'Nubank', balance: 1200.5 },
        { id: 'acc-nu-od', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'Itau', balance: -300.0 },
        { id: 'acc-nu-card', type: 'CREDIT', subtype: 'CREDIT_CARD', name: 'gold', creditData: { creditLimit: 2000, balanceDueDate: '2026-12-14' } },
      ],
    },
    txsByAccountId: {
      'acc-nu-chk': [
        { id: 'dir-1', date: '2026-12-20', type: 'DEBIT', amount: -45.0, status: 'POSTED', category: 'Groceries', description: 'MERCADO' },
      ],
      'acc-nu-od': [],
      'acc-nu-card': [
        { id: 'dir-2', date: '2026-12-22', type: 'DEBIT', amount: 80.0, status: 'POSTED', category: 'Eating out', description: 'PIZZARIA' },
      ],
    },
  });

  const first = await runPluggySync({ db, pluggy });
  assert.equal(first.summary.imported, 2);
  assert.equal(first.state.cards.length, 1);
  assert.equal(first.state.bills.some((b) => b.pluggyOverdraftAccountId === 'acc-nu-od' && b.cents === 30000), true);

  const cal = calibrateBalanceFromPluggy({ db });
  assert.equal(cal.targetBalanceCents, 120050);
  assert.equal(core.accountBalance(cal.state), 120050);

  // Re-syncing in serverless mode must import 0 duplicates!
  const second = await runPluggySync({ db, pluggy });
  assert.equal(second.summary.imported, 0);
  assert.equal(second.summary.skipped, 2);
});
