// The print queue behind printer stations (/print-station): a computer next to a printer picks up its
// kitchen tickets (and, if asked, bills sent from phones) and prints them without anyone pressing print.
import { currentRestaurantId, prisma, type Db } from "./db";
import { parseList } from "./menu";

/** A station counts as open when it checked in this recently. */
export const STATION_ONLINE_MS = 45_000;
/** A job not printed within this time is left alone (a station opened later doesn't print old tickets). */
export const JOB_FRESH_MS = 15 * 60_000;
/** A job a station took but never finished can be taken again after this long. */
const CLAIM_RETRY_MS = 60_000;

/** Puts a new kitchen ticket in the queue, one job per kitchen station on it (only in "station" mode). */
export async function queueKotJobs(db: Db, orderId: string, kotNumber: number, createdByName?: string | null) {
  const settings = await db.restaurantSettings.findFirst({ select: { kotPrinting: true, kitchenStations: true } });
  if (settings?.kotPrinting !== "station") return;
  const stations = parseList(settings.kitchenStations);
  const items = await db.orderItem.findMany({ where: { orderId, kotNumber }, select: { station: true } });
  // A station removed from Settings goes to the main kitchen (as on the printed ticket).
  const wanted = [...new Set(items.map((i) => (i.station && stations.includes(i.station) ? i.station : null)))];
  const restaurantId = currentRestaurantId();
  await db.printJob.createMany({ data: wanted.map((station) => ({ restaurantId, kind: "kot", orderId, kotNumber, station, createdByName: createdByName ?? null })) });
}

/** Which printer stations are open, and whether kitchen tickets / bills will be printed by one. */
export async function stationStatus() {
  const [settings, list] = await Promise.all([
    prisma.restaurantSettings.findFirst({ select: { kotPrinting: true } }),
    prisma.printStation.findMany({ where: { lastSeenAt: { gt: new Date(Date.now() - 24 * 3600_000) } }, orderBy: { lastSeenAt: "desc" } }),
  ]);
  const now = Date.now();
  const stations = list.map((s) => ({ name: s.name, stations: parseList(s.stations), bills: s.bills, online: now - s.lastSeenAt.getTime() < STATION_ONLINE_MS, lastSeenAt: s.lastSeenAt }));
  return {
    mode: settings?.kotPrinting ?? "device",
    stations,
    kitchenOnline: stations.some((s) => s.online && s.stations.length > 0),
    billOnline: stations.some((s) => s.online && s.bills),
  };
}

/** A station checks in and takes the jobs it prints. Returns the jobs it now owns. */
export async function checkIn(deviceId: string, cfg: { name: string; stations: string[]; bills: boolean }) {
  const restaurantId = currentRestaurantId();
  await prisma.printStation.upsert({
    where: { restaurantId_deviceId: { restaurantId, deviceId } },
    create: { restaurantId, deviceId, name: cfg.name, stations: JSON.stringify(cfg.stations), bills: cfg.bills, lastSeenAt: new Date() },
    update: { name: cfg.name, stations: JSON.stringify(cfg.stations), bills: cfg.bills, lastSeenAt: new Date() },
  });
  const now = new Date();
  // Now and then, clear jobs older than three days (they are only a queue).
  if (Math.random() < 0.02) prisma.printJob.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 3 * 86_400_000) } } }).catch(() => undefined);
  const kitchen = cfg.stations.map((s) => (s === "" ? null : s));
  const mine = [
    ...(kitchen.length ? [{ kind: "kot", OR: [{ station: { in: kitchen.filter((s): s is string => s !== null) } }, ...(kitchen.includes(null) ? [{ station: null }] : [])] }] : []),
    ...(cfg.bills ? [{ kind: "bill" }] : []),
  ];
  if (!mine.length) return [];
  const free = {
    printedAt: null,
    createdAt: { gt: new Date(now.getTime() - JOB_FRESH_MS) },
    OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(now.getTime() - CLAIM_RETRY_MS) } }],
    AND: [{ OR: mine }],
  };
  const candidates = await prisma.printJob.findMany({ where: free, select: { id: true }, orderBy: { createdAt: "asc" }, take: 20 });
  if (!candidates.length) return [];
  // Taken in one update, so two stations never print the same ticket.
  await prisma.printJob.updateMany({ where: { ...free, id: { in: candidates.map((c) => c.id) } }, data: { claimedAt: now, claimedBy: deviceId } });
  return prisma.printJob.findMany({ where: { claimedBy: deviceId, claimedAt: now, printedAt: null }, orderBy: { createdAt: "asc" } });
}

export async function markPrinted(deviceId: string, ids: string[]) {
  await prisma.printJob.updateMany({ where: { id: { in: ids }, claimedBy: deviceId }, data: { printedAt: new Date() } });
}
