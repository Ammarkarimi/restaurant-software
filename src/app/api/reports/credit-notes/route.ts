import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { csvResponse, fail, withAdmin } from "@/lib/api";
import { getSettings } from "@/lib/settings";
import { diffDays, isDateKey, todayKey } from "@/lib/dates";
import { round2 } from "@/lib/billing";
import { label } from "@/lib/utils";

/** Reports → Credit notes: money given back on bills in the chosen days. ?format=csv downloads it. */
export async function GET(request: NextRequest) {
  return withAdmin(async () => {
    const sp = new URL(request.url).searchParams;
    const settings = await getSettings();
    const today = todayKey(settings.timezone);
    const from = sp.get("from") ?? today;
    const to = sp.get("to") ?? today;
    if (!isDateKey(from) || !isDateKey(to) || from > to) fail("Choose a valid date range");
    if (diffDays(from, to) > 400) fail("Choose at most 400 days");
    const notes = await prisma.creditNote.findMany({ where: { businessDate: { gte: from, lte: to } }, orderBy: { number: "desc" }, take: 5000 });
    if (sp.get("format") === "csv") {
      return csvResponse(`credit_notes_${from}_to_${to}.csv`, [
        ["Note", "Date", "Against bill", "Bill date", "Customer", "Customer GSTIN", "Kind", "Taxable value", "Tax", "Total", "Given back by", "Reason", "By"],
        ...notes.map((n) => [n.noteNumber, n.businessDate, n.billNumber, n.billDate, n.customerName, n.customerGstin, n.kind, n.taxable, n.tax, n.total, label(n.refundMethod), n.reason, n.staffName]),
      ]);
    }
    return NextResponse.json({
      summary: { count: notes.length, total: round2(notes.reduce((s, n) => s + n.total, 0)), tax: round2(notes.reduce((s, n) => s + n.tax, 0)), cash: round2(notes.filter((n) => n.refundMethod === "cash").reduce((s, n) => s + n.total, 0)) },
      notes: notes.map((n) => ({ id: n.id, orderId: n.orderId, noteNumber: n.noteNumber, businessDate: n.businessDate, billNumber: n.billNumber, total: n.total, tax: n.tax, refundMethod: n.refundMethod, reason: n.reason, staffName: n.staffName, kind: n.kind })),
    });
  });
}
