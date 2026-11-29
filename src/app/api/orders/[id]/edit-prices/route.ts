import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { fail, withAdmin } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { raiseAlert } from "@/lib/alerts";
import { getSettings } from "@/lib/settings";
import { round2 } from "@/lib/billing";
import { activeItems, loadOrder, saveTotals, serializeOrder } from "@/lib/orders";
import { formatCurrency, label } from "@/lib/utils";

const schema = z.object({
  items: z.array(z.object({ itemId: z.string().min(1).max(40), price: z.coerce.number().min(0).max(10_000_000) })).min(1).max(200),
  reason: z.string().trim().min(3, "Write why the price is being changed").max(300),
});

/** Payments that are tied to a balance somewhere else (a customer's account, a gift card). */
const TIED = new Set(["account", "gift_card"]);

/**
 * An owner / manager changes dish prices on a bill that was already paid — even after the day was
 * closed. The bill keeps its number. The difference goes on the payment (cash first), and the change
 * is saved for Reports → Bill edits, the activity history and the owner's alerts.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAdmin(async (user) => {
    const { id } = await params;
    const body = schema.parse(await request.json());
    const settings = await getSettings();
    const order = await loadOrder(id);
    if (order.status !== "settled") fail("Only paid bills are edited here. Change an unpaid order on the order screen.");
    if (order.complimentary) fail("This bill is complimentary: there is no price to change.");
    if (order.source === "zomato" || order.source === "swiggy") fail("Zomato / Swiggy set the prices on app orders.");
    if (order.payments.some((p) => TIED.has(p.method))) {
      fail("This bill was paid from a customer's account or a gift card. Cancel it and make a new bill instead.");
    }

    const items = activeItems(order.items);
    const changes: Array<{ itemId: string; name: string; variant: string | null; quantity: number; before: number; after: number }> = [];
    for (const c of body.items) {
      const item = items.find((i) => i.id === c.itemId);
      if (!item) fail("A dish on this bill was not found");
      const after = round2(c.price);
      if (Math.abs(after - item.price) > 0.001) changes.push({ itemId: item.id, name: item.name, variant: item.variant, quantity: item.quantity, before: item.price, after });
    }
    if (changes.length === 0) fail("No price was changed.");

    const totalBefore = order.total;
    const closed = order.businessDate ? Boolean(await prisma.dayClose.findFirst({ where: { date: order.businessDate }, select: { id: true } })) : false;
    const m = (n: number) => formatCurrency(n, settings.currency);

    const result = await prisma.$transaction(async (tx) => {
      for (const c of changes) await tx.orderItem.update({ where: { id: c.itemId }, data: { price: c.after } });
      const saved = await saveTotals(tx, await loadOrder(id, tx), { editCount: { increment: 1 }, lastEditedAt: new Date() });
      const totalAfter = saved.total;
      const diff = round2(totalAfter - totalBefore);
      if (totalAfter <= 0) fail("The bill can't come to zero. To give it free, cancel it and make a complimentary bill.");

      // Put the difference on the payment: cash first (that's what is in the drawer), otherwise the biggest one.
      let paymentNote: string | null = null;
      if (Math.abs(diff) >= 0.01 && order.payments.length) {
        const sorted = [...order.payments].sort((a, b) => (a.method === "cash" ? -1 : b.method === "cash" ? 1 : b.amount - a.amount));
        let left = diff;
        const notes: string[] = [];
        for (const p of sorted) {
          if (Math.abs(left) < 0.01) break;
          // A rise all goes on the first payment; a drop comes off payments until it is used up.
          const next = round2(Math.max(0, p.amount + left));
          left = round2(left - (next - p.amount));
          if (next === 0) await tx.payment.delete({ where: { id: p.id } });
          else await tx.payment.update({ where: { id: p.id }, data: { amount: next } });
          notes.push(`${label(p.method)} ${m(p.amount)} → ${m(next)}`);
        }
        paymentNote = notes.join(", ");
      }

      // The customer's history follows the bill (loyalty points stay as they were given).
      if (order.customerId && Math.abs(diff) >= 0.01) {
        const customer = await tx.customer.findFirst({ where: { id: order.customerId }, select: { id: true, totalSpent: true } });
        if (customer) await tx.customer.update({ where: { id: customer.id }, data: { totalSpent: Math.max(0, round2(customer.totalSpent + diff)) } });
      }

      await tx.billEdit.create({
        data: {
          restaurantId: order.restaurantId,
          orderId: id,
          billNumber: order.billNumber,
          businessDate: order.businessDate,
          dayClosed: closed,
          staffId: user.id,
          staffName: user.name,
          reason: body.reason,
          totalBefore,
          totalAfter,
          changes: JSON.stringify(changes.map(({ itemId: _i, ...c }) => c)),
          payment: paymentNote,
        },
      });
      return { totalAfter, diff, paymentNote, order: await loadOrder(id, tx) };
    });

    const what = changes.map((c) => `${c.name}${c.variant ? ` (${c.variant})` : ""} ${m(c.before)} → ${m(c.after)}`).join(", ");
    const detail = `Bill ${order.billNumber}: ${what}. Total ${m(totalBefore)} → ${m(result.totalAfter)}${result.paymentNote ? `. Payment: ${result.paymentNote}` : ""}. Reason: ${body.reason}${closed ? ". That day was already closed" : ""}`;
    await logActivity(user, "Edited prices on a paid bill", detail);
    await raiseAlert(user, { kind: "bill_changed", title: "Paid bill edited", message: detail, orderId: id, amount: Math.abs(result.diff) });

    return NextResponse.json({ order: serializeOrder(result.order), totalBefore, totalAfter: result.totalAfter, dayClosed: closed });
  });
}
