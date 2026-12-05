import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { fail, withAdmin } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { parseIrnResponse } from "@/lib/einvoice";
import { recordIrn } from "@/lib/einvoice-server";

/**
 * The file the e-invoice portal gives back after a bulk upload (or an API answer): each IRN is matched
 * to its bill or credit note by the document number and saved, so it prints on the bill.
 */
export async function POST(request: NextRequest) {
  return withAdmin(async (user) => {
    let data: unknown;
    try {
      data = JSON.parse(await request.text());
    } catch {
      fail("This is not a JSON file from the e-invoice portal.");
    }
    const results = parseIrnResponse(data);
    if (!results.length) fail("No IRNs were found in this file.");
    let saved = 0;
    const unmatched: string[] = [];
    for (const r of results) {
      if (!r.docNumber) {
        unmatched.push(r.irn.slice(0, 12) + "…");
        continue;
      }
      const isCredit = r.docType === "CRN";
      const owner = isCredit
        ? await prisma.creditNote.findFirst({ where: { noteNumber: r.docNumber }, select: { orderId: true } })
        : await prisma.order.findFirst({ where: { billNumber: r.docNumber }, select: { id: true } });
      const orderId = owner ? ("orderId" in owner ? owner.orderId : owner.id) : null;
      if (!orderId) {
        unmatched.push(r.docNumber);
        continue;
      }
      try {
        await recordIrn(orderId, { docType: isCredit ? "CRN" : "INV", docNumber: r.docNumber }, r);
        saved += 1;
      } catch {
        unmatched.push(r.docNumber);
      }
    }
    if (saved) await logActivity(user, "E-invoices imported", `${saved} IRN${saved === 1 ? "" : "s"} from the e-invoice portal`);
    return NextResponse.json({ saved, unmatched });
  });
}
