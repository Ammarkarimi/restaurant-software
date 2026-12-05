// E-invoices for a bill: the bill itself (INV) when it went to a registered business, and its credit
// notes (CRN). Builds the IRP JSON, registers it through the API when the restaurant has one, or records
// the IRN the owner got from the e-invoice portal.
import { prisma } from "./db";
import { fail } from "./api";
import { getSettings, type SettingsRecord } from "./settings";
import { loadOrder, totalsOf } from "./orders";
import { buildEInvoice, einvoiceProblems, GSTIN_RE, type EInvoiceDoc, type EInvoiceParty } from "./einvoice";
import { cancelIrn, generateIrn, IrpError, signIn, type Session } from "./einvoice-api";

export interface Buyer {
  legalName: string;
  address: string;
  city: string;
  pin: string;
}

export function sellerOf(s: SettingsRecord): EInvoiceParty {
  return { gstin: (s.gstin ?? "").toUpperCase(), legalName: s.legalName || s.restaurantName, tradeName: s.restaurantName, address: s.address ?? "", city: s.city ?? "", pin: s.pincode ?? "", phone: s.phone, email: s.email };
}

/** The bill and its credit notes that need e-invoices, with what the owner has recorded so far. */
export async function einvoiceDocs(orderId: string) {
  const settings = await getSettings();
  const order = await loadOrder(orderId);
  const gstin = (order.customerGstin ?? "").trim().toUpperCase();
  if (!GSTIN_RE.test(gstin) || order.status !== "settled" || !order.billNumber || !order.businessDate) return { settings, order, docs: [] };
  const notes = await prisma.creditNote.findMany({ where: { orderId }, orderBy: { number: "asc" } });
  const records = await prisma.eInvoice.findMany({ where: { OR: [{ orderId }, { creditNoteId: { in: notes.map((n) => n.id) } }] } });
  const t = totalsOf(order);
  const billDoc: EInvoiceDoc = { type: "INV", number: order.billNumber, date: order.businessDate, taxable: t.taxable, total: t.total, taxLines: t.taxLines };
  const docs: Array<{ doc: EInvoiceDoc; creditNoteId: string | null; record: (typeof records)[number] | null }> = [
    { doc: billDoc, creditNoteId: null, record: records.find((r) => r.docType === "INV" && r.docNumber === order.billNumber) ?? null },
    ...notes.map((n) => ({
      doc: { type: "CRN" as const, number: n.noteNumber, date: n.businessDate, taxable: n.taxable, total: n.total, taxLines: JSON.parse(n.taxLines), bill: { number: order.billNumber!, date: order.businessDate! } },
      creditNoteId: n.id,
      record: records.find((r) => r.docType === "CRN" && r.docNumber === n.noteNumber) ?? null,
    })),
  ];
  return { settings, order, docs };
}

/** The customer's e-invoice details: what was saved for the bill, else what the order knows. */
export function buyerOf(order: { customerName: string | null; customerAddress: string | null }, saved: string | null | undefined): Buyer {
  const b = JSON.parse(saved || "{}") as Partial<Buyer>;
  const address = b.address ?? order.customerAddress ?? "";
  return { legalName: b.legalName ?? order.customerName ?? "", address, city: b.city ?? "", pin: b.pin ?? address.match(/\b\d{6}\b/)?.[0] ?? "" };
}

export function payloadFor(settings: SettingsRecord, gstin: string, buyer: Buyer, doc: EInvoiceDoc) {
  const seller = sellerOf(settings);
  const party: EInvoiceParty = { gstin, legalName: buyer.legalName, address: buyer.address, city: buyer.city, pin: buyer.pin };
  const problems = einvoiceProblems(seller, party, doc);
  return { problems, json: problems.length ? null : buildEInvoice(doc, seller, party, { sacCode: settings.sacCode }) };
}

/** A saved IRP sign-in, or a fresh one (kept on the settings until it expires). */
async function session(settings: SettingsRecord): Promise<Session> {
  if (settings.einvoiceToken && settings.einvoiceSek && settings.einvoiceTokenExpiry && settings.einvoiceTokenExpiry > new Date()) {
    return { token: settings.einvoiceToken, sek: settings.einvoiceSek, expiry: settings.einvoiceTokenExpiry };
  }
  const s = await signIn(settings);
  await prisma.restaurantSettings.update({ where: { restaurantId: settings.restaurantId }, data: { einvoiceToken: s.token, einvoiceSek: s.sek, einvoiceTokenExpiry: s.expiry } });
  return s;
}

type DocKey = { docType: "INV" | "CRN"; docNumber: string };

async function upsertRecord(orderId: string, entry: Awaited<ReturnType<typeof einvoiceDocs>>["docs"][number], data: Record<string, unknown>) {
  const restaurantId = (await getSettings()).restaurantId;
  return prisma.eInvoice.upsert({
    where: { restaurantId_docType_docNumber: { restaurantId, docType: entry.doc.type, docNumber: entry.doc.number } },
    create: { restaurantId, docType: entry.doc.type, docNumber: entry.doc.number, docDate: entry.doc.date, orderId: entry.creditNoteId ? null : orderId, creditNoteId: entry.creditNoteId, ...data },
    update: data,
  });
}

function pick(docs: Awaited<ReturnType<typeof einvoiceDocs>>["docs"], key: DocKey) {
  const entry = docs.find((d) => d.doc.type === key.docType && d.doc.number === key.docNumber);
  if (!entry) fail("This document does not need an e-invoice", 404);
  return entry;
}

/** Saves the customer's details for all of the bill's e-invoices. */
export async function saveBuyer(orderId: string, buyer: Buyer) {
  const { docs } = await einvoiceDocs(orderId);
  if (!docs.length) fail("Only paid bills to a customer with a GSTIN get an e-invoice.");
  for (const d of docs) if (d.record?.status !== "generated") await upsertRecord(orderId, d, { buyer: JSON.stringify(buyer) });
}

/** Registers one document on the IRP through the API. */
export async function generateViaApi(orderId: string, key: DocKey) {
  const { settings, order, docs } = await einvoiceDocs(orderId);
  if (!settings.einvoiceEnabled || settings.einvoiceMode !== "api") fail("Switch on e-invoicing through the API in Settings first.");
  const entry = pick(docs, key);
  if (entry.record?.status === "generated") return entry.record;
  // The customer's details: this document's, else any other of the bill's documents (all share them).
  const saved = (d?: { record: { buyer: string } | null }) => (d?.record?.buyer && d.record.buyer !== "{}" ? d.record.buyer : null);
  const buyer = buyerOf(order, saved(entry) ?? docs.map(saved).find(Boolean) ?? null);
  const { problems, json } = payloadFor(settings, order.customerGstin!.trim().toUpperCase(), buyer, entry.doc);
  if (!json) fail(`Fill in first: ${problems.join("; ")}`);
  try {
    const answer = await generateIrn(settings, await session(settings), json);
    return upsertRecord(orderId, entry, { status: "generated", irn: answer.Irn, ackNo: answer.AckNo, ackDate: answer.AckDt, signedQr: answer.SignedQRCode, error: null, buyer: JSON.stringify(buyer) });
  } catch (e) {
    if (e instanceof IrpError) {
      // A sign-in that the IRP no longer accepts: forget it, so the next try signs in again.
      if (e.codes.some((c) => ["1005", "1004", "1007"].includes(c))) await prisma.restaurantSettings.update({ where: { restaurantId: settings.restaurantId }, data: { einvoiceToken: null, einvoiceSek: null, einvoiceTokenExpiry: null } });
      await upsertRecord(orderId, entry, { status: "failed", error: e.message, buyer: JSON.stringify(buyer) });
      fail(e.message);
    }
    throw e;
  }
}

/** Records an IRN made on the e-invoice portal (typed in, or read from the portal's file). */
export async function recordIrn(orderId: string, key: DocKey, r: { irn: string; ackNo?: string | null; ackDate?: string | null; signedQr?: string | null }) {
  const { docs } = await einvoiceDocs(orderId);
  const entry = pick(docs, key);
  if (!/^[0-9a-f]{64}$/i.test(r.irn.trim())) fail("An IRN is 64 letters and digits (0–9, a–f).");
  return upsertRecord(orderId, entry, { status: "generated", irn: r.irn.trim().toLowerCase(), ackNo: r.ackNo || null, ackDate: r.ackDate || null, signedQr: r.signedQr || null, error: null, cancelledAt: null, cancelReason: null });
}

/** Cancels an IRN: on the IRP through the API, or just marked here after cancelling on the portal. */
export async function cancelEInvoice(orderId: string, key: DocKey, reason: string) {
  const { settings, docs } = await einvoiceDocs(orderId);
  const entry = pick(docs, key);
  if (entry.record?.status !== "generated" || !entry.record.irn) fail("This document has no IRN to cancel.");
  if (settings.einvoiceEnabled && settings.einvoiceMode === "api") {
    try {
      await cancelIrn(settings, await session(settings), entry.record.irn, "2", reason);
    } catch (e) {
      if (e instanceof IrpError) fail(e.message);
      throw e;
    }
  }
  return upsertRecord(orderId, entry, { status: "cancelled", cancelledAt: new Date(), cancelReason: reason });
}

/** The e-invoice details to print on a bill or credit note (only while the IRN is in force). */
export async function printedIrn(where: { orderId: string } | { creditNoteId: string }) {
  const r = await prisma.eInvoice.findFirst({ where: { ...where, status: "generated" } });
  return r?.irn ? { irn: r.irn, ackNo: r.ackNo, ackDate: r.ackDate, signedQr: r.signedQr } : null;
}
