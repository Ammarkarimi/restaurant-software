import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAuth } from "@/lib/api";
import { checkIn, markPrinted } from "@/lib/print-jobs";

const schema = z.object({
  deviceId: z.string().min(8).max(60),
  name: z.string().trim().min(1).max(40),
  // Kitchen stations this printer prints ("" = the main kitchen).
  stations: z.array(z.string().max(30)).max(13),
  bills: z.boolean(),
  // Jobs this station has just printed.
  printed: z.array(z.string().min(1).max(40)).max(50).default([]),
});

/** A printer station checks in every few seconds: reports what it printed and takes new jobs. */
export async function POST(request: NextRequest) {
  return withAuth(
    async () => {
      const body = schema.parse(await request.json());
      if (body.printed.length) await markPrinted(body.deviceId, body.printed);
      const jobs = await checkIn(body.deviceId, { name: body.name, stations: body.stations, bills: body.bills });
      return NextResponse.json({ jobs: jobs.map((j) => ({ id: j.id, kind: j.kind, orderId: j.orderId, kotNumber: j.kotNumber, station: j.station, createdAt: j.createdAt })) });
    },
    { kitchen: true }
  );
}
