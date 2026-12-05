// Bill maths for a restaurant order. One function used by the POS screen, the
// printed bill and the server, so the three can never disagree.
//
// For each line:
//   gross        = unit price × quantity (the menu price)
//   afterDisc    = gross − its share of the bill discount
//   base         = afterDisc, or afterDisc without tax when the price includes tax
//                  (all menu prices, or just this dish: a fixed-price thali)
//   service      = base × service charge %
//   taxable      = base + service             (service charge is taxed like the food)
//   tax          = taxable × the item's tax rate
// Packing and delivery charges are added after that: no discount or service charge
// on them, taxed at their own rate (the food rate in India).
// Grand total = Σ (taxable + tax), then rounded to the nearest whole amount if asked.
//
// A dish can carry VAT instead of GST (liquor in a bar: alcohol is outside GST, the state charges
// VAT on it). Its tax is kept on its own "VAT @x%" line and left out of the GST returns.

export interface BillLineInput {
  price: number;
  quantity: number;
  taxRate: number;
  /** This dish's price already includes tax, even when the rest of the menu adds tax on top. */
  taxIncluded?: boolean;
  /** "vat" for liquor (state VAT, outside GST); anything else is GST / the restaurant's tax. */
  taxKind?: string | null;
}

export interface BillRules {
  taxMode: string; // gst, simple, none
  pricesIncludeTax: boolean;
  serviceChargePercent: number;
  roundOff: boolean;
}

export interface BillDiscount {
  type: string; // percent, amount
  value: number;
  /** Most a percent discount may take off (an offer's "up to ₹100"). */
  max?: number | null;
}

/** A charge on the whole order, like packing or delivery. */
export interface BillCharge {
  name: string;
  amount: number;
  taxRate: number;
}

export interface BillExtras {
  charges?: BillCharge[];
  /** Loyalty points used to pay, taken off like a discount. */
  pointsDiscount?: number;
}

export interface TaxLine {
  /** Set to "vat" for liquor VAT; missing for GST / the restaurant's own tax. */
  kind?: "vat";
  rate: number;
  taxable: number;
  tax: number;
  /** The part of `tax` already inside the prices (dishes priced with tax); the rest is added on top. */
  included: number;
}

export interface BillTotals {
  /** Sum of menu prices × quantity. */
  itemsTotal: number;
  /** Everything taken off the items: the discount plus loyalty points used. */
  discount: number;
  /** The part of `discount` paid with loyalty points. */
  pointsDiscount: number;
  /** Service charge before tax. */
  serviceCharge: number;
  /** Tax on the service charge (part of `tax`). */
  serviceChargeTax: number;
  /** Packing, delivery… as entered (they include tax when menu prices include tax). */
  charges: Array<{ name: string; amount: number }>;
  chargesTotal: number;
  /** Tax already inside the prices; `tax - includedTax` is added on top of the items. */
  includedTax: number;
  /** Amount tax is calculated on (food after discount, without tax, plus service charge and charges). */
  taxable: number;
  tax: number;
  /** Tax grouped by rate, for the GST summary. Empty when there is no tax. */
  taxLines: TaxLine[];
  /** Before rounding. */
  exactTotal: number;
  roundOff: number;
  total: number;
  itemCount: number;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function discountAmount(itemsTotal: number, discount: BillDiscount | null | undefined): number {
  if (!discount || !(discount.value > 0) || itemsTotal <= 0) return 0;
  let amount = discount.type === "amount" ? discount.value : (itemsTotal * Math.min(discount.value, 100)) / 100;
  if (discount.type !== "amount" && discount.max && discount.max > 0) amount = Math.min(amount, discount.max);
  return round2(Math.min(amount, itemsTotal));
}

export function calculateBill(lines: BillLineInput[], rules: BillRules, discount?: BillDiscount | null, extras: BillExtras = {}): BillTotals {
  const items = lines.filter((l) => l.quantity > 0);
  const itemsTotal = round2(items.reduce((sum, l) => sum + l.price * l.quantity, 0));
  const manual = discountAmount(itemsTotal, discount);
  const points = round2(Math.min(Math.max(0, extras.pointsDiscount || 0), itemsTotal - manual));
  const discount$ = round2(manual + points);
  const discountShare = itemsTotal > 0 ? discount$ / itemsTotal : 0;
  const taxed = rules.taxMode !== "none";
  const sc = Math.max(0, rules.serviceChargePercent || 0) / 100;

  let serviceCharge = 0;
  let serviceChargeTax = 0;
  let foodBase = 0;
  const byRate = new Map<string, TaxLine>();
  const lineFor = (rate: number, vat: boolean) => {
    const key = `${vat ? "vat" : "tax"}:${rate}`;
    let t = byRate.get(key);
    if (!t) byRate.set(key, (t = { ...(vat && { kind: "vat" as const }), rate, taxable: 0, tax: 0, included: 0 }));
    return t;
  };

  for (const l of items) {
    const rate = taxed ? Math.max(0, l.taxRate || 0) : 0;
    const afterDisc = l.price * l.quantity * (1 - discountShare);
    const included = rules.pricesIncludeTax || Boolean(l.taxIncluded);
    const base = included ? afterDisc / (1 + rate / 100) : afterDisc;
    const service = base * sc;
    const taxable = base + service;
    const tax = (taxable * rate) / 100;
    foodBase += base;
    serviceCharge += service;
    serviceChargeTax += (service * rate) / 100;
    if (taxed && rate > 0) {
      const t = lineFor(rate, l.taxKind === "vat");
      t.taxable += taxable;
      t.tax += tax;
      // Service charge is added on top, so the tax on it is never inside the price.
      if (included) t.included += (base * rate) / 100;
    }
  }

  const charges = (extras.charges ?? []).filter((c) => c.amount > 0);
  let chargesBase = 0;
  for (const c of charges) {
    const rate = taxed ? Math.max(0, c.taxRate || 0) : 0;
    const base = rules.pricesIncludeTax ? c.amount / (1 + rate / 100) : c.amount;
    chargesBase += base;
    if (taxed && rate > 0) {
      const t = lineFor(rate, false);
      t.taxable += base;
      t.tax += (base * rate) / 100;
      if (rules.pricesIncludeTax) t.included += (base * rate) / 100;
    }
  }

  // GST lines first (by rate), then VAT lines.
  const taxLines: TaxLine[] = [...byRate.values()]
    .sort((a, b) => (a.kind === b.kind ? a.rate - b.rate : a.kind ? 1 : -1))
    .map((t) => ({ ...(t.kind && { kind: t.kind }), rate: t.rate, taxable: round2(t.taxable), tax: round2(t.tax), included: Math.min(round2(t.tax), round2(t.included)) }));
  const tax = round2(taxLines.reduce((sum, t) => sum + t.tax, 0));
  const includedTax = round2(taxLines.reduce((sum, t) => sum + t.included, 0));
  serviceCharge = round2(serviceCharge);
  const taxable = round2(foodBase + serviceCharge + chargesBase);
  const exactTotal = round2(taxable + tax);
  const total = rules.roundOff ? Math.round(exactTotal) : exactTotal;

  return {
    itemsTotal,
    discount: discount$,
    pointsDiscount: points,
    charges: charges.map((c) => ({ name: c.name, amount: round2(c.amount) })),
    chargesTotal: round2(charges.reduce((sum, c) => sum + c.amount, 0)),
    serviceCharge,
    serviceChargeTax: round2(serviceChargeTax),
    taxable,
    tax,
    includedTax,
    taxLines,
    exactTotal,
    roundOff: round2(total - exactTotal),
    total,
    itemCount: items.reduce((sum, l) => sum + l.quantity, 0),
  };
}

/**
 * "CGST @2.5%" / "SGST @2.5%" for GST, or one line with the tax name. Liquor VAT is always one "VAT @20%" line.
 * `part`: "added" = tax added on top of the prices, "included" = tax already inside them.
 */
export function taxRowsFor(totals: BillTotals, taxMode: string, taxName = "Tax", part: "all" | "added" | "included" = "all"): Array<{ label: string; amount: number }> {
  if (taxMode === "none") return [];
  const fmt = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0+$/, "")}%`;
  const lines = totals.taxLines
    .map((t) => {
      const included = t.included ?? 0;
      const tax = part === "all" ? t.tax : part === "included" ? included : round2(t.tax - included);
      return { rate: t.rate, tax, all: t.tax, vat: t.kind === "vat" };
    })
    // Keep a rate with nothing on it only when it was asked for in full.
    .filter((t) => t.tax > 0 || (part === "all" && t.all >= 0) || (part === "added" && t.all === 0));
  if (taxMode === "gst") {
    return lines.flatMap((t) => {
      if (t.vat) return [{ label: `VAT @${fmt(t.rate)}`, amount: t.tax }];
      const half = round2(t.tax / 2);
      return [
        { label: `CGST @${fmt(t.rate / 2)}`, amount: half },
        { label: `SGST @${fmt(t.rate / 2)}`, amount: round2(t.tax - half) },
      ];
    });
  }
  return lines.map((t) => ({ label: `${t.vat ? "VAT" : taxName} @${fmt(t.rate)}`, amount: t.tax }));
}

export function paidAmount(payments: Array<{ amount: number }>) {
  return round2(payments.reduce((sum, p) => sum + p.amount, 0));
}

/** Only the GST part of a bill's tax lines (liquor VAT left out), for GST returns. */
export function gstLines<T extends { kind?: string }>(lines: T[]): T[] {
  return lines.filter((l) => l.kind !== "vat");
}

