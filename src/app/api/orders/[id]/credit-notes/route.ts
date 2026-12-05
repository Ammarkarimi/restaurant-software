import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { fail, withAdmin, withAuth } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { raiseAlert } from "@/lib/alerts";
import { getSettings } from "@/lib/settings";
import { round2 } from "@/lib/billing";
import { activeItems, loadOrder, nextNumber, rulesOf, totalsOf } from "@/lib/orders";
import { addAccountEntry } from "@/lib/customers";
import { todayKey } from "@/lib/dates";
import { REFUND_METHODS, amountCredit, creditedQuantities, dishesCredit, fullCredit, type CreditAmounts } from "@/lib/credit-notes";
import { formatCurrency, label } from "@/lib/utils";

const schema = z.object({
  kind: z.enum(["dishes", "full", "amount"]),
  lines: z.array(z.object({ itemId: z.string().min(1).max(40), quantity: z.coerce.number().int().min(1).max(999) })).max(200).default([]),
  amount: z.coerce.number().positive().max(100_000_000).optional(),
  refundMethod: z.enum(REFUND_METHODS),
  reason: z.string().trim().min(3, "Write why the money is given back").max(300),
});

/** The credit notes of a bill. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async () => {
    const { id } = await params;
    const notes = await prisma.creditNote.findMany({ where: { orderId: id }, orderBy: { createdAt: "asc" } });
    return NextResponse.json({ notes: notes.map((n) => ({ ...n, lines: JSON.parse(n.lines), taxLines: JSON.parse(n.taxLines) })) });
  });
}

/**
 * A credit note: money given back on a paid bill (some dishes, the whole bill or an amount). The bill
 * stays as it was issued; the note gets its own number, prints, lowers the day's cash when paid in
 * cash, and goes into GSTR-1 and Tally. Owner / manager only.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAdmin(async (user) => {
    const { id } = await params;
    const body = schema.parse(await request.json());
    const settings = await getSettings();
    const order = await loadOrder(id);
    if (order.status !== "settled" || !order.billNumber) fail("A credit note is made on a paid bill.");
    if (order.complimentary) fail("This bill was complimentary: nothing was paid.");
    if (body.refundMethod === "account" && !order.customerId) fail("Choose how the money is given back: this bill has no customer account.");

    const bill = totalsOf(order);
    const left = round2(bill.total - order.creditedTotal);
    if (left <= 0.005) fail("This bill has already been given back in full.");
    const previous = await prisma.creditNote.findMany({ where: { orderId: id }, select: { lines: true } });

    let amounts: CreditAmounts;
    let lines: Array<{ itemId: string; name: string; variant: string | null; quantity: number; price: number; taxRate: number; taxKind: string }> = [];
    if (body.kind === "full") {
      if (order.creditedTotal > 0) fail("Part of this bill was already given back. Give back the rest as an amount.");
      amounts = fullCredit(bill);
      lines = activeItems(order.items).map((i) => ({ itemId: i.id, name: i.name, variant: i.variant, quantity: i.quantity, price: i.price, taxRate: i.taxRate, taxKind: i.taxKind }));
    } else if (body.kind === "dishes") {
      if (!body.lines.length) fail("Choose the dishes being given back.");
      const done = creditedQuantities(previous);
      const items = activeItems(order.items);
      const chosen = body.lines.map((l) => {
        const item = items.find((i) => i.id === l.itemId);
        if (!item) fail("A dish on this bill was not found");
        const free = item.quantity - (done.get(item.id) ?? 0);
        if (l.quantity > free) fail(free > 0 ? `Only ${free} × ${item.name} can still be given back.` : `${item.name} was already given back.`);
        return { item, quantity: l.quantity };
      });
      amounts = dishesCredit(
        chosen.map((c) => ({ itemId: c.item.id, name: c.item.name, variant: c.item.variant, price: c.item.price, quantity: c.quantity, taxRate: c.item.taxRate, taxIncluded: c.item.taxIncluded, taxKind: c.item.taxKind })),
        rulesOf(order),
        bill
      );
      lines = chosen.map((c) => ({ itemId: c.item.id, name: c.item.name, variant: c.item.variant, quantity: c.quantity, price: c.item.price, taxRate: c.item.taxRate, taxKind: c.item.taxKind }));
    } else {
      if (!body.amount) fail("Enter the amount being given back.");
      amounts = amountCredit(body.amount, bill);
    }
    // Rounding can make the dishes' share a paisa or a rupee more than what is left of the bill.
    if (amounts.total > left + 0.01) {
      if (body.kind === "amount" || amounts.total - left > 1) fail(`At most ${formatCurrency(left, settings.currency)} can still be given back on this bill.`);
      amounts = { ...amounts, roundOff: round2(amounts.roundOff - (amounts.total - left)), total: left };
    }

    const today = todayKey(settings.timezone);
    const note = await prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, "creditSeq");
      const created = await tx.creditNote.create({
        data: {
          restaurantId: order.restaurantId,
          number,
          noteNumber: `${settings.billPrefix}CN${number}`,
          orderId: id,
          billNumber: order.billNumber,
          billDate: order.businessDate,
          businessDate: today,
          kind: body.kind,
          reason: body.reason,
          refundMethod: body.refundMethod,
          lines: JSON.stringify(lines),
          taxable: amounts.taxable,
          tax: amounts.tax,
          taxLines: JSON.stringify(amounts.taxLines),
          roundOff: amounts.roundOff,
          total: amounts.total,
          taxMode: order.taxMode,
          source: order.source,
          customerGstin: order.customerGstin,
          customerName: order.customerName,
          staffId: user.id,
          staffName: user.name,
        },
      });
      await tx.order.update({ where: { id }, data: { creditedTotal: { increment: amounts.total } } });
      if (order.customerId) {
        const customer = await tx.customer.findFirst({ where: { id: order.customerId }, select: { id: true, totalSpent: true } });
        if (customer) await tx.customer.update({ where: { id: customer.id }, data: { totalSpent: Math.max(0, round2(customer.totalSpent - amounts.total)) } });
        if (body.refundMethod === "account") {
          await addAccountEntry(tx, { customerId: order.customerId, type: "refund", amount: amounts.total, orderId: id, billNumber: order.billNumber, note: `Credit note ${created.noteNumber}`, date: today, createdByName: user.name });
        }
      }
      return created;
    });

    const m = (n: number) => formatCurrency(n, settings.currency);
    const what = body.kind === "full" ? "whole bill" : body.kind === "amount" ? "an amount" : lines.map((l) => `${l.quantity} × ${l.name}${l.variant ? ` (${l.variant})` : ""}`).join(", ");
    const detail = `Credit note ${note.noteNumber} on bill ${order.billNumber}: ${what}, ${m(note.total)} back by ${label(body.refundMethod)}. Reason: ${body.reason}`;
    await logActivity(user, "Credit note", detail);
    await raiseAlert(user, { kind: "credit_note", title: "Money given back (credit note)", message: detail, orderId: id, amount: note.total });
    return NextResponse.json({ note: { ...note, lines, taxLines: amounts.taxLines } }, { status: 201 });
  });
}
