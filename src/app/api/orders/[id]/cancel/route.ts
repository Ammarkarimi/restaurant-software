import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { fail, isAdmin, withAuth } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { raiseAlert } from "@/lib/alerts";
import { pushStatus, upOrderId } from "@/lib/aggregator";
import { getSettings } from "@/lib/settings";
import { todayKey } from "@/lib/dates";
import { reverseVisit } from "@/lib/customers";
import { returnStockForOrder } from "@/lib/stock";
import { refundGiftCards } from "@/lib/gift-cards";
import { loadOrder, saveTotals, serializeOrder } from "@/lib/orders";
import { formatCurrency } from "@/lib/utils";
import { can } from "@/lib/permissions";

const schema = z.object({ reason: z.string().trim().min(2, "Please give a reason for cancelling").max(300) });

/**
 * Cancels an order. Anyone can cancel an order the kitchen has not started on.
 * Once food went to the kitchen, a bill was printed or it was paid, only the
 * owner / manager can cancel it — a common way money goes missing at the counter.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    const { id } = await params;
    const { reason } = schema.parse(await request.json());
    const settings = await getSettings();
    const order = await loadOrder(id);
    if (order.status === "cancelled") fail("This order is already cancelled");
    const kitchenHasIt = order.items.some((i) => i.kotNumber !== null);
    if ((kitchenHasIt || order.status !== "open") && !can(user, "cancelOrders")) {
      fail("Only the owner / manager can cancel an order after it went to the kitchen or was billed.", 403);
    }
    if (order.status === "settled" && !isAdmin(user)) fail("Only the owner / manager can cancel a paid bill.", 403);
    if (order.creditedTotal > 0) fail("Money was already given back on this bill with a credit note. Give back the rest with another credit note.");

    const updated = await prisma.$transaction(async (tx) => {
      if (order.status === "settled") {
        await reverseVisit(tx, order, todayKey(settings.timezone), user.name);
        await returnStockForOrder(tx, order, todayKey(settings.timezone), user.name);
        await refundGiftCards(tx, order.payments, { orderId: order.id, billNumber: order.billNumber, date: todayKey(settings.timezone), by: user.name });
      }
      return saveTotals(tx, order, {
        status: "cancelled",
        cancelReason: reason,
        cancelledAt: new Date(),
        businessDate: order.businessDate ?? todayKey(settings.timezone),
        activeTable: { disconnect: true },
      });
    });
    const what = order.billNumber ? `Bill ${order.billNumber} (order #${order.number})` : `Order #${order.number}`;
    await logActivity(user, order.status === "settled" ? "Cancelled a paid bill" : "Cancelled order", `${what}, ${formatCurrency(updated.total, settings.currency)}: ${reason}`);
    // A Zomato / Swiggy order cancelled at the counter is cancelled on the app too.
    const up = upOrderId(order);
    if (up && order.aggregatorStatus !== "cancelled") {
      await prisma.order.update({ where: { id }, data: { aggregatorStatus: "cancelled" } });
      await pushStatus(settings, up, "cancelled", { message: reason });
    }
    if (kitchenHasIt || order.status !== "open") {
      await raiseAlert(user, {
        kind: "order_cancel",
        title: order.status === "settled" ? "Paid bill cancelled" : "Order cancelled after KOT",
        message: `${what}${order.table ? ` (${order.table.name})` : ""} worth ${formatCurrency(updated.total, settings.currency)} was cancelled. Reason: ${reason}.`,
        orderId: order.id,
        amount: updated.total,
      });
    }
    return NextResponse.json({ order: serializeOrder(updated) });
  });
}
