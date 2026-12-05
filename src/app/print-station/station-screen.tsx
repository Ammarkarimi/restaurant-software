"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, CloudOff, Printer, Settings2 } from "lucide-react";
import { Button, Field, Input, Tip, Toggle } from "@/components/ui";
import { cn } from "@/lib/utils";
import { LanLink } from "@/lib/lan-link";
import { printSlip } from "@/lib/slip-html";

interface Config {
  deviceId: string;
  name: string;
  stations: string[];
  bills: boolean;
  running: boolean;
}
interface Job {
  id: string;
  kind: string;
  orderId: string;
  kotNumber: number | null;
  station: string | null;
  createdAt: string;
}
interface Printed {
  id: string;
  at: number;
  label: string;
}

const KEY = "print-station";
const EVERY = 3000;

function loadConfig(): Config {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || "null") as Config | null;
    if (c?.deviceId) return c;
  } catch {
    // storage blocked: a fresh station each time
  }
  return { deviceId: `st_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`, name: "Kitchen printer", stations: [""], bills: false, running: false };
}

/** Prints one page in a hidden frame: the page prints itself (auto=1) and we wait until it is done. */
function printInFrame(url: string): Promise<void> {
  return new Promise((resolve) => {
    const f = document.createElement("iframe");
    Object.assign(f.style, { position: "fixed", left: "-10000px", top: "0", width: "420px", height: "900px", border: "0" });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      setTimeout(() => f.remove(), 1500);
      resolve();
    };
    f.onload = () => {
      try {
        f.contentWindow?.addEventListener("afterprint", finish);
      } catch {
        // a page from elsewhere: just wait
      }
      // Kiosk printing finishes in a moment; a print window waits for the person.
      setTimeout(finish, 20_000);
    };
    f.src = url;
    document.body.appendChild(f);
  });
}

export function StationScreen({ restaurantName, kitchenStations, mode, canPrintBills }: { restaurantName: string; kitchenStations: string[]; mode: string; canPrintBills: boolean }) {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [online, setOnline] = useState(true);
  const [lastCheck, setLastCheck] = useState<number | null>(null);
  const [log, setLog] = useState<Printed[]>([]);
  const [printing, setPrinting] = useState<string | null>(null);
  const done = useRef<string[]>([]);
  const busy = useRef(false);

  useEffect(() => setCfg(loadConfig()), []);
  const save = (c: Config) => {
    setCfg(c);
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
    } catch {
      // the settings last until the page closes
    }
  };

  const tick = useCallback(async () => {
    if (!cfg?.running || busy.current) return;
    busy.current = true;
    try {
      const printed = done.current;
      const res = await fetch("/api/print-station", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: cfg.deviceId, name: cfg.name, stations: cfg.stations, bills: cfg.bills && canPrintBills, printed }),
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      done.current = done.current.filter((id) => !printed.includes(id));
      const { jobs } = (await res.json()) as { jobs: Job[] };
      setOnline(true);
      setLastCheck(Date.now());
      for (const j of jobs) {
        const label = j.kind === "bill" ? "Bill" : `KOT ${j.kotNumber}${j.station ? ` · ${j.station}` : ""}`;
        setPrinting(label);
        const url = j.kind === "bill" ? `/print/bill/${j.orderId}?auto=1` : `/print/kot/${j.orderId}?kot=${j.kotNumber}&station=${encodeURIComponent(j.station ?? "")}&auto=1`;
        await printInFrame(url);
        done.current.push(j.id);
        setLog((l) => [{ id: j.id, at: Date.now(), label }, ...l].slice(0, 40));
      }
      setPrinting(null);
    } catch {
      setOnline(false);
    } finally {
      busy.current = false;
    }
    // Report what was just printed straight away, so no other station prints it again.
    if (done.current.length) setTimeout(() => tickRef.current?.(), 0);
  }, [cfg, canPrintBills]);
  const tickRef = useRef<(() => Promise<void>) | null>(null);
  tickRef.current = tick;

  useEffect(() => {
    if (!cfg?.running) return;
    tick();
    const t = setInterval(tick, EVERY);
    // Keep the screen on, so the computer doesn't sleep and stop printing.
    let lock: { release: () => Promise<void> } | null = null;
    (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock
      ?.request("screen")
      .then((l) => (lock = l))
      .catch(() => undefined);
    return () => {
      clearInterval(t);
      lock?.release().catch(() => undefined);
    };
  }, [cfg?.running, tick]);

  // The local-network kitchen link: a station printing the main kitchen also prints kitchen tickets
  // sent over Wi-Fi from offline billing while the internet is down.
  const [linked, setLinked] = useState(0);
  const printsMain = Boolean(cfg?.running && cfg.stations.includes(""));
  useEffect(() => {
    if (!printsMain) return;
    const link = new LanLink(
      "printer",
      (kot) => {
        printSlip(kot.html);
        setLog((l) => [{ id: kot.id, at: Date.now(), label: `Offline KOT · ${kot.label}` }, ...l].slice(0, 40));
      },
      () => setLinked(link.connected()),
      cfg?.name
    );
    link.start();
    const t = setInterval(() => setLinked(link.connected()), 5000);
    return () => {
      clearInterval(t);
      link.stop();
    };
  }, [printsMain, cfg?.name]);

  if (!cfg) return null;
  const options = ["", ...kitchenStations];

  if (!cfg.running) {
    return (
      <main className="mx-auto max-w-xl space-y-5 p-6">
        <div className="flex items-center gap-3">
          <Printer className="h-8 w-8 text-primary-700" />
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Printer station</h1>
            <p className="text-slate-600">{restaurantName}</p>
          </div>
        </div>
        {mode !== "station" && (
          <Tip tone="warning">Kitchen tickets are set to print on the device that sends them. To print them here, the owner chooses “At the kitchen printer station” in Settings → Kitchen.</Tip>
        )}
        <Field label="Name of this printer" hint="Shown in Settings, e.g. Kitchen printer or Counter printer">
          <Input value={cfg.name} onChange={(e) => save({ ...cfg, name: e.target.value })} maxLength={40} />
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-semibold text-slate-700">Kitchen tickets it prints</p>
          <div className="space-y-2">
            {options.map((o) => (
              <label key={o || "main"} className="flex items-center gap-3 rounded-md border border-slate-200 px-3 py-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary-600"
                  checked={cfg.stations.includes(o)}
                  onChange={(e) => save({ ...cfg, stations: e.target.checked ? [...cfg.stations, o] : cfg.stations.filter((x) => x !== o) })}
                />
                {o || (kitchenStations.length ? "Main kitchen" : "All kitchen tickets")}
              </label>
            ))}
          </div>
        </div>
        {canPrintBills ? (
          <Toggle checked={cfg.bills} onChange={(v) => save({ ...cfg, bills: v })} label="Also print bills sent from phones" description="For the printer at the counter." />
        ) : (
          <p className="text-sm text-slate-500">Bills can only print on a station signed in as an owner or cashier.</p>
        )}
        <Tip>
          Leave this page open. For printing without the print window, start Chrome with kiosk printing (Help → Print without the print window) and make this printer the
          computer&apos;s default printer.
        </Tip>
        <Button size="lg" className="w-full" disabled={!cfg.name.trim() || (!cfg.stations.length && !cfg.bills)} onClick={() => save({ ...cfg, running: true })}>
          <Printer className="h-5 w-5" /> Start printing here
        </Button>
      </main>
    );
  }

  const what = [...cfg.stations.map((s) => s || (kitchenStations.length ? "Main kitchen" : "Kitchen tickets")), ...(cfg.bills && canPrintBills ? ["Bills"] : [])].join(" · ");
  return (
    <main className="min-h-screen bg-slate-50">
      <header className={cn("flex flex-wrap items-center gap-3 px-5 py-3 text-white", online ? "bg-emerald-700" : "bg-red-700")}>
        {online ? <CheckCircle2 className="h-6 w-6" /> : <CloudOff className="h-6 w-6" />}
        <div>
          <p className="text-lg font-bold">{cfg.name}</p>
          <p className="text-sm opacity-90">{online ? `Ready · prints ${what}` : "No internet — trying again…"}</p>
        </div>
        <Button variant="outline" size="sm" className="ml-auto bg-white" onClick={() => save({ ...cfg, running: false })}>
          <Settings2 className="h-4 w-4" /> Change
        </Button>
      </header>
      <section className="mx-auto max-w-2xl space-y-3 p-5">
        {printing && <p className="rounded-md bg-amber-50 px-4 py-2 font-semibold text-amber-900">Printing {printing}…</p>}
        <p className="text-sm text-slate-500" suppressHydrationWarning>
          Checks for new tickets every 3 seconds{lastCheck ? ` · last check ${new Date(lastCheck).toLocaleTimeString()}` : ""}.
          {linked > 0 && ` Linked to ${linked} counter${linked === 1 ? "" : "s"} over Wi-Fi: offline kitchen tickets print here too.`}
        </p>
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
          {log.length === 0 ? (
            <li className="px-4 py-6 text-center text-slate-500">Nothing printed yet. New kitchen tickets print here by themselves.</li>
          ) : (
            log.map((l) => (
              <li key={l.id} className="flex items-center justify-between px-4 py-2">
                <span className="font-semibold">{l.label}</span>
                <span className="text-sm text-slate-500">{new Date(l.at).toLocaleTimeString()}</span>
              </li>
            ))
          )}
        </ul>
      </section>
    </main>
  );
}
