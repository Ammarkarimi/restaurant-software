import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { fail, withAdmin } from "@/lib/api";
import { diffDays, isDateKey } from "@/lib/dates";
import { buyerOf, einvoiceDocs, payloadFor } from "@/lib/einvoice-server";

/**
 * E-invoices still to register for the chosen days (bills to businesses and their credit notes), as
 * one JSON file for the e-invoice portal's bulk upload. ?check=1 tells what is ready and what is missing.
 */
export async function GET(request: NextRequest) {
  return withAdmin(async () => {
    const sp = new URL(request.url).searchParams;
    const from = sp.get("from") ?? "";
    const to = sp.get("to") ?? "";
    if (!isDateKey(from) || !isDateKey(to) || from > to) fail("Choose a valid date range");
    if (diffDays(from, to) > 400) fail("Choose at most 400 days");
    const orders = await prisma.order.findMany({
      where: {
        status: "settled",
        customerGstin: { not: null },
        OR: [{ businessDate: { gte: from, lte: to } }, { creditNotes: { some: { businessDate: { gte: from, lte: to } } } }],
      },
      select: { id: true },
      take: 2000,
    });
    const ready: object[] = [];
    const missing: Array<{ docType: string; docNumber: string; problems: string[] }> = [];
    let done = 0;
    for (const o of orders) {
      const { settings, order, docs } = await einvoiceDocs(o.id);
      const buyer = buyerOf(order, docs.find((d) => d.record?.buyer && d.record.buyer !== "{}")?.record?.buyer);
      for (const d of docs) {
        if (d.doc.date < from || d.doc.date > to) continue;
        if (d.record?.status === "generated") {
          done += 1;
          continue;
        }
        const built = payloadFor(settings, order.customerGstin!.trim().toUpperCase(), buyer, d.doc);
        if (built.json) ready.push(built.json);
        else missing.push({ docType: d.doc.type, docNumber: d.doc.number, problems: built.problems });
      }
    }
    if (sp.get("check")) return NextResponse.json({ ready: ready.length, done, missing });
    if (!ready.length) fail("No e-invoices are ready to download for these days.");
    return new NextResponse(JSON.stringify(ready, null, 2), {
      headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="einvoices_${from}_to_${to}.json"` },
    });
  });
}
