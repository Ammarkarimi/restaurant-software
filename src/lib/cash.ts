import { prisma } from "./db";
import { round2 } from "./billing";
import { ACTIVE_STATUSES } from "./orders";

export const EXPENSE_CATEGORIES = [
  "Vegetables & fruit",
  "Groceries",
  "Meat & fish",
  "Dairy",
  "Gas / fuel",
  "Staff salary / advance",
  "Rent",
  "Electricity & water",
  "Repairs",
  "Cleaning",
  "Packaging",
  "Marketing",
  "Supplier payment",
  "Other",
];

export const EXPENSE_METHODS = ["cash", "upi", "card", "bank"] as const;

export interface DaySummaryJson {
  payments: Array<{ method: string; amount: number; count: number }>;
  /** Money received against customer accounts (dues paid, wallet top-ups), by method. */
  received?: Array<{ method: string; amount: number; count: number }>;
  /** Banquet advances and payments (refunds negative), by method. */
  banquet?: Array<{ method: string; amount: number; count: number }>;
  /** Gift cards sold, by how the buyer paid. Not sales: the sale is when a card pays a bill. */
  giftCards?: Array<{ method: string; amount: number; count: number }>;
  expenses: Array<{ category: string; amount: number }>;
  discount: number;
  tax: number;
  cancelled: number;
}

/** What happened on one business day: sales by payment mode, expenses, and the cash that should be in the drawer. */
export async function daySummary(date: string) {
  const [orders, cancelled, expenses, running, close, previous, receipts, banquetPayments, giftSold, credits] = await Promise.all([
    prisma.order.findMany({ where: { status: "settled", businessDate: date }, select: { total: true, guests: true, discountAmount: true, subtotal: true, taxAmount: true, complimentary: true, payments: true } }),
    prisma.order.count({ where: { status: "cancelled", businessDate: date } }),
    prisma.expense.findMany({ where: { date }, orderBy: { createdAt: "asc" } }),
    prisma.order.count({ where: { status: { in: ACTIVE_STATUSES } } }),
    prisma.dayClose.findFirst({ where: { date } }),
    prisma.dayClose.findFirst({ where: { date: { lt: date } }, orderBy: { date: "desc" } }),
    prisma.customerTxn.findMany({ where: { date, type: "received" }, select: { method: true, amount: true } }),
    prisma.banquetPayment.findMany({ where: { date }, select: { method: true, amount: true } }),
    prisma.giftCard.findMany({ where: { soldOn: date }, select: { soldMethod: true, amount: true } }),
    prisma.creditNote.findMany({ where: { businessDate: date }, select: { noteNumber: true, billNumber: true, refundMethod: true, total: true } }),
  ]);
  // Money given back on credit notes made today (cash ones come out of the drawer).
  const refunds = new Map<string, { method: string; amount: number; count: number }>();
  for (const c of credits) {
    const m = refunds.get(c.refundMethod) ?? { method: c.refundMethod, amount: 0, count: 0 };
    m.amount += c.total;
    m.count += 1;
    refunds.set(c.refundMethod, m);
  }
  const cashRefunds = round2(refunds.get("cash")?.amount ?? 0);
  const giftCards = new Map<string, { method: string; amount: number; count: number }>();
  for (const g of giftSold) {
    const m = giftCards.get(g.soldMethod) ?? { method: g.soldMethod, amount: 0, count: 0 };
    m.amount += g.amount;
    m.count += 1;
    giftCards.set(g.soldMethod, m);
  }
  const cashGiftCards = round2(giftCards.get("cash")?.amount ?? 0);
  const banquet = new Map<string, { method: string; amount: number; count: number }>();
  for (const p of banquetPayments) {
    const m = banquet.get(p.method) ?? { method: p.method, amount: 0, count: 0 };
    m.amount += p.amount;
    m.count += 1;
    banquet.set(p.method, m);
  }
  const cashBanquet = round2(banquet.get("cash")?.amount ?? 0);

  const byMethod = new Map<string, { method: string; amount: number; count: number }>();
  for (const o of orders) {
    for (const p of o.payments) {
      const m = byMethod.get(p.method) ?? { method: p.method, amount: 0, count: 0 };
      m.amount += p.amount;
      m.count += 1;
      byMethod.set(p.method, m);
    }
  }
  const received = new Map<string, { method: string; amount: number; count: number }>();
  for (const r of receipts) {
    const m = received.get(r.method ?? "cash") ?? { method: r.method ?? "cash", amount: 0, count: 0 };
    m.amount += r.amount;
    m.count += 1;
    received.set(m.method, m);
  }
  const byCategory = new Map<string, number>();
  for (const e of expenses) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amount);

  const sales = round2(orders.reduce((s, o) => s + o.total, 0));
  const cashSales = round2(byMethod.get("cash")?.amount ?? 0);
  const cashExpenses = round2(expenses.filter((e) => e.method === "cash").reduce((s, e) => s + e.amount, 0));
  const cashReceived = round2(received.get("cash")?.amount ?? 0);
  const openingCash = close ? close.openingCash : (previous?.cashLeft ?? 0);

  return {
    date,
    bills: orders.length,
    guests: orders.reduce((s, o) => s + o.guests, 0),
    sales,
    // Complimentary bills are counted apart from discounts.
    discount: round2(orders.filter((o) => !o.complimentary).reduce((s, o) => s + o.discountAmount, 0)),
    complimentary: { count: orders.filter((o) => o.complimentary).length, value: round2(orders.filter((o) => o.complimentary).reduce((s, o) => s + o.subtotal, 0)) },
    tax: round2(orders.reduce((s, o) => s + o.taxAmount, 0)),
    cancelled,
    payments: [...byMethod.values()].map((m) => ({ ...m, amount: round2(m.amount) })).sort((a, b) => b.amount - a.amount),
    expenses,
    expensesTotal: round2(expenses.reduce((s, e) => s + e.amount, 0)),
    expensesByCategory: [...byCategory.entries()].map(([category, amount]) => ({ category, amount: round2(amount) })).sort((a, b) => b.amount - a.amount),
    received: [...received.values()].map((m) => ({ ...m, amount: round2(m.amount) })).sort((a, b) => b.amount - a.amount),
    cashReceived,
    banquet: [...banquet.values()].map((m) => ({ ...m, amount: round2(m.amount) })).sort((a, b) => b.amount - a.amount),
    cashBanquet,
    giftCards: [...giftCards.values()].map((m) => ({ ...m, amount: round2(m.amount) })).sort((a, b) => b.amount - a.amount),
    cashGiftCards,
    refunds: [...refunds.values()].map((m) => ({ ...m, amount: round2(m.amount) })).sort((a, b) => b.amount - a.amount),
    refundsTotal: round2(credits.reduce((s, c) => s + c.total, 0)),
    cashRefunds,
    cashSales,
    cashExpenses,
    openingCash,
    expectedCash: round2(openingCash + cashSales + cashReceived + cashBanquet + cashGiftCards - cashExpenses - cashRefunds),
    runningOrders: running,
    close,
    previousClose: previous ? { date: previous.date, cashLeft: previous.cashLeft } : null,
  };
}

export type DaySummary = Awaited<ReturnType<typeof daySummary>>;
