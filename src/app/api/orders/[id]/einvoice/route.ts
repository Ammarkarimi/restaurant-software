import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAdmin } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { buyerOf, cancelEInvoice, einvoiceDocs, generateViaApi, payloadFor, recordIrn, saveBuyer } from "@/lib/einvoice-server";

type Params = { params: Promise<{ id: string }> };

/** The bill's e-invoices (the bill and its credit notes) and what is still missing for each. ?json=INV:SG312 downloads one. */
export async function GET(request: NextRequest, { params }: Params) {
  return withAdmin(async () => {
    const { id } = await params;
    const { settings, order, docs } = await einvoiceDocs(id);
    const buyer = buyerOf(order, docs.find((d) => d.record?.buyer && d.record.buyer !== "{}")?.record?.buyer);
    const gstin = (order.customerGstin ?? "").trim().toUpperCase();
    const want = new URL(request.url).searchParams.get("json");
    if (want) {
      const [type, number] = want.split(":");
      const entry = docs.find((d) => d.doc.type === type && d.doc.number === number);
      const built = entry ? payloadFor(settings, gstin, buyer, entry.doc) : null;
      if (!built?.json) return NextResponse.json({ error: built ? `Fill in first: ${built.problems.join("; ")}` : "Not found" }, { status: 400 });
      // The e-invoice portal's bulk upload takes a list of invoices.
      return new NextResponse(JSON.stringify([built.json], null, 2), {
        headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="einvoice_${type}_${number}.json"` },
      });
    }
    return NextResponse.json({
      enabled: settings.einvoiceEnabled,
      mode: settings.einvoiceMode,
      gstin,
      buyer,
      docs: docs.map((d) => ({
        docType: d.doc.type,
        docNumber: d.doc.number,
        docDate: d.doc.date,
        total: d.doc.total,
        status: d.record?.status ?? "pending",
        irn: d.record?.irn ?? null,
        ackNo: d.record?.ackNo ?? null,
        ackDate: d.record?.ackDate ?? null,
        error: d.record?.error ?? null,
        cancelReason: d.record?.cancelReason ?? null,
        problems: payloadFor(settings, gstin, buyer, d.doc).problems,
      })),
    });
  });
}

const buyerSchema = z.object({
  legalName: z.string().trim().min(3, "Customer's legal name").max(100),
  address: z.string().trim().min(3, "Customer's address").max(100),
  city: z.string().trim().min(3, "Customer's city").max(50),
  pin: z.string().trim().regex(/^\d{6}$/, "Customer's PIN code has 6 digits"),
});

/** Saves the customer's details (legal name, address, city, PIN) for the bill's e-invoices. */
export async function PUT(request: NextRequest, { params }: Params) {
  return withAdmin(async () => {
    const { id } = await params;
    await saveBuyer(id, buyerSchema.parse(await request.json()));
    return NextResponse.json({ ok: true });
  });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate"), docType: z.enum(["INV", "CRN"]), docNumber: z.string().min(1).max(40) }),
  z.object({
    action: z.literal("record"),
    docType: z.enum(["INV", "CRN"]),
    docNumber: z.string().min(1).max(40),
    irn: z.string().trim().min(1).max(64),
    ackNo: z.string().trim().max(30).optional().nullable(),
    ackDate: z.string().trim().max(30).optional().nullable(),
    signedQr: z.string().trim().max(5000).optional().nullable(),
  }),
  z.object({ action: z.literal("cancel"), docType: z.enum(["INV", "CRN"]), docNumber: z.string().min(1).max(40), reason: z.string().trim().min(3, "Write why the IRN is cancelled").max(100) }),
]);

/** Registers an e-invoice through the API, records an IRN from the portal, or cancels one. */
export async function POST(request: NextRequest, { params }: Params) {
  return withAdmin(async (user) => {
    const { id } = await params;
    const body = actionSchema.parse(await request.json());
    const key = { docType: body.docType, docNumber: body.docNumber };
    const record =
      body.action === "generate"
        ? await generateViaApi(id, key)
        : body.action === "record"
          ? await recordIrn(id, key, body)
          : await cancelEInvoice(id, key, body.reason);
    const what = body.action === "cancel" ? "E-invoice cancelled" : "E-invoice registered";
    await logActivity(user, what, `${body.docType === "INV" ? "Bill" : "Credit note"} ${body.docNumber}: IRN ${record.irn?.slice(0, 12)}…${body.action === "cancel" ? ` (${body.reason})` : ""}`);
    return NextResponse.json({ record: { status: record.status, irn: record.irn, ackNo: record.ackNo, ackDate: record.ackDate } });
  });
}
