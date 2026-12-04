import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { csvResponse, fail, withAdmin } from "@/lib/api";
import { getSettings } from "@/lib/settings";
import { addDays, dateFromKey, diffDays, isDateKey, todayKey } from "@/lib/dates";
import { round2 } from "@/lib/billing";
import { CHANGE_LABEL, changeKind, describeChange, type BillChange } from "@/lib/bill-edits";
import { formatCurrency } from "@/lib/utils";

/**
 * Reports → Bill edits: every correction made on a paid bill in the chosen days (by the day the
 * change was made), with who made it, why, what changed and whether that day was already closed.
 * ?format=csv downloads the same list.
 */
export async function GET(request: NextRequest) {
  return withAdmin(async () => {
    const sp = new URL(request.url).searchParams;
    const settings = await getSettings();
    const today = todayKey(settings.timezone);
    const from = sp.get("from") ?? today;
    const to = sp.get("to") ?? today;
    if (!isDateKey(from) || !isDateKey(to) || from > to) fail("Choose a valid date range");
    if (diffDays(from, to) > 400) fail("Choose at most 400 days");

    // A day's edits in the restaurant's own time zone: fetch a little wider, then keep the right days.
    const rows = (
      await prisma.billEdit.findMany({
        where: { createdAt: { gte: dateFromKey(addDays(from, -1)), lt: dateFromKey(addDays(to, 2)) } },
        orderBy: { createdAt: "desc" },
        take: 5000,
      })
    )
      .map((e) => ({ ...e, day: todayKey(settings.timezone, e.createdAt), changes: JSON.parse(e.changes) as BillChange[] }))
      .filter((e) => e.day >= from && e.day <= to);

    const edits = rows.map((e) => ({
      id: e.id,
      orderId: e.orderId,
      billNumber: e.billNumber,
      businessDate: e.businessDate,
      editedAt: e.createdAt,
      editedBy: e.staffName,
      reason: e.reason,
      dayClosed: e.dayClosed,
      totalBefore: e.totalBefore,
      totalAfter: e.totalAfter,
      difference: round2(e.totalAfter - e.totalBefore),
      payment: e.payment,
      changes: e.changes,
    }));

    if (sp.get("format") === "csv") {
      const money = (n: number) => formatCurrency(n, settings.currency);
      const lines: Array<Array<string | number | null>> = [["Edited on", "Bill", "Bill day", "Day was closed", "Edited by", "Change", "What changed", "Bill total before", "Bill total after", "Difference", "Payment", "Reason"]];
      for (const e of edits) {
        const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: settings.timezone }).format(e.editedAt);
        e.changes.forEach((c, i) =>
          lines.push([
            when,
            e.billNumber,
            e.businessDate,
            e.dayClosed ? "Yes" : "No",
            e.editedBy,
            CHANGE_LABEL[changeKind(c)],
            describeChange(c, money),
            i === 0 ? e.totalBefore : null,
            i === 0 ? e.totalAfter : null,
            i === 0 ? e.difference : null,
            i === 0 ? e.payment : null,
            i === 0 ? e.reason : null,
          ])
        );
      }
      return csvResponse(`bill_edits_${from}_to_${to}.csv`, lines);
    }

    const byPerson = new Map<string, number>();
    for (const e of edits) byPerson.set(e.editedBy, (byPerson.get(e.editedBy) ?? 0) + 1);
    return NextResponse.json({
      from,
      to,
      summary: {
        edits: edits.length,
        bills: new Set(edits.map((e) => e.orderId)).size,
        changes: edits.reduce((s, e) => s + e.changes.length, 0),
        netChange: round2(edits.reduce((s, e) => s + e.difference, 0)),
        lowered: round2(edits.filter((e) => e.difference < 0).reduce((s, e) => s + e.difference, 0)),
        raised: round2(edits.filter((e) => e.difference > 0).reduce((s, e) => s + e.difference, 0)),
        afterDayClose: edits.filter((e) => e.dayClosed).length,
        byPerson: [...byPerson].map(([name, count]) => ({ name, count })),
      },
      edits,
    });
  });
}
