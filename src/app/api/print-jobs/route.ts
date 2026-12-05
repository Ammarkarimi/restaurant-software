import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { currentRestaurantId, prisma } from "@/lib/db";
import { fail, withAuth } from "@/lib/api";
import { stationStatus } from "@/lib/print-jobs";

/** Printer stations that are open, and how kitchen tickets are printed (Settings → Kitchen). */
export async function GET() {
  return withAuth(async () => NextResponse.json(await stationStatus()), { kitchen: true });
}

const schema = z.discriminatedUnion("action", [
  // A bill sent from a phone / till to the counter printer station.
  z.object({ action: z.literal("bill"), orderId: z.string().min(1).max(40) }),
  // This device printed the ticket itself (no station was open): the station must not print it too.
  z.object({ action: z.literal("printed-here"), orderId: z.string().min(1).max(40), kotNumber: z.coerce.number().int().min(1) }),
]);

export async function POST(request: NextRequest) {
  return withAuth(async (user) => {
    const body = schema.parse(await request.json());
    const order = await prisma.order.findFirst({ where: { id: body.orderId }, select: { id: true, billNumber: true } });
    if (!order) fail("Order not found", 404);
    if (body.action === "bill") {
      if (!order.billNumber) fail("Print the bill first, then send it to the counter printer.");
      await prisma.printJob.create({ data: { restaurantId: currentRestaurantId(), kind: "bill", orderId: order.id, createdByName: user.name } });
      return NextResponse.json({ ok: true }, { status: 201 });
    }
    await prisma.printJob.updateMany({ where: { orderId: order.id, kind: "kot", kotNumber: body.kotNumber, printedAt: null }, data: { printedAt: new Date(), claimedBy: "this-device" } });
    return NextResponse.json({ ok: true });
  });
}
