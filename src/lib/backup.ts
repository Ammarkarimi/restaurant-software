// "Download all my data": everything the restaurant keeps in Billspoon, as CSV files (open in Excel)
// and one JSON file (a complete copy), in a ZIP. Passwords, sign-in keys and API secrets are left out.
import { strToU8, zipSync } from "fflate";
import { currentRestaurantId, prisma } from "./db";
import { csvText } from "./api";

/** The restaurant's tables, by file name. Kept in an order that reads well. */
const TABLES = [
  ["bills_and_orders", "order"],
  ["bill_items", "orderItem"],
  ["payments", "payment"],
  ["credit_notes", "creditNote"],
  ["bill_edits", "billEdit"],
  ["e_invoices", "eInvoice"],
  ["customers", "customer"],
  ["customer_account_entries", "customerTxn"],
  ["feedback", "feedback"],
  ["menu_categories", "menuCategory"],
  ["menu_dishes", "menuItem"],
  ["addon_groups", "addonGroup"],
  ["price_lists", "priceList"],
  ["offers", "offer"],
  ["tables", "diningTable"],
  ["reservations", "reservation"],
  ["waitlist", "waitlistEntry"],
  ["expenses", "expense"],
  ["day_closes", "dayClose"],
  ["stock_items", "stockItem"],
  ["stock_entries", "stockEntry"],
  ["recipes", "recipeLine"],
  ["suppliers", "supplier"],
  ["purchases", "purchase"],
  ["stock_transfers", "stockTransfer"],
  ["gift_cards", "giftCard"],
  ["gift_card_entries", "giftCardTxn"],
  ["banquet_halls", "banquetHall"],
  ["banquet_packages", "banquetPackage"],
  ["banquet_events", "banquetEvent"],
  ["banquet_payments", "banquetPayment"],
  ["employees", "employee"],
  ["salary_advances", "salaryAdvance"],
  ["payslips", "payslip"],
  ["attendance", "attendance"],
  ["campaigns", "campaign"],
  ["alerts", "alert"],
  ["upi_requests", "upiRequest"],
  ["staff", "staff"],
  ["activity_history", "activityLog"],
  ["settings", "restaurantSettings"],
] as const;

/** Never in a download. */
const SECRET = new Set([
  "passwordHash",
  "sessionVersion",
  "razorpayKeySecret",
  "razorpayWebhookSecret",
  "urbanpiperApiKey",
  "aggregatorToken",
  "einvoiceClientSecret",
  "einvoicePassword",
  "einvoiceToken",
  "einvoiceSek",
  "einvoiceTokenExpiry",
]);

type Row = Record<string, unknown>;

function clean(row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) if (!SECRET.has(k)) out[k] = v instanceof Date ? v.toISOString() : v;
  return out;
}

function toCsv(rows: Row[]) {
  if (!rows.length) return "";
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return csvText([cols, ...rows.map((r) => cols.map((c) => (r[c] === null || r[c] === undefined ? null : typeof r[c] === "object" ? JSON.stringify(r[c]) : (r[c] as string | number))))]);
}

const README = (name: string, when: string, counts: Array<[string, number]>) => `Billspoon — all data of ${name}
Downloaded ${when}

csv/        One file per kind of record. Open them in Excel or Google Sheets.
            Money is in rupees; dates and times are in UTC (ISO format).
            Text fields that hold lists (dishes on a bill, portions, add-ons) are JSON.
billspoon-backup.json
            The same data in one file: a complete copy to keep safe.

Left out on purpose: passwords, sign-in keys and API secrets (Razorpay, UrbanPiper, e-invoice).

Records in this download:
${counts.map(([f, n]) => `  ${f.padEnd(26)} ${n}`).join("\n")}
`;

/** Builds the ZIP. Returns its bytes and a file name. */
export async function buildBackup(timezone: string) {
  const restaurantId = currentRestaurantId();
  const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { id: true, name: true, slug: true, city: true, status: true, createdAt: true } });
  const files: Record<string, Uint8Array> = {};
  const all: Record<string, Row[]> = { restaurant: [clean(restaurant as Row)] };
  const counts: Array<[string, number]> = [];
  for (const [file, model] of TABLES) {
    const delegate = (prisma as unknown as Record<string, { findMany: (a: object) => Promise<Row[]> }>)[model];
    const rows = (await delegate.findMany({})).map(clean);
    all[file] = rows;
    counts.push([file, rows.length]);
    if (rows.length) files[`csv/${file}.csv`] = strToU8(toCsv(rows));
  }
  const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: timezone }).format(new Date());
  files["README.txt"] = strToU8(README(restaurant.name, when, counts));
  files["billspoon-backup.json"] = strToU8(JSON.stringify({ format: "billspoon-backup-1", exportedAt: new Date().toISOString(), data: all }));
  const day = new Date().toISOString().slice(0, 10);
  const slug = (restaurant.slug || "restaurant").replace(/[^a-z0-9-]/gi, "");
  return { zip: zipSync(files, { level: 6 }), fileName: `billspoon-${slug}-${day}.zip`, counts };
}
