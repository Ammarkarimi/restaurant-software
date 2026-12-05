import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { fail, withAdmin } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { raiseAlert } from "@/lib/alerts";
import { getSettings } from "@/lib/settings";
import { round2 } from "@/lib/billing";
import { activeItems, loadOrder, saveTotals, serializeOrder, totalsOf } from "@/lib/orders";
import { parseVariants, priceFor } from "@/lib/menu";
import { addStockEntry, usageFor } from "@/lib/stock";
import { todayKey } from "@/lib/dates";
import { describeChange, type BillChange } from "@/lib/bill-edits";
import { formatCurrency, label } from "@/lib/utils";

const price = z.coerce.number().min(0).max(10_000_000);
const schema = z.object({
  // The bill's dishes as they should be: quantity 0 takes a dish off.
  lines: z.array(z.object({ itemId: z.string().min(1).max(40), quantity: z.coerce.number().int().min(0).max(999), price })).max(200).default([]),
  // Dishes that were missing from the bill.
  add: z
    .array(z.object({ menuItemId: z.string().min(1).max(40), variant: z.string().trim().max(40).nullable().optional(), quantity: z.coerce.number().int().min(1).max(999), price: price.optional() }))
    .max(50)
    .default([]),
  // The discount in money; leave out to keep it as it is.
  discount: price.nullable().optional(),
  reason: z.string().trim().min(3, "Write why the bill is being changed").max(300),
});

/** Payments that are tied to a balance somewhere else (a customer's account, a gift card). */
const TIED = new Set(["account", "gift_card"]);

/**
 * An owner / manager corrects a bill that was already paid — even after the day was closed: change a
 * dish's quantity or price, take a dish off, add a missing one, change the discount. The bill keeps
 * its number. Totals and tax are worked out again, the difference goes on the payment (cash first),
 * stock follows the dishes, and the change is saved for Reports → Bill edits, the activity history
 * and the owner's alerts.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAdmin(async (user) => {
    const { id } = await params;
    const body = schema.parse(await request.json());
    const settings = await getSettings();
    const order = await loadOrder(id);
    if (order.status !== "settled") fail("Only paid bills are edited here. Change an unpaid order on the order screen.");
    if (order.complimentary) fail("This bill is complimentary: cancel it and make a new bill instead.");
    if (order.creditedTotal > 0) fail("Money was already given back on this bill with a credit note. Make another credit note instead.");
    if (order.source === "zomato" || order.source === "swiggy") fail("Zomato / Swiggy orders are changed on the app.");
    if (order.payments.some((p) => TIED.has(p.method))) {
      fail("This bill was paid from a customer's account or a gift card. Cancel it and make a new bill instead.");
    }

    const before = activeItems(order.items);
    const changes: BillChange[] = [];
    const updates: Array<{ id: string; quantity: number; price: number }> = [];
    const removed: string[] = [];
    for (const l of body.lines) {
      const item = before.find((i) => i.id === l.itemId);
      if (!item) fail("A dish on this bill was not found");
      const p = round2(l.price);
      const base = { name: item.name, variant: item.variant };
      if (l.quantity === 0) {
        removed.push(item.id);
        changes.push({ kind: "removed", ...base, price: item.price, before: item.quantity, after: 0 });
        continue;
      }
      if (l.quantity !== item.quantity) changes.push({ kind: "quantity", ...base, price: p, before: item.quantity, after: l.quantity });
      if (Math.abs(p - item.price) > 0.001) changes.push({ kind: "price", ...base, quantity: l.quantity, before: item.price, after: p });
      if (l.quantity !== item.quantity || Math.abs(p - item.price) > 0.001) updates.push({ id: item.id, quantity: l.quantity, price: p });
    }

    // Missing dishes, from this restaurant's menu (even if sold out today: the bill is from earlier).
    const menu = body.add.length
      ? await prisma.menuItem.findMany({ where: { id: { in: body.add.map((a) => a.menuItemId) } }, include: { category: { select: { name: true, station: true } } } })
      : [];
    const added = body.add.map((a) => {
      const m = menu.find((x) => x.id === a.menuItemId);
      if (!m) fail("A dish being added is not on the menu");
      const portions = parseVariants(m.variants);
      const variant = a.variant || null;
      if (portions.length && !portions.some((p) => p.name === variant)) fail(`Choose a portion for ${m.name}`);
      const unit = round2(a.price ?? priceFor(m, variant) ?? m.price);
      changes.push({ kind: "added", name: m.name, variant, price: unit, before: 0, after: a.quantity });
      return {
        restaurantId: order.restaurantId,
        orderId: id,
        menuItemId: m.id,
        name: m.name,
        variant,
        categoryName: m.category.name,
        foodType: m.foodType,
        price: unit,
        quantity: a.quantity,
        taxRate: m.taxRate ?? settings.defaultTaxRate,
        taxIncluded: m.priceIncludesTax,
        taxKind: m.taxKind === "vat" ? "vat" : "gst",
        station: m.category.station,
        // Already served: it never shows on the kitchen screen.
        kotNumber: 0,
        sentAt: new Date(),
        kitchenStatus: "served",
      };
    });

    const totalsBefore = totalsOf(order);
    let discountData: { discountType: string; discountValue: number; discountReason: string | null } | null = null;
    if (body.discount !== undefined && body.discount !== null && Math.abs(round2(body.discount) - totalsBefore.discount) > 0.001) {
      if (order.offerId || order.pointsRedeemed > 0) fail("This bill's discount came from an offer or loyalty points, so it can't be typed in here.");
      discountData = { discountType: "amount", discountValue: round2(body.discount), discountReason: order.discountReason || "Changed after payment" };
      changes.push({ kind: "discount", name: "Discount", variant: null, before: totalsBefore.discount, after: round2(body.discount) });
    }

    if (changes.length === 0) fail("Nothing was changed on the bill.");
    if (before.length - removed.length + added.length === 0) fail("A bill needs at least one dish. To undo the whole bill, cancel it instead.");

    const totalBefore = order.total;
    const today = todayKey(settings.timezone);
    const closed = order.businessDate ? Boolean(await prisma.dayClose.findFirst({ where: { date: order.businessDate }, select: { id: true } })) : false;
    const m = (n: number) => formatCurrency(n, settings.currency);
    const billLabel = `Bill ${order.billNumber}`;

    const result = await prisma.$transaction(async (tx) => {
      for (const u of updates) await tx.orderItem.update({ where: { id: u.id }, data: { quantity: u.quantity, price: u.price } });
      for (const r of removed) await tx.orderItem.update({ where: { id: r }, data: { status: "cancelled", cancelReason: `Bill edited: ${body.reason}` } });
      if (added.length) await tx.orderItem.createMany({ data: added });

      const edited = await loadOrder(id, tx);
      if (discountData && discountData.discountValue > totalsOf({ ...edited, discountType: "amount", discountValue: 0 }).itemsTotal + 0.001) {
        fail("The discount is more than the dishes on the bill.");
      }
      const saved = await saveTotals(tx, discountData ? { ...edited, ...discountData } : edited, {
        ...(discountData ?? {}),
        editCount: { increment: 1 },
        lastEditedAt: new Date(),
      });
      const totalAfter = saved.total;
      if (totalAfter <= 0) fail("The bill can't come to zero. To give it free, cancel it and make a complimentary bill.");
      const diff = round2(totalAfter - totalBefore);

      // Stock follows the dishes: only the difference is taken out or put back (as "used" entries of
      // this bill, so cancelling the bill later still puts back exactly what it used).
      const afterItems = activeItems(edited.items);
      const ids = [...new Set([...before, ...afterItems].map((i) => i.menuItemId).filter((x): x is string => Boolean(x)))];
      const recipe = ids.length ? await tx.recipeLine.findMany({ where: { menuItemId: { in: ids } } }) : [];
      if (recipe.length) {
        const old = usageFor(before, recipe);
        const now = usageFor(afterItems, recipe);
        for (const stockItemId of new Set([...old.keys(), ...now.keys()])) {
          const more = Math.round(((now.get(stockItemId) ?? 0) - (old.get(stockItemId) ?? 0)) * 1000) / 1000;
          if (Math.abs(more) > 0.0005) await addStockEntry(tx, { stockItemId, type: "used", quantity: -more, date: today, createdByName: user.name, orderId: id, note: `${billLabel} edited` });
        }
      }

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
          changes: JSON.stringify(changes),
          payment: paymentNote,
        },
      });
      return { totalAfter, diff, paymentNote, order: await loadOrder(id, tx) };
    });

    const what = changes.map((c) => describeChange(c, m)).join("; ");
    const detail = `${billLabel}: ${what}. Total ${m(totalBefore)} → ${m(result.totalAfter)}${result.paymentNote ? `. Payment: ${result.paymentNote}` : ""}. Reason: ${body.reason}${closed ? ". That day was already closed" : ""}`;
    await logActivity(user, "Edited a paid bill", detail);
    await raiseAlert(user, { kind: "bill_changed", title: "Paid bill edited", message: detail, orderId: id, amount: Math.abs(result.diff) });

    return NextResponse.json({ order: serializeOrder(result.order), totalBefore, totalAfter: result.totalAfter, dayClosed: closed, changes: changes.length });
  });
}
