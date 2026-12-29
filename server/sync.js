import * as core from '../core.js';

const CATEGORY_MAP = new Map([
  ['groceries', 'Mercado'],
  ['supermarket', 'Mercado'],
  ['eating out', 'Alimentação'],
  ['food delivery', 'Alimentação'],
  ['food and drinks', 'Alimentação'],
  ['restaurants', 'Alimentação'],
  ['taxi and ride-hailing', 'Transporte'],
  ['vehicle maintenance', 'Transporte'],
  ['public transportation', 'Transporte'],
  ['gas stations', 'Transporte'],
  ['parking', 'Transporte'],
  ['automotive', 'Transporte'],
  ['electricity', 'Casa'],
  ['internet', 'Casa'],
  ['telecommunications', 'Casa'],
  ['houseware', 'Casa'],
  ['rent', 'Casa'],
  ['water', 'Casa'],
  ['utilities', 'Casa'],
  ['pharmacy', 'Saúde'],
  ['healthcare', 'Saúde'],
  ['health', 'Saúde'],
  ['hospital', 'Saúde'],
  ['dentist', 'Saúde'],
  ['cinema, theater and concerts', 'Lazer'],
  ['leisure', 'Lazer'],
  ['entertainment', 'Lazer'],
  ['gaming', 'Lazer'],
  ['travel', 'Lazer'],
  ['sports', 'Lazer'],
  ['university', 'Estudos'],
  ['education', 'Estudos'],
  ['bookstore', 'Estudos'],
  ['school', 'Estudos'],
  ['clothing', 'Compras'],
  ['electronics', 'Compras'],
  ['shopping', 'Compras'],
  ['online shopping', 'Compras'],
  ['pet supplies and vet', 'Compras'],
  ['digital services', 'Assinaturas'],
  ['subscriptions', 'Assinaturas'],
  ['streaming', 'Assinaturas'],
  ['salary', 'Salário'],
  ['payroll', 'Salário'],
  ['cashback', 'Extra'],
  ['proceeds interests and dividends', 'Extra'],
  ['investments', 'Extra'],
]);

const KEYWORD_RULES_EXPENSE = [
  [/\b(uber|99app|99pop|cabify|posto|combustivel|gasolina|estacionamento|pedagio|sem parar)\b/i, 'Transporte'],
  [/\b(ifood|rappi|mc ?donalds|burger|pizza|padaria|restaurante|lanchonete|cafe|acai|sorvete)\b/i, 'Alimentação'],
  [/\b(mercado|supermercado|atacadao|assai|carrefour|extra|pao de acucar|hortifruti|acougue)\b/i, 'Mercado'],
  [/\b(farmacia|drogaria|droga ?raia|drogasil|pague menos|panvel|unimed|clinica|lab)\b/i, 'Saúde'],
  [/\b(netflix|spotify|youtube|amazon prime|disney|hbo|max|icloud|google one|chatgpt|openai|claude|gympass|wellhub)\b/i, 'Assinaturas'],
  [/\b(aluguel|condominio|enel|cemig|copel|cpfl|sabesp|sanepar|vivo|claro|tim|oi fibra|internet)\b/i, 'Casa'],
  [/\b(cinema|ingresso|steam|playstation|xbox|nintendo|bar |balada|show)\b/i, 'Lazer'],
  [/\b(faculdade|universidade|curso|udemy|alura|livraria|papelaria)\b/i, 'Estudos'],
  [/\b(amazon|mercado livre|mercadolivre|shopee|shein|magalu|kabum|renner|riachuelo|zara|centauro)\b/i, 'Compras'],
];

const KEYWORD_RULES_INCOME = [
  [/\b(salario|salário|folha|pagamento salario|pro-labore|holerite)\b/i, 'Salário'],
  [/\b(presente|aniversario)\b/i, 'Presente'],
  [/\b(rendimento|cashback|dividend|juros|reembolso|freelance|extra)\b/i, 'Extra'],
];

const BANK_COLORS = [
  [/nubank|nu pagamentos|gold/i, '#8a2be2'],
  [/mercado pago|mercadopago/i, '#009ee3'],
  [/ita[uú]/i, '#ec7000'],
  [/inter/i, '#ec7000'],
  [/bradesco|santander/i, '#d92d20'],
  [/banco do brasil|bb/i, '#c99700'],
  [/caixa/i, '#1e5bc6'],
];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function normalizeText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function daysBetween(isoA, isoB) {
  const [y1, m1, d1] = isoA.split('-').map(Number);
  const [y2, m2, d2] = isoB.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t1 - t2) / 86400000);
}

export function mapCategory(pluggyCategory, description, isIncome) {
  const rawCat = String(pluggyCategory || '').trim().toLowerCase();
  const mapped = CATEGORY_MAP.get(rawCat);
  if (mapped) {
    if (isIncome && ['Salário', 'Extra', 'Presente', 'Outros'].includes(mapped)) return mapped;
    if (!isIncome && !['Salário', 'Extra', 'Presente'].includes(mapped)) return mapped;
  }
  const normDesc = normalizeText(description);
  const rules = isIncome ? KEYWORD_RULES_INCOME : KEYWORD_RULES_EXPENSE;
  for (const [re, cat] of rules) {
    if (re.test(normDesc)) return cat;
  }
  return 'Outros';
}

export function isCardInvoicePayment(rawTx) {
  const cat = String(rawTx.category || '').toLowerCase();
  const op = String(rawTx.operationType || '').toUpperCase();
  const desc = normalizeText(rawTx.description);
  return (
    op === 'PAGAMENTO_FATURA' ||
    cat === 'credit card payment' ||
    /\b(pagamento de fatura|pagamento recebido|pagto fatura|fatura cartao)\b/.test(desc)
  );
}

export function isLikelyInternalTransfer(rawTx) {
  const cat = String(rawTx.category || '').toLowerCase();
  const op = String(rawTx.operationType || '').toUpperCase();
  return (
    cat === 'same person transfer' ||
    op === 'RESGATE_APLIC_FINANCEIRA' ||
    op === 'APLICACAO_FINANCEIRA'
  );
}

export function txFingerprint(accountId, rawTx) {
  const date = String(rawTx.date || '').slice(0, 10);
  const cents = Math.round(Math.abs(Number(rawTx.amount || 0)) * 100);
  const meta = rawTx.creditCardMetadata;
  if (meta && meta.totalInstallments && meta.totalInstallments > 1 && meta.installmentNumber) {
    return `inst|${accountId}|${date}|${cents}|${meta.installmentNumber}/${meta.totalInstallments}`;
  }
  if (rawTx.status === 'PENDING') {
    const desc = normalizeText(rawTx.description).slice(0, 24);
    return `pend|${accountId}|${date}|${cents}|${rawTx.type}|${desc}`;
  }
  return null;
}

function cleanDescription(rawTx, bankName) {
  let desc = String(rawTx.description || rawTx.descriptionRaw || '').trim();
  desc = desc.replace(/\s+/g, ' ');
  const meta = rawTx.creditCardMetadata;
  if (meta && meta.totalInstallments > 1 && meta.installmentNumber) {
    const suffix = ` (${meta.installmentNumber}/${meta.totalInstallments})`;
    if (!desc.includes(`${meta.installmentNumber}/${meta.totalInstallments}`)) {
      desc = (desc.slice(0, Math.max(10, 60 - suffix.length)).trim() + suffix);
    }
  }
  if (!desc) desc = bankName || 'Lançamento bancário';
  return desc.slice(0, 60);
}

function pickCardColor(label) {
  for (const [re, color] of BANK_COLORS) {
    if (re.test(label)) return color;
  }
  return '';
}

function parseDayOfMonth(isoOrDate, fallback) {
  if (!isoOrDate) return fallback;
  const m = /^\d{4}-\d{2}-(\d{2})/.exec(String(isoOrDate));
  if (!m) return fallback;
  const d = Number(m[1]);
  return d >= 1 && d <= 31 ? d : fallback;
}

export function reconcileCards(state, accountsByItem, config) {
  const cardMap = { ...(config.cardMap || {}) };
  let updatedCards = 0;

  for (const { bankName, accounts } of accountsByItem) {
    for (const acc of accounts) {
      if (acc.type !== 'CREDIT') continue;

      let card =
        (cardMap[acc.id] && state.cards.find((c) => c.id === cardMap[acc.id])) ||
        state.cards.find((c) => c.pluggyAccountId === acc.id);

      if (!card) {
        const bankNorm = normalizeText(bankName);
        const accNorm = normalizeText(acc.name);
        card = state.cards.find((c) => {
          const cn = normalizeText(c.name);
          return cn === bankNorm || cn === accNorm || (bankNorm && cn.includes(bankNorm)) || (bankNorm && bankNorm.includes(cn));
        });
      }

      const creditData = acc.creditData || {};
      const limitCents = creditData.creditLimit > 0 ? Math.round(creditData.creditLimit * 100) : 0;
      const dueDay = parseDayOfMonth(creditData.balanceDueDate, 10);
      const closingDay = parseDayOfMonth(
        creditData.balanceCloseDate,
        dueDay > 7 ? dueDay - 7 : Math.max(1, 28 + dueDay - 7),
      );

      if (card) {
        let changed = false;
        if (card.pluggyAccountId !== acc.id) {
          card.pluggyAccountId = acc.id;
          changed = true;
        }
        if (limitCents > 0 && card.limit !== limitCents) {
          card.limit = limitCents;
          changed = true;
        }
        if (changed) updatedCards += 1;
        cardMap[acc.id] = card.id;
      } else {
        const label =
          acc.name && normalizeText(acc.name) !== normalizeText(bankName) && acc.name.length <= 14
            ? `${bankName} ${acc.name}`.slice(0, 30)
            : (bankName || acc.name || 'Cartão').slice(0, 30);
        const newCard = {
          id: uid(),
          name: label,
          closingDay,
          dueDay,
          pluggyAccountId: acc.id,
        };
        if (limitCents > 0) newCard.limit = limitCents;
        const color = pickCardColor(`${bankName} ${acc.name}`);
        if (color) newCard.color = color;
        state.cards.push(newCard);
        cardMap[acc.id] = newCard.id;
        updatedCards += 1;
      }
    }
  }

  return { cardMap, updatedCards };
}

export function findManualDuplicate(state, mappedTx) {
  const candidates = state.transactions.filter((tx) => {
    if (tx.externalId) return false;
    if (tx.cents !== mappedTx.cents) return false;
    if (tx.type !== mappedTx.type) return false;
    if ((tx.cardId || '') !== (mappedTx.cardId || '')) return false;
    return Math.abs(daysBetween(tx.date, mappedTx.date)) <= 2;
  });
  if (!candidates.length) return null;
  candidates.sort(
    (a, b) => Math.abs(daysBetween(a.date, mappedTx.date)) - Math.abs(daysBetween(b.date, mappedTx.date)),
  );
  return candidates[0];
}

export function findMatchingBill(state, mappedTx) {
  if (mappedTx.type !== 'expense') return null;
  const txMonth = mappedTx.date.slice(0, 7);
  const monthsToCheck = [core.addMonths(txMonth, -1), txMonth, core.addMonths(txMonth, 1)];
  const descNorm = normalizeText(mappedTx.description);

  for (const m of monthsToCheck) {
    for (const { bill, due, paidTx } of core.billsForMonth(state, m)) {
      if (paidTx) continue;
      const expectedCard = bill.method === 'card' ? bill.cardId || '' : '';
      if (expectedCard !== (mappedTx.cardId || '')) continue;
      const dayDiff = Math.abs(daysBetween(mappedTx.date, due));
      if (dayDiff > 5) continue;

      const diffRatio = bill.cents > 0 ? Math.abs(mappedTx.cents - bill.cents) / bill.cents : 1;
      const billNorm = normalizeText(bill.name);
      const nameMatch = billNorm.length >= 3 && descNorm.includes(billNorm);

      if (mappedTx.cents === bill.cents || (nameMatch && diffRatio <= 0.2)) {
        return { bill, month: m };
      }
    }
  }
  return null;
}

export function findBestInvoiceKeyForPayment(state, cardId, date, cents) {
  const card = state.cards.find((c) => c.id === cardId);
  if (!card) return null;

  // Check if already paid manually around this date with exact amount
  for (const [key, list] of Object.entries(state.paidInvoices || {})) {
    const [cid] = key.split('|');
    if (cid !== cardId) continue;
    for (const p of list) {
      if (p.cents === cents && Math.abs(daysBetween(p.date, date)) <= 3) {
        return { alreadyPaid: true, key };
      }
    }
  }

  const open = core.openInvoices(state).filter((i) => i.card.id === cardId);
  const exact = open.find((i) => i.open === cents);
  if (exact) return { alreadyPaid: false, key: core.invoiceKey(cardId, exact.month) };
  if (open.length) return { alreadyPaid: false, key: core.invoiceKey(cardId, open[0].month) };
  return { alreadyPaid: false, key: core.invoiceKey(cardId, date.slice(0, 7)) };
}

export function inferBillInvoiceMonths(cardTxs, card) {
  const byBill = new Map();
  for (const tx of cardTxs) {
    const billId = tx.creditCardMetadata?.billId;
    if (!billId) continue;
    if (!byBill.has(billId)) byBill.set(billId, []);
    byBill.get(billId).push(tx);
  }
  const billMonthMap = new Map();
  for (const [billId, group] of byBill.entries()) {
    const nonPayments = group.filter((t) => !(t.type === 'CREDIT' && isCardInvoicePayment(t)));
    const source = nonPayments.length ? nonPayments : group;
    const dates = source.map((t) => String(t.date || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    if (!dates.length) continue;
    let refDate = dates[0];
    // Closing-day installments/fees on a closed bill (billId != null) often land on closingDay..closingDay+2;
    // shift back so they stay in the closed bill instead of spilling into next month.
    const dayNum = Number(refDate.slice(8, 10));
    if (dayNum >= card.closingDay && dayNum <= card.closingDay + 2) {
      refDate = core.addDays(refDate, -3);
    }
    billMonthMap.set(billId, core.invoiceMonth(refDate, card));
  }
  return billMonthMap;
}

export function mapPluggyTransaction(rawTx, account, bankName, cardMap, billMonthMap = null) {
  const date = String(rawTx.date || '').slice(0, 10);
  const cents = Math.round(Math.abs(Number(rawTx.amount || 0)) * 100);
  if (!cents || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const isCreditCard = account.type === 'CREDIT';
  const rawType = String(rawTx.type || '').toUpperCase();

  let type;
  let cardId = '';
  if (isCreditCard) {
    cardId = cardMap[account.id] || '';
    if (!cardId) return null;
    type = rawType === 'CREDIT' ? 'refund' : 'expense';
  } else {
    type = rawType === 'CREDIT' ? 'income' : 'expense';
  }

  const description = cleanDescription(rawTx, bankName);
  const category = mapCategory(rawTx.category, description, type === 'income');

  const mapped = {
    id: uid(),
    type,
    cents,
    description,
    category,
    date,
    externalId: rawTx.id,
    source: 'pluggy',
    bankName,
  };

  if (cardId) {
    // Pluggy v2 delivers each installment as its own transaction; always store installments: 1 so core.js does not split twice.
    mapped.cardId = cardId;
    mapped.installments = 1;
    const billId = rawTx.creditCardMetadata?.billId;
    if (billId && billMonthMap?.has(billId)) {
      mapped.invoiceMonth = billMonthMap.get(billId);
    }
  }

  return mapped;
}

export function detectPairedInternalTransfers(bankEntries) {
  const pairedIds = new Set();
  const debits = bankEntries.filter((e) => e.rawTx.type === 'DEBIT');
  const credits = bankEntries.filter((e) => e.rawTx.type === 'CREDIT');
  const usedCredits = new Set();

  for (const d of debits) {
    const dCents = Math.round(Math.abs(Number(d.rawTx.amount || 0)) * 100);
    const dDate = String(d.rawTx.date || '').slice(0, 10);
    const match = credits.find((c) => {
      if (usedCredits.has(c.rawTx.id)) return false;
      if (c.account.id === d.account.id) return false;
      const cCents = Math.round(Math.abs(Number(c.rawTx.amount || 0)) * 100);
      if (cCents !== dCents) return false;
      const cDate = String(c.rawTx.date || '').slice(0, 10);
      if (Math.abs(daysBetween(dDate, cDate)) > 1) return false;
      return isLikelyInternalTransfer(d.rawTx) || isLikelyInternalTransfer(c.rawTx);
    });
    if (match) {
      usedCredits.add(match.rawTx.id);
      pairedIds.add(d.rawTx.id);
      pairedIds.add(match.rawTx.id);
    }
  }
  return pairedIds;
}

export function detectCardPaymentCheckingDebits(cardPayments, bankEntries) {
  const matchedCheckingIds = new Set();
  for (const cp of cardPayments) {
    const cpCents = Math.round(Math.abs(Number(cp.rawTx.amount || 0)) * 100);
    const cpDate = String(cp.rawTx.date || '').slice(0, 10);
    const hit = bankEntries.find((b) => {
      if (matchedCheckingIds.has(b.rawTx.id)) return false;
      if (b.rawTx.type !== 'DEBIT') return false;
      const bCents = Math.round(Math.abs(Number(b.rawTx.amount || 0)) * 100);
      if (bCents !== cpCents) return false;
      const bDate = String(b.rawTx.date || '').slice(0, 10);
      return Math.abs(daysBetween(cpDate, bDate)) <= 2;
    });
    if (hit) matchedCheckingIds.add(hit.rawTx.id);
  }
  return matchedCheckingIds;
}

export function resolveSyncFromDate(state, config, overrideFromDate = '') {
  if (overrideFromDate && /^\d{4}-\d{2}-\d{2}$/.test(overrideFromDate)) return overrideFromDate;
  if (config.syncFromDate && /^\d{4}-\d{2}-\d{2}$/.test(config.syncFromDate)) return config.syncFromDate;
  if (state.transactions.length > 0) {
    const latest = state.transactions.reduce((max, t) => (t.date > max ? t.date : max), '0000-00-00');
    if (latest !== '0000-00-00') return core.addDays(latest, -2);
  }
  return core.addDays(core.today(), -14);
}

export async function runPluggySync({ db, pluggy, overrideFromDate = '' }) {
  const startedAt = new Date().toISOString();
  const config = db.getConfig();
  const { state } = db.getState();

  const fromDate = resolveSyncFromDate(state, config, overrideFromDate);
  const items = pluggy.getConfiguredItems();

  const accountsByItem = [];
  const bankMeta = { ...(config.bankMeta || {}) };

  for (const itemCfg of items) {
    try {
      const itemInfo = await pluggy.getItem(itemCfg.id);
      const accounts = await pluggy.getAccounts(itemCfg.id);
      accountsByItem.push({ bankName: itemCfg.name, itemId: itemCfg.id, itemInfo, accounts });
      bankMeta[itemCfg.id] = {
        name: itemCfg.name,
        status: itemInfo.status,
        lastUpdatedAt: itemInfo.lastUpdatedAt,
        accounts: accounts.map((a) => ({
          id: a.id,
          name: a.name,
          type: a.type,
          subtype: a.subtype,
          balance: a.balance,
          creditLimit: a.creditData?.creditLimit ?? null,
          availableCreditLimit: a.creditData?.availableCreditLimit ?? null,
          dueDate: a.creditData?.balanceDueDate ?? null,
        })),
      };
    } catch (err) {
      bankMeta[itemCfg.id] = {
        ...(bankMeta[itemCfg.id] || {}),
        name: itemCfg.name,
        status: 'ERROR',
        error: err.message,
      };
    }
  }

  const { cardMap, updatedCards } = reconcileCards(state, accountsByItem, config);
  const updatedOverdrafts = reconcileOverdraftBills(state, bankMeta);

  const bankEntries = [];
  const cardEntries = [];
  const cardPayments = [];
  const billMonthByAccount = new Map();

  for (const { bankName, accounts } of accountsByItem) {
    for (const acc of accounts) {
      const txs = await pluggy.getTransactions(acc.id, { fromDate });
      if (acc.type === 'CREDIT') {
        const card = state.cards.find((c) => c.id === cardMap[acc.id]);
        if (card) billMonthByAccount.set(acc.id, inferBillInvoiceMonths(txs, card));
      }
      for (const rawTx of txs) {
        const isoDate = String(rawTx.date || '').slice(0, 10);
        if (!isoDate || isoDate < fromDate) continue;

        if (acc.type === 'CREDIT') {
          if (rawTx.type === 'CREDIT' && isCardInvoicePayment(rawTx)) {
            cardPayments.push({ bankName, account: acc, rawTx });
          } else {
            cardEntries.push({ bankName, account: acc, rawTx });
          }
        } else {
          bankEntries.push({ bankName, account: acc, rawTx });
        }
      }
    }
  }

  const pairedInternalIds = config.ignoreInternalTransfers ? detectPairedInternalTransfers(bankEntries) : new Set();
  const cardPaymentCheckingIds = detectCardPaymentCheckingDebits(cardPayments, bankEntries);

  let imported = 0;
  let review = 0;
  let skipped = 0;
  const existingExternalIds = new Set(state.transactions.map((t) => t.externalId).filter(Boolean));

  // 1. Handle credit card invoice payments
  for (const { bankName, account, rawTx } of cardPayments) {
    const fp = txFingerprint(account.id, rawTx);
    if (db.findSeen(rawTx.id, fp)) {
      skipped += 1;
      continue;
    }
    const cardId = cardMap[account.id];
    const date = String(rawTx.date || '').slice(0, 10);
    const cents = Math.round(Math.abs(Number(rawTx.amount || 0)) * 100);
    if (!cardId || !cents) {
      skipped += 1;
      continue;
    }
    const invoiceMatch = findBestInvoiceKeyForPayment(state, cardId, date, cents);
    if (invoiceMatch?.alreadyPaid) {
      db.markSeen({ externalId: rawTx.id, fingerprint: fp, accountId: account.id, status: 'linked', raw: rawTx });
      skipped += 1;
      continue;
    }
    db.upsertPendingReview({
      externalId: rawTx.id,
      fingerprint: fp,
      accountId: account.id,
      bankName,
      accountType: account.type,
      mappedTx: {
        id: uid(),
        type: 'expense',
        cents,
        description: `Pagamento fatura ${bankName}`,
        category: 'Outros',
        date,
        cardId,
        externalId: rawTx.id,
      },
      reason: 'card_invoice_payment',
      candidateInvoiceKey: invoiceMatch?.key || null,
      raw: rawTx,
    });
    review += 1;
  }

  // 2. Process all bank + credit card regular transactions
  const allRegular = [...bankEntries, ...cardEntries];
  for (const { bankName, account, rawTx } of allRegular) {
    const fp = txFingerprint(account.id, rawTx);
    if (existingExternalIds.has(rawTx.id) || db.findSeen(rawTx.id, fp)) {
      skipped += 1;
      continue;
    }

    if (pairedInternalIds.has(rawTx.id)) {
      db.markSeen({ externalId: rawTx.id, fingerprint: fp, accountId: account.id, status: 'internal_transfer', raw: rawTx });
      skipped += 1;
      continue;
    }

    if (cardPaymentCheckingIds.has(rawTx.id)) {
      db.markSeen({ externalId: rawTx.id, fingerprint: fp, accountId: account.id, status: 'card_payment_debit', raw: rawTx });
      skipped += 1;
      continue;
    }

    const isFuturePending =
      rawTx.status === 'PENDING' && String(rawTx.date || '').slice(0, 10) > core.today();
    if (isFuturePending && !config.importFutureInstallments) {
      skipped += 1;
      continue;
    }

    const mapped = mapPluggyTransaction(rawTx, account, bankName, cardMap, billMonthByAccount.get(account.id));
    if (!mapped) {
      skipped += 1;
      continue;
    }

    // Check unpaired internal transfer on checking account
    if (account.type !== 'CREDIT' && config.ignoreInternalTransfers && isLikelyInternalTransfer(rawTx)) {
      db.upsertPendingReview({
        externalId: rawTx.id,
        fingerprint: fp,
        accountId: account.id,
        bankName,
        accountType: account.type,
        mappedTx: mapped,
        reason: 'internal_transfer_unmatched',
        raw: rawTx,
      });
      review += 1;
      continue;
    }

    // Layer 2: check manual duplicate
    const dup = findManualDuplicate(state, mapped);
    if (dup) {
      db.upsertPendingReview({
        externalId: rawTx.id,
        fingerprint: fp,
        accountId: account.id,
        bankName,
        accountType: account.type,
        mappedTx: mapped,
        reason: 'possible_duplicate',
        candidateTxId: dup.id,
        raw: rawTx,
      });
      review += 1;
      continue;
    }

    // Layer 3: check unpaid fixed bill match
    const billHit = findMatchingBill(state, mapped);
    if (billHit) {
      db.upsertPendingReview({
        externalId: rawTx.id,
        fingerprint: fp,
        accountId: account.id,
        bankName,
        accountType: account.type,
        mappedTx: mapped,
        reason: 'matches_bill',
        candidateBillId: billHit.bill.id,
        candidateBillMonth: billHit.month,
        raw: rawTx,
      });
      review += 1;
      continue;
    }

    if (config.autoImport) {
      state.transactions.push(mapped);
      existingExternalIds.add(rawTx.id);
      db.markSeen({
        externalId: rawTx.id,
        fingerprint: fp,
        accountId: account.id,
        status: 'imported',
        txId: mapped.id,
        raw: rawTx,
      });
      imported += 1;
    } else {
      db.upsertPendingReview({
        externalId: rawTx.id,
        fingerprint: fp,
        accountId: account.id,
        bankName,
        accountType: account.type,
        mappedTx: mapped,
        reason: 'new_transaction',
        raw: rawTx,
      });
      review += 1;
    }
  }

  const finishedAt = new Date().toISOString();
  const saved = imported > 0 || updatedCards > 0 || updatedOverdrafts > 0 ? db.saveState(state) : db.getState();

  const summary = { fromDate, imported, review, skipped, updatedCards, finishedAt };
  const nextConfig = db.setConfig({
    cardMap,
    bankMeta,
    lastSyncAt: finishedAt,
    lastSyncSummary: summary,
    ...(config.syncFromDate ? {} : { syncFromDate: fromDate }),
  });

  db.recordSyncRun({
    startedAt,
    finishedAt,
    status: 'ok',
    imported,
    review,
    skipped,
    updatedCards,
  });

  return {
    summary,
    state: saved.state,
    revision: saved.revision,
    pendingReviews: db.getPendingReviews(),
    config: nextConfig,
  };
}

/**
 * Offline-first state merge:
 * Combines offline manual edits from client with server state (which may contain new Pluggy imports),
 * respects client deletions (marking deleted Pluggy transactions as ignored so they never come back),
 * and auto-deduplicates offline manual entries that collide with Pluggy-imported entries.
 */
export function mergeOfflineClientState({ db, clientState, baseRevision = 0, deletedIds = {} }) {
  const validatedClient = core.readBackup(JSON.stringify(clientState));
  const { state: serverState, revision: serverRevision } = db.getState();

  const delTx = new Set(deletedIds.transactions || []);
  const delCards = new Set(deletedIds.cards || []);
  const delBills = new Set(deletedIds.bills || []);
  const delGoals = new Set(deletedIds.goals || []);

  // Mark any Pluggy transactions explicitly deleted by the user as ignored so they won't re-import.
  for (const txId of delTx) {
    db.markSeenByTxId(txId, 'ignored');
  }

  let merged;
  let mergedDuplicates = 0;

  if (baseRevision === serverRevision) {
    merged = validatedClient;
  } else {
    const mergeById = (serverList, clientList, delSet) => {
      const map = new Map();
      for (const item of serverList) {
        if (!delSet.has(item.id)) map.set(item.id, item);
      }
      for (const item of clientList) {
        if (!delSet.has(item.id)) {
          const prev = map.get(item.id);
          // Preserve externalId/pluggyAccountId if client edited an item without knowing it
          map.set(item.id, prev ? { ...prev, ...item } : item);
        }
      }
      return [...map.values()];
    };

    const mergedCards = mergeById(serverState.cards, validatedClient.cards, delCards);
    const mergedBills = mergeById(serverState.bills, validatedClient.bills, delBills);
    const mergedGoals = mergeById(serverState.goals, validatedClient.goals, delGoals);

    // Transactions merge with offline-vs-Pluggy deduplication
    const serverTxById = new Map(serverState.transactions.map((t) => [t.id, t]));
    const clientTxById = new Map(validatedClient.transactions.map((t) => [t.id, t]));

    const finalTxs = [];
    const pluggyOnlyOnServer = [];

    for (const stx of serverState.transactions) {
      if (delTx.has(stx.id)) continue;
      const ctx = clientTxById.get(stx.id);
      if (ctx) {
        finalTxs.push({ ...stx, ...ctx });
      } else if (stx.externalId) {
        pluggyOnlyOnServer.push(stx);
      } else {
        // Keep server manual tx (e.g. from another device) unless explicitly deleted
        finalTxs.push(stx);
      }
    }

    const clientNewManual = [];
    for (const ctx of validatedClient.transactions) {
      if (delTx.has(ctx.id)) continue;
      if (!serverTxById.has(ctx.id)) {
        clientNewManual.push(ctx);
      }
    }

    // Check if any offline manual tx from client collides with a Pluggy tx imported while client was offline!
    const consumedPluggyIds = new Set();
    for (const mtx of clientNewManual) {
      if (!mtx.externalId) {
        const collision = pluggyOnlyOnServer.find(
          (ptx) =>
            !consumedPluggyIds.has(ptx.id) &&
            ptx.cents === mtx.cents &&
            ptx.type === mtx.type &&
            (ptx.cardId || '') === (mtx.cardId || '') &&
            Math.abs(daysBetween(ptx.date, mtx.date)) <= 2,
        );
        if (collision) {
          // Keep user's manual description/category, attach Pluggy externalId so it never duplicates!
          consumedPluggyIds.add(collision.id);
          finalTxs.push({
            ...mtx,
            externalId: collision.externalId,
            source: 'linked',
            bankName: collision.bankName,
          });
          db.updateSeenTxLink(collision.externalId, mtx.id, 'linked');
          mergedDuplicates += 1;
          continue;
        }
      }
      finalTxs.push(mtx);
    }

    for (const ptx of pluggyOnlyOnServer) {
      if (!consumedPluggyIds.has(ptx.id)) finalTxs.push(ptx);
    }

    const paidInvoices = { ...serverState.paidInvoices };
    for (const [key, list] of Object.entries(validatedClient.paidInvoices || {})) {
      paidInvoices[key] = list;
    }

    merged = {
      version: 1,
      initialBalance: validatedClient.initialBalance,
      transactions: finalTxs,
      cards: mergedCards,
      paidInvoices,
      bills: mergedBills,
      budgets: { ...serverState.budgets, ...validatedClient.budgets },
      goals: mergedGoals,
    };
  }

  const saved = db.saveState(merged);
  return {
    state: saved.state,
    revision: saved.revision,
    updatedAt: saved.updatedAt,
    pendingReviews: db.getPendingReviews(),
    mergedDuplicates,
  };
}

export function resolvePendingReviewItem({ db, externalId, action, edits = {} }) {
  const item = db.getPendingReview(externalId);
  if (!item) {
    throw new Error('Item de revisão não encontrado.');
  }
  const { state } = db.getState();

  if (action === 'ignore') {
    db.markSeen({
      externalId: item.externalId,
      fingerprint: item.fingerprint,
      accountId: item.accountId,
      status: 'ignored',
      raw: item.raw,
    });
    db.deletePendingReview(externalId);
    return { state, revision: db.getState().revision, pendingReviews: db.getPendingReviews() };
  }

  if (action === 'link') {
    const targetId = edits.targetTxId || item.candidateTxId;
    const target = state.transactions.find((t) => t.id === targetId);
    if (!target) throw new Error('Lançamento manual alvo não encontrado.');
    target.externalId = item.externalId;
    target.source = 'linked';
    target.bankName = item.bankName;
    const saved = db.saveState(state);
    db.markSeen({
      externalId: item.externalId,
      fingerprint: item.fingerprint,
      accountId: item.accountId,
      status: 'linked',
      txId: target.id,
      raw: item.raw,
    });
    db.deletePendingReview(externalId);
    return { state: saved.state, revision: saved.revision, pendingReviews: db.getPendingReviews() };
  }

  if (action === 'pay_invoice') {
    const key = edits.invoiceKey || item.candidateInvoiceKey;
    if (!key || !key.includes('|')) throw new Error('Fatura de destino inválida.');
    const payment = { cents: item.mappedTx.cents, date: item.mappedTx.date };
    state.paidInvoices[key] = [...core.payments(state, key), payment];
    const saved = db.saveState(state);
    db.markSeen({
      externalId: item.externalId,
      fingerprint: item.fingerprint,
      accountId: item.accountId,
      status: 'imported',
      raw: item.raw,
    });
    db.deletePendingReview(externalId);
    return { state: saved.state, revision: saved.revision, pendingReviews: db.getPendingReviews() };
  }

  if (action === 'pay_bill') {
    const billId = edits.billId || item.candidateBillId;
    const billMonth = edits.billMonth || item.candidateBillMonth;
    const bill = state.bills.find((b) => b.id === billId);
    const tx = {
      ...item.mappedTx,
      description: edits.description || bill?.name || item.mappedTx.description,
      category: edits.category || bill?.category || item.mappedTx.category,
      billId,
      billMonth,
    };
    state.transactions.push(tx);
    const saved = db.saveState(state);
    db.markSeen({
      externalId: item.externalId,
      fingerprint: item.fingerprint,
      accountId: item.accountId,
      status: 'imported',
      txId: tx.id,
      raw: item.raw,
    });
    db.deletePendingReview(externalId);
    return { state: saved.state, revision: saved.revision, pendingReviews: db.getPendingReviews() };
  }

  if (action === 'import') {
    const tx = {
      ...item.mappedTx,
      ...(edits.description ? { description: String(edits.description).trim().slice(0, 60) } : {}),
      ...(edits.category ? { category: String(edits.category) } : {}),
    };
    state.transactions.push(tx);
    const saved = db.saveState(state);
    db.markSeen({
      externalId: item.externalId,
      fingerprint: item.fingerprint,
      accountId: item.accountId,
      status: 'imported',
      txId: tx.id,
      raw: item.raw,
    });
    db.deletePendingReview(externalId);
    return { state: saved.state, revision: saved.revision, pendingReviews: db.getPendingReviews() };
  }

  throw new Error(`Ação inválida: ${action}`);
}

export function sumPluggyBankBalancesCents(bankMeta = {}) {
  let positiveCents = 0;
  let totalCents = 0;
  let accountCount = 0;
  const breakdown = [];
  const overdrafts = [];
  for (const item of Object.values(bankMeta || {})) {
    for (const acc of item.accounts || []) {
      if (acc.type !== 'BANK') continue;
      if (typeof acc.balance !== 'number' || Number.isNaN(acc.balance)) continue;
      const cents = Math.round(acc.balance * 100);
      totalCents += cents;
      if (cents > 0) positiveCents += cents;
      if (cents < 0) {
        overdrafts.push({
          accountId: acc.id,
          bank: item.name,
          account: acc.name,
          cents: Math.abs(cents),
        });
      }
      accountCount += 1;
      breakdown.push({ bank: item.name, account: acc.name, subtype: acc.subtype, cents });
    }
  }
  return { totalCents: positiveCents, netTotalCents: totalCents, positiveCents, accountCount, breakdown, overdrafts };
}

export function reconcileOverdraftBills(state, bankMeta = {}) {
  const { overdrafts } = sumPluggyBankBalancesCents(bankMeta);
  const currentMonth = core.today().slice(0, 7);
  const activeIds = new Set();
  let changed = 0;

  for (const od of overdrafts) {
    activeIds.add(od.accountId);
    const existing = state.bills.find((b) => b.pluggyOverdraftAccountId === od.accountId);
    if (existing) {
      if (existing.cents !== od.cents) {
        existing.cents = od.cents;
        changed += 1;
      }
    } else {
      state.bills.push({
        id: uid(),
        name: `Limite extra conta ${od.bank}`,
        cents: od.cents,
        dueDay: 31,
        category: 'Outros',
        start: currentMonth,
        recurring: false,
        notify: false,
        method: 'manual',
        pluggyOverdraftAccountId: od.accountId,
      });
      changed += 1;
    }
  }

  // Remove unpaid auto-generated overdraft bills once the bank balance is no longer negative.
  const beforeLen = state.bills.length;
  state.bills = state.bills.filter((b) => {
    if (!b.pluggyOverdraftAccountId || activeIds.has(b.pluggyOverdraftAccountId)) return true;
    const paid = state.transactions.some((t) => t.billId === b.id);
    return paid;
  });
  if (state.bills.length !== beforeLen) changed += 1;

  return changed;
}

export function calibrateBalanceFromPluggy({ db }) {
  const config = db.getConfig();
  const { positiveCents, accountCount, breakdown, overdrafts } = sumPluggyBankBalancesCents(config.bankMeta);
  if (!accountCount) {
    throw new Error('Nenhuma conta bancária sincronizada ainda. Sincronize com o Open Finance primeiro.');
  }
  const { state } = db.getState();
  reconcileOverdraftBills(state, config.bankMeta);
  const currentBalance = core.accountBalance(state);
  const delta = positiveCents - currentBalance;
  state.initialBalance += delta;
  const saved = db.saveState(state);
  return {
    targetBalanceCents: positiveCents,
    previousBalanceCents: currentBalance,
    newInitialBalanceCents: saved.state.initialBalance,
    breakdown,
    overdrafts,
    state: saved.state,
    revision: saved.revision,
    pendingReviews: db.getPendingReviews(),
    config: db.getConfig(),
  };
}

export async function cleanResyncFromPluggy({
  db,
  pluggy,
  syncFromDate = '2026-12-01',
  preserveUnlinkedCards = false,
  calibrateBalance = true,
}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(syncFromDate)) {
    throw new Error('Data de início inválida. Use o formato AAAA-MM-DD.');
  }
  const { state } = db.getState();
  const unlinkedCardIds = preserveUnlinkedCards
    ? new Set(state.cards.filter((c) => !c.pluggyAccountId).map((c) => c.id))
    : new Set();

  state.transactions = preserveUnlinkedCards
    ? state.transactions.filter((t) => t.cardId && unlinkedCardIds.has(t.cardId))
    : [];
  state.paidInvoices = {};
  state.initialBalance = 0;

  db.saveState(state);
  db.clearAllPluggyHistory();
  db.setConfig({ syncFromDate });

  const synced = await runPluggySync({ db, pluggy, overrideFromDate: syncFromDate });
  if (calibrateBalance) {
    const { accountCount } = sumPluggyBankBalancesCents(synced.config.bankMeta);
    if (accountCount > 0) {
      const calibrated = calibrateBalanceFromPluggy({ db });
      return {
        ...synced,
        state: calibrated.state,
        revision: calibrated.revision,
        calibrated: {
          targetBalanceCents: calibrated.targetBalanceCents,
          breakdown: calibrated.breakdown,
        },
      };
    }
  }
  return synced;
}
