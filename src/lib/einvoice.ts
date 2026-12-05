// GST e-invoicing (IRN): the JSON the Invoice Registration Portal (IRP) takes — schema "INV-01"
// version 1.1 — for a bill to a registered business (INV) or a credit note to one (CRN), and reading
// back what the IRP returns. Pure functions, so they are tested.
//
// A restaurant sells a service (SAC 996331 and the like) in its own state: tax is CGST + SGST and the
// place of supply is the restaurant's state, whatever the buyer's state. Each tax rate of the bill is
// one service line, so the e-invoice adds up to exactly the bill. Liquor (state VAT, outside GST) is
// a line with GST 0% and its VAT as "other charges".

export interface EInvoiceParty {
  gstin: string;
  legalName: string;
  tradeName?: string | null;
  address: string;
  city: string;
  pin: string;
  phone?: string | null;
  email?: string | null;
}

export interface EInvoiceDoc {
  type: "INV" | "CRN";
  number: string;
  date: string; // YYYY-MM-DD
  taxable: number;
  total: number;
  taxLines: Array<{ kind?: string; rate: number; taxable: number; tax: number }>;
  /** A credit note: the bill it belongs to. */
  bill?: { number: string; date: string } | null;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const STATE_RE = /^\d{2}/;
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** "2026-12-05" → "05/12/2026", the IRP's date style. */
export function irpDate(key: string) {
  const [y, m, d] = key.split("-");
  return `${d}/${m}/${y}`;
}

/** What is missing before an e-invoice can be made (shown to the owner in plain words). */
export function einvoiceProblems(seller: Partial<EInvoiceParty>, buyer: Partial<EInvoiceParty>, doc: EInvoiceDoc): string[] {
  const p: string[] = [];
  if (!GSTIN_RE.test((seller.gstin ?? "").toUpperCase())) p.push("The restaurant's GSTIN (Settings → Restaurant)");
  if (!seller.legalName?.trim()) p.push("The restaurant's legal name (Settings → Restaurant)");
  if (!seller.address?.trim() || seller.address.trim().length < 3) p.push("The restaurant's address (Settings → Restaurant)");
  if (!/^\d{6}$/.test(seller.pin ?? "")) p.push("The restaurant's 6-digit PIN code (Settings → Restaurant)");
  if (!GSTIN_RE.test((buyer.gstin ?? "").toUpperCase())) p.push("The customer's GSTIN");
  if (!buyer.legalName?.trim() || buyer.legalName.trim().length < 3) p.push("The customer's legal name");
  if (!buyer.address?.trim() || buyer.address.trim().length < 3) p.push("The customer's address");
  if (!buyer.city?.trim() || buyer.city.trim().length < 3) p.push("The customer's city");
  if (!/^\d{6}$/.test(buyer.pin ?? "")) p.push("The customer's 6-digit PIN code");
  if (!(doc.total > 0)) p.push("A total above zero");
  if (doc.type === "CRN" && !doc.bill) p.push("The bill the credit note belongs to");
  return p;
}

const cut = (s: string | null | undefined, n: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** The e-invoice JSON for one document (schema version 1.1). */
export function buildEInvoice(doc: EInvoiceDoc, seller: EInvoiceParty, buyer: EInvoiceParty, opts: { sacCode: string }) {
  const sellerState = seller.gstin.slice(0, 2);
  const items: Array<Record<string, unknown>> = [];
  let sl = 0;
  const add = (desc: string, hsn: string, assAmt: number, gstRate: number, gst: number, other: number) => {
    sl += 1;
    const cgst = r2(gst / 2);
    const sgst = r2(gst - cgst);
    items.push({
      SlNo: String(sl),
      PrdDesc: desc,
      IsServc: "Y",
      HsnCd: hsn,
      Qty: 1,
      Unit: "OTH",
      UnitPrice: r2(assAmt),
      TotAmt: r2(assAmt),
      Discount: 0,
      AssAmt: r2(assAmt),
      GstRt: gstRate,
      IgstAmt: 0,
      CgstAmt: cgst,
      SgstAmt: sgst,
      CesRt: 0,
      CesAmt: 0,
      CesNonAdvlAmt: 0,
      StateCesRt: 0,
      StateCesAmt: 0,
      StateCesNonAdvlAmt: 0,
      OthChrg: r2(other),
      TotItemVal: r2(assAmt + cgst + sgst + other),
    });
  };
  for (const l of doc.taxLines) {
    if (l.kind === "vat") add(`Liquor (state VAT ${l.rate}%, outside GST)`, "22089099", l.taxable, 0, 0, l.tax);
    else add(`Restaurant service (GST ${l.rate}%)`, opts.sacCode, l.taxable, l.rate, l.tax, 0);
  }
  // Anything on the bill without a tax line (a zero-rated item) is one more line at 0%.
  const covered = doc.taxLines.reduce((s, l) => s + l.taxable, 0);
  if (doc.taxable - covered > 0.009) add("Restaurant service (no GST)", opts.sacCode, doc.taxable - covered, 0, 0, 0);

  const assVal = r2(items.reduce((s, i) => s + (i.AssAmt as number), 0));
  const cgstVal = r2(items.reduce((s, i) => s + (i.CgstAmt as number), 0));
  const sgstVal = r2(items.reduce((s, i) => s + (i.SgstAmt as number), 0));
  const othChrg = r2(items.reduce((s, i) => s + (i.OthChrg as number), 0));
  const rounding = r2(doc.total - (assVal + cgstVal + sgstVal + othChrg));

  return {
    Version: "1.1",
    TranDtls: { TaxSch: "GST", SupTyp: "B2B", RegRev: "N", EcmGstin: null, IgstOnIntra: "N" },
    DocDtls: { Typ: doc.type, No: cut(doc.number, 16), Dt: irpDate(doc.date) },
    SellerDtls: {
      Gstin: seller.gstin.toUpperCase(),
      LglNm: cut(seller.legalName, 100),
      ...(seller.tradeName ? { TrdNm: cut(seller.tradeName, 100) } : {}),
      Addr1: cut(seller.address, 100),
      Loc: cut(seller.city || seller.address, 50),
      Pin: Number(seller.pin),
      Stcd: sellerState,
      ...(seller.phone ? { Ph: cut(seller.phone.replace(/\D/g, ""), 12) } : {}),
      ...(seller.email ? { Em: cut(seller.email, 100) } : {}),
    },
    BuyerDtls: {
      Gstin: buyer.gstin.toUpperCase(),
      LglNm: cut(buyer.legalName, 100),
      // Restaurant service is supplied where the restaurant is.
      Pos: sellerState,
      Addr1: cut(buyer.address, 100),
      Loc: cut(buyer.city, 50),
      Pin: Number(buyer.pin),
      Stcd: buyer.gstin.slice(0, 2),
    },
    ...(doc.type === "CRN" && doc.bill ? { RefDtls: { PrecDocDtls: [{ InvNo: cut(doc.bill.number, 16), InvDt: irpDate(doc.bill.date) }] } } : {}),
    ItemList: items,
    ValDtls: { AssVal: assVal, CgstVal: cgstVal, SgstVal: sgstVal, IgstVal: 0, CesVal: 0, StCesVal: 0, Discount: 0, OthChrg: 0, RndOffAmt: rounding, TotInvVal: r2(doc.total) },
  };
}

export type EInvoiceJson = ReturnType<typeof buildEInvoice>;

/** The payload of a JWT (the IRP's signed QR code / signed invoice), without checking its signature. */
export function jwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const p = JSON.parse(json) as Record<string, unknown>;
    // The QR code's data sits in "data" as a JSON string.
    return typeof p.data === "string" ? (JSON.parse(p.data) as Record<string, unknown>) : p;
  } catch {
    return null;
  }
}

export interface IrnResult {
  docNumber: string | null;
  docType: string | null;
  irn: string;
  ackNo: string | null;
  ackDate: string | null;
  signedQr: string | null;
}

/**
 * IRNs from what the IRP / e-invoice portal gives back: one response or a list (API response objects,
 * or rows with Irn / AckNo / AckDt / SignedQRCode). The document number comes from the row or from
 * inside the signed QR code.
 */
export function parseIrnResponse(input: unknown): IrnResult[] {
  const rows: unknown[] = Array.isArray(input) ? input : input && typeof input === "object" && Array.isArray((input as { data?: unknown }).data) ? (input as { data: unknown[] }).data : [input];
  const out: IrnResult[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = ((raw as { Data?: unknown }).Data && typeof (raw as { Data?: unknown }).Data === "object" ? (raw as { Data: object }).Data : raw) as Record<string, unknown>;
    const irn = String(r.Irn ?? r.irn ?? r.IRN ?? "").trim();
    if (!/^[0-9a-f]{64}$/i.test(irn)) continue;
    const signedQr = (r.SignedQRCode ?? r.signedQRCode ?? r.SignedQrCode ?? null) as string | null;
    const qr = signedQr ? jwtPayload(signedQr) : null;
    const docDtls = (r.DocDtls ?? null) as { No?: string; Typ?: string } | null;
    out.push({
      irn: irn.toLowerCase(),
      ackNo: r.AckNo != null ? String(r.AckNo) : r.AckNum != null ? String(r.AckNum) : null,
      ackDate: r.AckDt != null ? String(r.AckDt) : r.AckDate != null ? String(r.AckDate) : null,
      signedQr,
      docNumber: String(r.DocNo ?? docDtls?.No ?? qr?.DocNo ?? "").trim() || null,
      docType: String(r.DocTyp ?? docDtls?.Typ ?? qr?.DocTyp ?? "").trim() || null,
    });
  }
  return out;
}
