import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSession } from "@/lib/auth";
import { runForRestaurant } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { parseList } from "@/lib/menu";
import { StationScreen } from "./station-screen";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Printer station" };

/** Left open on the computer next to a printer: prints kitchen tickets (and bills from phones) by itself. */
export default async function PrintStationPage() {
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");
  const settings = await runForRestaurant(session.restaurantId, () => getSettings());
  return <StationScreen restaurantName={settings.restaurantName} kitchenStations={parseList(settings.kitchenStations)} mode={settings.kotPrinting} canPrintBills={session.role !== "kitchen"} />;
}
