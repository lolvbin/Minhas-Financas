// Regras de dinheiro e datas. Sem tela aqui, para poder testar (tests.html).
// Valores sempre em centavos (inteiros). Datas como "AAAA-MM-DD", meses como "AAAA-MM".

export function parseMoney(text) {
  let s = String(text).replace(/[R$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export const formatMoney = (cents) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const pad = (n) => String(n).padStart(2, '0');

export function today(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Na tela as datas são sempre dia/mês/ano.
export const formatDate = (date) => date.split('-').reverse().join('/');

export function parseDate(text) {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(String(text).trim());
  if (!m) return null;
  const [d, mo, y] = m.slice(1).map(Number);
  const date = today(new Date(y, mo - 1, d));
  // 31/02 viraria março: recusa o que não existe no calendário.
  return date === `${y}-${pad(mo)}-${pad(d)}` ? date : null;
}

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

// Dia 31 em fevereiro vira o último dia de fevereiro.
export function dateInMonth(month, day) {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${pad(Math.min(day, new Date(y, m, 0).getDate()))}`;
}

// Mês em que vence a fatura que recebe a compra.
// Compra no dia do fechamento (ou depois) cai na fatura seguinte.
export function invoiceMonth(date, card) {
  const month = date.slice(0, 7);
  const closed = date >= dateInMonth(month, card.closingDay);
  const closingMonth = closed ? addMonths(month, 1) : month;
  return card.dueDay > card.closingDay ? closingMonth : addMonths(closingMonth, 1);
}

// Os centavos que sobram da divisão entram na primeira parcela.
export function splitInstallments(cents, n) {
  const base = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? cents - base * (n - 1) : base));
}

// Valor de cada parcela; estorno é negativo, para abater da fatura e das despesas.
const parts = (tx) => splitInstallments((tx.type === 'refund' ? -1 : 1) * tx.cents, tx.installments || 1);

// Despesas e receitas que contam no mês. Compra no cartão conta no mês da fatura.
export function entriesForMonth(state, month) {
  const out = [];
  // De trás para frente: no mesmo dia, o último lançado fica em cima.
  for (const tx of [...state.transactions].reverse()) {
    const card = tx.cardId && state.cards.find((c) => c.id === tx.cardId);
    if (!card) {
      if (tx.date.startsWith(month)) out.push({ tx, cents: tx.cents });
      continue;
    }
    const first = tx.invoiceMonth || invoiceMonth(tx.date, card);
    parts(tx).forEach((cents, i, all) => {
      if (addMonths(first, i) === month) out.push({ tx, cents, part: i + 1, of: all.length });
    });
  }
  return out.sort((a, b) => b.tx.date.localeCompare(a.tx.date));
}

export function summary(state, month) {
  let income = 0;
  let expense = 0;
  const byCategory = {};
  for (const { tx, cents } of entriesForMonth(state, month)) {
    if (tx.type === 'income') income += cents;
    else {
      expense += cents;
      byCategory[tx.category] = (byCategory[tx.category] || 0) + cents;
    }
  }
  const pending = pendingBills(state, month);
  return { income, expense, byCategory, pendingBills: pending, forecast: income - expense - pending };
}

// Conta no cartão pesa no mês da fatura em que vai cair, como as outras compras.
function pendingBills(state, month) {
  let total = 0;
  for (const back of [0, 1, 2]) {
    const billed = addMonths(month, -back);
    for (const { bill, due, paidTx } of billsForMonth(state, billed)) {
      const card = bill.method === 'card' && state.cards.find((x) => x.id === bill.cardId);
      if (!paidTx && (card ? invoiceMonth(due, card) : billed) === month) total += bill.cents;
    }
  }
  return total;
}

// Contas deste mês e do anterior que já venceram (ou vencem hoje) e não foram confirmadas.
export function dueBills(state, now = today()) {
  const month = now.slice(0, 7);
  return [addMonths(month, -1), month].flatMap((m) =>
    billsForMonth(state, m)
      .filter((b) => !b.paidTx && b.due <= now)
      .map((b) => ({ ...b, month: m })));
}

export const invoiceKey = (cardId, month) => `${cardId}|${month}`;

export function invoice(state, card, month) {
  const entries = entriesForMonth(state, month).filter((e) => e.tx.cardId === card.id);
  const total = entries.reduce((sum, e) => sum + e.cents, 0);
  const paid = payments(state, invoiceKey(card.id, month)).reduce((sum, p) => sum + p.cents, 0);
  return { entries, total, paid, open: Math.max(0, total - paid), due: dateInMonth(month, card.dueDay) };
}

// Dinheiro em conta: saldo inicial, mais o que entrou, menos o que de fato saiu.
export function accountBalance(state, until = today()) {
  let total = state.initialBalance;
  for (const tx of state.transactions) {
    if (tx.cardId || tx.date > until) continue;
    total += tx.type === 'income' ? tx.cents : -tx.cents;
  }
  for (const p of Object.values(state.paidInvoices).flat()) if (!p.outside) total -= p.cents;
  return total;
}

export function billsForMonth(state, month) {
  return state.bills
    .filter((b) => b.start <= month && (b.recurring || b.start === month))
    .map((bill) => ({
      bill,
      due: dateInMonth(month, bill.dueDay),
      paidTx: state.transactions.find((t) => t.billId === bill.id && t.billMonth === month),
    }))
    .sort((a, b) => a.due.localeCompare(b.due));
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return today(new Date(y, m - 1, d + n));
}

// Todas as faturas com algo ainda a pagar, vencidas ou não, da mais antiga para a mais nova.
export function openInvoices(state) {
  const out = [];
  for (const card of state.cards) {
    const months = new Set();
    for (const tx of state.transactions) {
      if (tx.cardId !== card.id) continue;
      const first = tx.invoiceMonth || invoiceMonth(tx.date, card);
      parts(tx).forEach((_, i) => months.add(addMonths(first, i)));
    }
    for (const month of months) {
      const inv = invoice(state, card, month);
      if (inv.open) out.push({ card, month, due: inv.due, open: inv.open });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// Limite tomado: tudo o que ainda não foi pago, incluindo vencidas e parcelas futuras.
export function usedLimit(state, card) {
  const used = openInvoices({ ...state, cards: [card] }).reduce((total, i) => total + i.open, 0);
  return Math.max(0, used);
}

// Avisos de fatura: 2 dias antes, no dia do vencimento e no dia seguinte, às 9h.
export function reminders(state, now = today()) {
  const out = [];
  for (const { card, month, due, open } of openInvoices(state)) {
    for (const [offset, what] of [[-2, 'vence em 2 dias'], [0, 'vence hoje'], [1, 'venceu ontem']]) {
      const date = addDays(due, offset);
      if (date < now) continue;
      out.push({
        id: `${card.id}|${month}|${offset}`,
        at: `${date}T09:00`,
        title: `Fatura ${card.name} ${what}`,
        text: `${formatMoney(open)} · vencimento ${formatDate(due)}`,
      });
    }
  }
  // Contas: um aviso no dia da cobrança, para os três próximos meses.
  for (const back of [0, 1, 2]) {
    const month = addMonths(now.slice(0, 7), back);
    for (const { bill, due, paidTx } of billsForMonth(state, month)) {
      if (paidTx || due < now || bill.notify === false) continue;
      const card = bill.method === 'card' && state.cards.find((x) => x.id === bill.cardId);
      const title = card ? `${bill.name}: foi cobrada no ${card.name}?`
        : bill.method === 'auto' ? `${bill.name}: o débito automático caiu?`
        : `${bill.name} vence hoje`;
      out.push({ id: `conta|${bill.id}|${month}`, at: `${due}T09:00`, title, text: `${formatMoney(bill.cents)} · toque para confirmar` });
    }
  }
  // O Android limita a quantidade de alarmes; os próximos bastam, pois a lista é refeita sempre.
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 60);
}

// Cada fatura guarda a lista dos pagamentos feitos, que podem ser parciais.
// "outside" é um pagamento feito fora do app (antes de começar a usar): não sai do saldo.
export const payments = (state, key) => state.paidInvoices[key] || [];

// Extrato pela data de cada lançamento, do mais recente para o mais antigo.
// O que mexe na conta leva o saldo de antes e de depois; compra no cartão não mexe.
export function statement(state) {
  const rows = state.transactions.map((tx) => ({
    date: tx.date,
    tx,
    cents: tx.cents,
    kind: tx.type === 'refund' ? 'refund' : tx.cardId ? 'card' : tx.type,
  }));
  for (const [key, list] of Object.entries(state.paidInvoices)) {
    const [cardId, month] = key.split('|');
    for (const p of list) {
      if (!p.outside) rows.push({ date: p.date, cents: p.cents, kind: 'payment', cardId, month });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date)); // estável: mantém a ordem de lançamento
  let balance = state.initialBalance;
  for (const row of rows) {
    row.before = balance;
    if (row.kind === 'income') balance += row.cents;
    else if (row.kind === 'expense' || row.kind === 'payment') balance -= row.cents;
    row.after = balance;
  }
  return rows.reverse();
}

// Célula de CSV. O apóstrofo impede a planilha de tratar texto como fórmula.
const cell = (text) => `"${String(text).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;

export function monthCsv(state, month) {
  const lines = ['Data;Descrição;Categoria;Tipo;Pagamento;Parcela;Valor'];
  for (const { tx, cents, part, of } of entriesForMonth(state, month).reverse()) {
    const card = state.cards.find((x) => x.id === tx.cardId);
    const type = tx.type === 'income' ? 'Receita' : tx.type === 'refund' ? 'Estorno' : 'Despesa';
    // Despesa sai negativa para a soma da coluna dar o resultado do mês.
    const value = ((tx.type === 'income' ? cents : -cents) / 100).toFixed(2).replace('.', ',');
    lines.push([
      cell(formatDate(tx.date)),
      cell(tx.description || tx.category),
      cell(tx.category),
      cell(type),
      cell(card ? card.name : 'Conta'),
      cell(of > 1 ? `${part} de ${of}` : ''),
      value,
    ].join(';'));
  }
  return `﻿${lines.join('\r\n')}\r\n`; // o BOM faz o Excel ler os acentos
}

export const emptyState = () => ({
  version: 1,
  initialBalance: 0,
  transactions: [],
  cards: [],
  paidInvoices: {},
  bills: [],
  budgets: {},
  goals: [],
});

// Recusa arquivos que não são um backup deste app.
export function readBackup(text) {
  const data = JSON.parse(text);
  const empty = emptyState();
  const ok =
    data &&
    data.version === 1 &&
    Object.keys(empty).every(
      (k) => typeof data[k] === typeof empty[k] && Array.isArray(data[k]) === Array.isArray(empty[k]) && data[k] !== null,
    ) &&
    data.transactions.every((t) => Number.isInteger(t.cents) && /^\d{4}-\d{2}-\d{2}$/.test(t.date));
  if (!ok) throw new Error('Arquivo não é um backup válido.');
  // Versões anteriores guardavam um só registro por fatura.
  for (const [key, p] of Object.entries(data.paidInvoices)) {
    if (Array.isArray(p)) continue;
    const outside = p.outside || 0;
    data.paidInvoices[key] = [
      { cents: p.cents - outside, date: p.date },
      { cents: outside, date: p.date, outside: true },
    ].filter((x) => x.cents > 0);
  }
  return data;
}
