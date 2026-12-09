// Dados fictícios do "Finanças Demo". Este arquivo não entra no app de verdade.
// As datas são contadas a partir de hoje, para a demonstração nunca ficar velha.
import * as c from './core.js';

window.DEMO = true;
const KEY = 'financas';

function build() {
  const now = c.today();
  const ago = (n) => c.addDays(now, -n);
  const dayOf = (date) => Math.min(28, Number(date.slice(8)));
  const state = c.emptyState();
  let n = 0;
  const add = (type, daysAgo, value, description, category, extra = {}) =>
    state.transactions.push({ id: `d${++n}`, type, cents: Math.round(value * 100), description, category, date: ago(daysAgo), ...extra });
  const onCard = (cardId, installments = 1) => ({ cardId, installments });

  state.initialBalance = 250000;
  const card = (id, name, color, dueIn, limit) => {
    const due = dayOf(c.addDays(now, dueIn));
    state.cards.push({ id, name, color, limit, dueDay: due, closingDay: dayOf(c.addDays(now, dueIn - 7)) });
  };
  card('roxo', 'Cartão Roxo', '#8a2be2', 2, 160000);
  card('laranja', 'Banco Laranja', '#ec7000', 12, 500000);
  card('azul', 'Cartão Azul', '#009ee3', 20, 150000);

  for (const back of [2, 32, 62]) {
    add('income', back, 4200, 'Salário', 'Salário');
    add('expense', back - 1, 1100, 'Aluguel', 'Casa');
  }
  add('income', 9, 650, 'Freela de site', 'Extra');
  add('income', 40, 200, 'Presente de aniversário', 'Presente');

  // Dia a dia, repetido ao longo de dois meses e meio.
  const routine = [
    [0, 'expense', 18.5, 'Padaria', 'Alimentação'],
    [1, 'expense', 23.9, 'Corrida de aplicativo', 'Transporte', 'roxo'],
    [2, 'expense', 186.4, 'Supermercado', 'Mercado'],
    [4, 'expense', 54.9, 'Pizza', 'Alimentação', 'laranja'],
    [6, 'expense', 62, 'Farmácia', 'Saúde'],
    [8, 'expense', 17.8, 'Corrida de aplicativo', 'Transporte', 'roxo'],
    [11, 'expense', 90, 'Cinema', 'Lazer', 'azul'],
    [13, 'expense', 142.75, 'Supermercado', 'Mercado', 'laranja'],
  ];
  for (let start = 0; start < 75; start += 15) {
    for (const [offset, type, value, description, category, cardId] of routine) {
      add(type, start + offset, value, description, category, cardId ? onCard(cardId) : {});
    }
  }

  add('expense', 70, 2400, 'Notebook', 'Compras', onCard('laranja', 10));
  add('expense', 45, 899.9, 'Celular', 'Compras', onCard('roxo', 6));
  add('expense', 20, 480, 'Curso de inglês', 'Estudos', onCard('azul', 4));
  add('expense', 5, 129.9, 'Tênis', 'Compras', onCard('roxo'));
  add('refund', 3, 129.9, 'Tênis devolvido', 'Compras', onCard('roxo'));
  add('expense', 3, 650, 'Pneus', 'Transporte', onCard('roxo', 2));

  state.bills = [
    { id: 'internet', name: 'Internet', cents: 9990, dueDay: dayOf(now), category: 'Casa', method: 'auto' },
    { id: 'streaming', name: 'Streaming', cents: 3990, dueDay: dayOf(ago(4)), category: 'Assinaturas', method: 'card', cardId: 'roxo' },
    { id: 'academia', name: 'Academia', cents: 11000, dueDay: dayOf(c.addDays(now, 3)), category: 'Saúde', method: 'manual' },
  ].map((bill) => ({ ...bill, start: now.slice(0, 7), recurring: true, notify: true }));

  // Uma conta já confirmada por outra via, com justificativa.
  const streamingMonth = ago(4).slice(0, 7);
  state.bills[1].start = streamingMonth;
  add('expense', 4, 39.9, 'Streaming', 'Assinaturas', { billId: 'streaming', billMonth: streamingMonth, note: 'Cartão recusou, paguei por Pix' });

  // Faturas antigas pagas; a que vence logo foi paga só em parte.
  for (const { card: k, month, due, open } of c.openInvoices(state)) {
    if (due < now) state.paidInvoices[c.invoiceKey(k.id, month)] = [{ cents: open, date: due }];
  }
  const next = c.openInvoices(state).find((i) => i.card.id === 'roxo');
  if (next) state.paidInvoices[c.invoiceKey('roxo', next.month)] = [{ cents: Math.round(next.open / 3), date: ago(1) }];

  state.budgets = { Mercado: 80000, Alimentação: 30000, Lazer: 25000, Transporte: 7000 };
  state.goals = [
    { id: 'viagem', name: 'Viagem de férias', target: 500000, saved: 185000 },
    { id: 'reserva', name: 'Reserva de emergência', target: 1000000, saved: 620000 },
  ];
  return state;
}

if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(build()));
