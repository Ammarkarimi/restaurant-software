// Credit notes: money given back on a paid bill without changing the bill (the GST way to correct
// a bill after it was issued). Pure maths, shared by the server and the order screen's preview.
import { calculateBill, round2, type BillRules, type BillTotals, type TaxLine } from "./billing";

export type CreditKind = "dishes" | "full" | "amount";

export const REFUND_METHODS = ["cash", "upi", "card", "other", "account"] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];

export interface CreditLineIn {
  itemId: string;
  name: string;
  variant: string | null;
  price: number;
  quantity: number;
  taxRate: number;
  taxIncluded?: boolean;
  taxKind?: string | null;
}

export interface CreditAmounts {
  taxable: number;
  tax: number;
  taxLines: TaxLine[];
  roundOff: number;
  total: number;
}

/** The whole bill: the same amounts as the bill itself. */
export function fullCredit(bill: BillTotals): CreditAmounts {
  return { taxable: bill.taxable, tax: bill.tax, taxLines: bill.taxLines, roundOff: bill.roundOff, total: bill.total };
}

/**
 * Some dishes back: worked out like the bill did — with the bill's own tax rules, service charge and
 * the same share of its discount — but without packing / delivery charges.
 */
export function dishesCredit(lines: CreditLineIn[], rules: BillRules, bill: BillTotals): CreditAmounts {
  const share = bill.itemsTotal > 0 ? bill.discount / bill.itemsTotal : 0;
  const t = calculateBill(lines, rules, share > 0 ? { type: "percent", value: share * 100 } : null);
  return { taxable: t.taxable, tax: t.tax, taxLines: t.taxLines, roundOff: t.roundOff, total: t.total };
}

/** An amount back (e.g. ₹100 for a late order): its tax is the bill's tax, in proportion. */
export function amountCredit(amount: number, bill: BillTotals): CreditAmounts {
  const total = round2(amount);
  const scale = bill.total > 0 ? total / bill.total : 0;
  const taxLines = bill.taxLines.map((l) => ({ ...l, taxable: round2(l.taxable * scale), tax: round2(l.tax * scale), included: round2((l.included ?? 0) * scale) }));
  const tax = round2(taxLines.reduce((s, l) => s + l.tax, 0));
  return { taxable: round2(total - tax), tax, taxLines, roundOff: 0, total };
}

/** How many of each dish were already given back on earlier credit notes of the bill. */
export function creditedQuantities(notes: Array<{ lines: string }>): Map<string, number> {
  const done = new Map<string, number>();
  for (const n of notes) {
    for (const l of JSON.parse(n.lines || "[]") as Array<{ itemId?: string; quantity: number }>) {
      if (l.itemId) done.set(l.itemId, (done.get(l.itemId) ?? 0) + l.quantity);
    }
  }
  return done;
}
