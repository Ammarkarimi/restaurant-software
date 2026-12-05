import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { currentRestaurantId, prisma } from "@/lib/db";
import { withAuth } from "@/lib/api";

const schema = z.object({
  peerId: z.string().min(8).max(60),
  role: z.enum(["counter", "kitchen", "printer"]),
  name: z.string().trim().max(40).optional().nullable(),
  signals: z
    .array(z.object({ to: z.string().min(8).max(60), kind: z.enum(["offer", "answer"]), payload: z.string().min(10).max(20_000) }))
    .max(20)
    .default([]),
});

/** A device counts as present when it checked in this recently. */
const PRESENT_MS = 60_000;

/**
 * The local-network kitchen link (Settings → Kitchen): while the internet works, counters, kitchen
 * screens and printer stations check in here every few seconds and pass each other connection
 * offers / answers. After that they talk straight over the restaurant's Wi-Fi, which keeps working
 * when the internet line is down. Nothing sent between them passes through here.
 */
export async function POST(request: NextRequest) {
  return withAuth(
    async () => {
      const body = schema.parse(await request.json());
      const settings = await prisma.restaurantSettings.findFirst({ select: { lanKitchen: true } });
      if (!settings?.lanKitchen) return NextResponse.json({ enabled: false });
      const restaurantId = currentRestaurantId();
      const now = new Date();
      await prisma.lanPeer.upsert({
        where: { restaurantId_peerId: { restaurantId, peerId: body.peerId } },
        create: { restaurantId, peerId: body.peerId, role: body.role, name: body.name ?? null, lastSeenAt: now },
        update: { role: body.role, name: body.name ?? null, lastSeenAt: now },
      });
      if (body.signals.length) {
        await prisma.lanSignal.createMany({ data: body.signals.map((s) => ({ restaurantId, fromPeer: body.peerId, toPeer: s.to, kind: s.kind, payload: s.payload })) });
      }
      const [peers, incoming] = await Promise.all([
        prisma.lanPeer.findMany({ where: { lastSeenAt: { gt: new Date(now.getTime() - PRESENT_MS) }, peerId: { not: body.peerId } }, select: { peerId: true, role: true, name: true } }),
        prisma.lanSignal.findMany({ where: { toPeer: body.peerId, createdAt: { gt: new Date(now.getTime() - 2 * 60_000) } }, orderBy: { createdAt: "asc" } }),
      ]);
      if (incoming.length) await prisma.lanSignal.deleteMany({ where: { id: { in: incoming.map((s) => s.id) } } });
      // Now and then, clear old offers that nobody picked up and devices long gone.
      if (Math.random() < 0.02) {
        await prisma.lanSignal.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 10 * 60_000) } } });
        await prisma.lanPeer.deleteMany({ where: { lastSeenAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } } });
      }
      return NextResponse.json({ enabled: true, peers, signals: incoming.map((s) => ({ from: s.fromPeer, kind: s.kind, payload: s.payload })) });
    },
    { kitchen: true }
  );
}
