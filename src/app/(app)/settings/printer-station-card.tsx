"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Printer } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, Tip, Toggle } from "@/components/ui";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/client";
import { cn, formatDateTime } from "@/lib/utils";
import type { SettingsDTO } from "@/lib/types";

interface Status {
  mode: string;
  stations: Array<{ name: string; stations: string[]; bills: boolean; online: boolean; lastSeenAt: string }>;
}

/** Settings → Kitchen: who prints kitchen tickets, and the printer stations that are set up. */
export function PrinterStationCard({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { toast } = useApp();
  const [status, setStatus] = useState<Status | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const load = () => api<Status>("/api/print-jobs").then(setStatus, () => undefined);
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, []);

  async function setMode(mode: "device" | "station") {
    setSaving(true);
    try {
      const r = await api<{ settings: SettingsDTO }>("/api/settings", { method: "PATCH", body: { kotPrinting: mode } });
      onSaved(r.settings);
      toast(mode === "station" ? "Kitchen tickets now print at the kitchen printer station" : "Kitchen tickets print on the device that sends them");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function setLan(on: boolean) {
    setSaving(true);
    try {
      const r = await api<{ settings: SettingsDTO }>("/api/settings", { method: "PATCH", body: { lanKitchen: on } });
      onSaved(r.settings);
      toast(on ? "Kitchen link over Wi-Fi switched on — open the kitchen screens and printer stations again once" : "Kitchen link over Wi-Fi switched off");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  const station = settings.kotPrinting === "station";
  return (
    <Card>
      <CardHeader title="Kitchen printer" description="Where kitchen tickets (KOTs) print when an order is sent to the kitchen." />
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["device", "On the device that sends the order", "Fine when every order is sent from a till next to the printer."],
              ["station", "At the kitchen printer station", "Captains' phones, every till and QR orders all print in the kitchen by themselves."],
            ] as const
          ).map(([mode, title, hint]) => (
            <button
              key={mode}
              type="button"
              disabled={saving}
              onClick={() => setMode(mode)}
              className={cn("rounded-md border p-3 text-left", (mode === "station") === station ? "border-primary-600 bg-primary-50" : "border-slate-200")}
            >
              <p className="font-semibold text-slate-900">{title}</p>
              <p className="text-sm text-slate-600">{hint}</p>
            </button>
          ))}
        </div>
        {station && (
          <Tip>
            On the computer next to the kitchen printer, sign in and open <b>/print-station</b> (link below), choose what it prints, and leave it open. For printing without the
            print window, start Chrome with kiosk printing (Help → Print without the print window). One computer per printer; if no station is open, the device that sends the
            order prints the ticket instead, so nothing is lost.
          </Tip>
        )}
        <div>
          <p className="mb-1.5 text-sm font-semibold text-slate-700">Printer stations</p>
          {!status ? null : status.stations.length === 0 ? (
            <p className="text-sm text-slate-500">None set up yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
              {status.stations.map((s) => (
                <li key={s.name + s.lastSeenAt} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <Printer className="h-4 w-4 text-slate-500" />
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-slate-500">
                    {[...s.stations.map((x) => x || "Main kitchen"), ...(s.bills ? ["Bills"] : [])].join(", ") || "nothing chosen"}
                  </span>
                  <span className="ml-auto">{s.online ? <Badge variant="success">Open</Badge> : <Badge>Last seen {formatDateTime(s.lastSeenAt)}</Badge>}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-md border border-slate-200 p-3">
          <Toggle
            checked={settings.lanKitchen}
            onChange={setLan}
            label="Keep the kitchen working when the internet is down"
            description="Counters link straight to the kitchen screens and printer stations over your Wi-Fi. In offline billing, “Print KOT” then still shows on the kitchen screen and prints at the kitchen printer. Needs the Wi-Fi router on power (UPS), and the devices opened once while the internet works."
          />
        </div>
        <a href="/print-station" target="_blank" rel="noopener noreferrer">
          <Button variant="outline">
            <ExternalLink className="h-4 w-4" /> Open a printer station on this computer
          </Button>
        </a>
      </CardContent>
    </Card>
  );
}
