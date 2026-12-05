"use client";

// Offline billing: works with no internet from the menu saved on this device. Bills get their own
// number series (e.g. OFFKQ-12), print on the counter printer, and go to the server by themselves
// when the internet is back.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CloudOff, Minus, Plus, Printer, RefreshCw, Search, Trash2, Wifi } from "lucide-react";
import { offlineTotals, type OfflineBill, type OfflineBootstrap, type OfflineMenuItem } from "@/lib/offline";
import { getBootstrap, getDone, getQueue, getReturnTo, nextOfflineBillNumber, reachable, refreshBootstrap, saveOfflineBill, setReturnTo, syncOfflineBills, takeCarriedOrder } from "@/lib/offline-client";
import { todayKey } from "@/lib/dates";
import { taxRowsFor } from "@/lib/billing";
import { cn } from "@/lib/utils";
import { printSlip, slipDocument } from "@/lib/slip-html";

type Line = { key: string; item: OfflineMenuItem; variant: string | null; price: number; quantity: number };
type OrderType = "dine_in" | "takeaway" | "delivery";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function printHtml(body: string, widthMm = 72) {
  printSlip(slipDocument(body, widthMm));
}

/** Asks the app page around offline billing (when it opened as an overlay) and waits for its answer. */
function askParent<T>(message: Record<string, unknown>, ms = 1500): Promise<T | null> {
  if (window.parent === window) return Promise.resolve(null);
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    const done = (v: T | null) => {
      window.removeEventListener("message", on);
      resolve(v);
    };
    const on = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.replyTo === id) done(e.data as T);
    };
    window.addEventListener("message", on);
    window.parent.postMessage({ ...message, id }, window.location.origin);
    setTimeout(() => done(null), ms);
  });
}

function money(n: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2 }).format(n);
  } catch {
    return n.toFixed(2);
  }
}

function billHtml(boot: OfflineBootstrap, bill: OfflineBill) {
  const r = boot.restaurant;
  const t = offlineTotals(bill);
  const m = (n: number) => money(n, r.currency);
  const when = new Date(bill.paidAt).toLocaleString("en-IN", { timeZone: r.timezone, dateStyle: "medium", timeStyle: "short" });
  // Tax added on top of the prices; tax already inside them is noted under the total.
  const taxRows = taxRowsFor(t, bill.rules.taxMode, bill.rules.taxName, "added").map((x) => `<tr><td>${esc(x.label)}</td><td class="r">${m(x.amount)}</td></tr>`);
  const included = taxRowsFor(t, bill.rules.taxMode, bill.rules.taxName, "included").map((x) => `${esc(x.label)} ${m(x.amount)}`);
  const starred = !bill.rules.pricesIncludeTax && bill.rules.taxMode !== "none";
  return `<h1>${esc(r.name)}</h1>
  ${r.address ? `<p class="c">${esc(r.address)}</p>` : ""}${r.phone ? `<p class="c">Ph: ${esc(r.phone)}</p>` : ""}
  ${r.gstin ? `<p class="c">GSTIN: ${esc(r.gstin)}</p>` : ""}${r.fssai ? `<p class="c">FSSAI: ${esc(r.fssai)}</p>` : ""}
  <hr><p>Bill: <b>${esc(bill.billNumber)}</b><br>${when}${bill.tableName ? `<br>Table: ${esc(bill.tableName)}` : ""}${bill.customerName ? `<br>${esc(bill.customerName)}` : ""}</p><hr>
  <table>${bill.items.map((i) => `<tr><td>${esc(i.name)}${i.variant ? ` (${esc(i.variant)})` : ""}${starred && i.taxIncluded ? " *" : ""}<br>${i.quantity} × ${m(i.price)}</td><td class="r">${m(i.price * i.quantity)}</td></tr>`).join("")}</table><hr>
  <table><tr><td>Items</td><td class="r">${m(t.itemsTotal)}</td></tr>
  ${t.discount ? `<tr><td>Discount</td><td class="r">−${m(t.discount)}</td></tr>` : ""}
  ${t.serviceCharge ? `<tr><td>Service charge</td><td class="r">${m(t.serviceCharge)}</td></tr>` : ""}
  ${t.charges.filter((c) => c.amount).map((c) => `<tr><td>${esc(c.name)}</td><td class="r">${m(c.amount)}</td></tr>`).join("")}
  ${taxRows.join("")}
  ${t.roundOff ? `<tr><td>Round off</td><td class="r">${m(t.roundOff)}</td></tr>` : ""}
  <tr class="b big"><td>Total</td><td class="r">${m(t.total)}</td></tr></table>
  ${t.includedTax > 0 ? `<p>${bill.rules.pricesIncludeTax ? "Includes" : "Prices marked * include"} ${included.join(", ")}</p>` : ""}<hr>
  <p>Paid: ${bill.payments.map((p) => `${p.method.toUpperCase()} ${m(p.amount)}`).join(" + ")}</p>
  <p class="c">${esc(r.footer).replace(/\n/g, "<br>")}</p>`;
}

function kotHtml(boot: OfflineBootstrap, lines: Line[], label: string) {
  return `<h1>KITCHEN ORDER</h1><p class="c big b">${esc(label)}</p><p class="c">${new Date().toLocaleTimeString("en-IN", { timeZone: boot.restaurant.timezone, hour: "2-digit", minute: "2-digit" })} · offline</p><hr>
  <table>${lines.map((l) => `<tr class="big"><td class="b">${l.quantity} ×</td><td>${esc(l.item.name)}${l.variant ? ` (${esc(l.variant)})` : ""}</td></tr>`).join("")}</table><hr>`;
}

export default function OfflineBillingPage() {
  const [boot, setBoot] = useState<OfflineBootstrap | null>(null);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(true);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [lines, setLines] = useState<Line[]>([]);
  const [type, setType] = useState<OrderType>("takeaway");
  const [table, setTable] = useState("");
  const [customer, setCustomer] = useState({ name: "", phone: "" });
  const [discount, setDiscount] = useState("");
  const [pending, setPending] = useState(0);
  const [recent, setRecent] = useState<Array<OfflineBill & { orderNumber?: number }>>([]);
  const [message, setMessage] = useState("");
  const [pick, setPick] = useState<OfflineMenuItem | null>(null);
  // Set when the app moved here by itself: it goes back there once the internet returns.
  const [returnTo, setReturn] = useState<string | null>(null);
  const [backIn, setBackIn] = useState<number | null>(null);

  const refreshLists = useCallback(() => {
    setPending(getQueue().length);
    setRecent([...getQueue(), ...getDone()].sort((a, b) => (a.paidAt < b.paidAt ? 1 : -1)).slice(0, 12));
  }, []);

  const trySync = useCallback(async () => {
    if (!navigator.onLine || !getQueue().length) return;
    const r = await syncOfflineBills();
    if (r.synced) setMessage(`${r.synced} offline bill${r.synced === 1 ? "" : "s"} saved to your account ✓`);
    refreshLists();
  }, [refreshLists]);

  useEffect(() => {
    const saved = getBootstrap();
    setBoot(saved);
    setReturn(getReturnTo());
    // The order that was on the billing screen when the internet dropped.
    const carried = takeCarriedOrder();
    if (saved && carried) {
      const carriedLines: Line[] = [];
      for (const l of carried.lines) {
        const item = saved.menu.find((i) => i.id === l.menuItemId);
        if (item) carriedLines.push({ key: `${item.id}|${l.variant ?? ""}|${carriedLines.length}`, item, variant: l.variant, price: l.price, quantity: l.quantity });
      }
      if (carriedLines.length) {
        setLines(carriedLines);
        if (carried.type === "dine_in" || carried.type === "takeaway" || carried.type === "delivery") setType(carried.type);
        if (carried.tableName) setTable(carried.tableName);
        setMessage("The order you were making is here — finish it and take payment.");
      }
    }
    setOnline(navigator.onLine);
    refreshLists();
    setReady(true);
    let alive = true;
    // The browser's own flag stays "online" when the router has power but no internet, so ask the server too.
    const check = async () => {
      const ok = await reachable();
      if (!alive) return;
      setOnline(ok);
      if (ok) trySync();
    };
    check();
    if (navigator.onLine) refreshBootstrap().then((b) => b && alive && setBoot(b));
    const down = () => setOnline(false);
    window.addEventListener("online", check);
    window.addEventListener("offline", down);
    const t = setInterval(check, 15_000);
    return () => {
      alive = false;
      window.removeEventListener("online", check);
      window.removeEventListener("offline", down);
      clearInterval(t);
    };
  }, [refreshLists, trySync]);

  // Back to normal billing by itself once the internet is back — but never in the middle of a bill.
  const busy = lines.length > 0 || pick !== null;
  useEffect(() => {
    if (!online || !returnTo || busy) return setBackIn(null);
    let left = 5;
    setBackIn(left);
    const t = setInterval(async () => {
      left -= 1;
      setBackIn(left);
      if (left > 0) return;
      clearInterval(t);
      await syncOfflineBills();
      setReturnTo(null);
      // Opened as an overlay on an app page: hand back to that page; otherwise go back to it.
      if (window.parent !== window) window.parent.postMessage({ type: "offline-done" }, window.location.origin);
      else window.location.href = returnTo;
    }, 1000);
    return () => clearInterval(t);
  }, [online, returnTo, busy]);

  function stayOffline() {
    setReturnTo(null);
    setReturn(null);
  }

  const categories = useMemo(() => [...new Set(boot?.menu.map((m) => m.category) ?? [])], [boot]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (boot?.menu ?? []).filter((m) => (cat === "all" || m.category === cat) && (!s || m.name.toLowerCase().includes(s) || m.shortCode?.toLowerCase() === s));
  }, [boot, q, cat]);

  if (!ready) return null;
  if (!boot) {
    return (
      <main className="mx-auto max-w-lg p-6 text-center">
        <CloudOff className="mx-auto h-10 w-10 text-slate-400" />
        <h1 className="mt-3 text-xl font-semibold">Offline billing is not ready on this device yet</h1>
        <p className="mt-2 text-slate-600">Open the app once while the internet works and sign in. The menu is then saved on this device, and you can bill here even when the internet goes.</p>
        <Link href="/" className="mt-4 inline-block rounded-md bg-primary-600 px-4 py-2 font-semibold text-white">Open the app</Link>
      </main>
    );
  }

  const r = boot.restaurant;
  const m = (n: number) => money(n, r.currency);
  const discountValue = Math.max(0, Number(discount) || 0);
  const draft = {
    type,
    discount: discountValue,
    rules: boot.rules,
    items: lines.map((l) => ({ menuItemId: l.item.id, name: l.item.name, variant: l.variant, category: l.item.category, foodType: l.item.foodType, price: l.price, quantity: l.quantity, taxRate: l.item.taxRate, taxIncluded: l.item.taxIncluded ?? false, taxKind: l.item.taxKind === "vat" ? ("vat" as const) : ("gst" as const) })),
  };
  const totals = lines.length ? offlineTotals(draft) : null;
  const label = type === "dine_in" ? `Table ${table || "?"}` : type === "delivery" ? "Delivery" : "Takeaway";

  function add(item: OfflineMenuItem, variant: { name: string; price: number } | null) {
    const key = `${item.id}|${variant?.name ?? ""}`;
    setLines((ls) => (ls.some((l) => l.key === key) ? ls.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l)) : [...ls, { key, item, variant: variant?.name ?? null, price: variant?.price ?? item.price, quantity: 1 }]));
    setPick(null);
  }

  /**
   * The kitchen ticket: sent over the local-network kitchen link when this screen has one (kitchen
   * screens show it, a kitchen printer station prints it); printed here when no kitchen printer got it.
   */
  async function printKot() {
    if (!boot || !lines.length) return;
    const body = kotHtml(boot, lines, label);
    const html = slipDocument(body, boot.restaurant.printWidthMm);
    const kot = {
      type: "kot",
      id: `k_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      label,
      time: new Date().toISOString(),
      lines: lines.map((l) => ({ quantity: l.quantity, name: l.item.name, variant: l.variant })),
      html,
    };
    const sent = await askParent<{ kitchens: number; printers: number }>({ type: "lan-kot", kot });
    if (!sent?.printers) printSlip(html);
    const where = [sent?.printers ? `the kitchen printer${sent.printers > 1 ? "s" : ""}` : "this printer", sent?.kitchens ? `the kitchen screen${sent.kitchens > 1 ? "s" : ""}` : null].filter(Boolean).join(" and ");
    setMessage(`KOT for ${label} sent to ${where}.`);
  }

  function pay(method: "cash" | "upi" | "card") {
    if (!totals || !boot) return;
    if (type === "dine_in" && !table) return setMessage("Choose the table first.");
    const maxPct = boot.user.discountMax ?? 100;
    const itemsValue = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
    if (discountValue > (itemsValue * maxPct) / 100 + 0.01) return setMessage(maxPct ? `The discount is more than your limit of ${maxPct}% of the items.` : "You can't give discounts. Ask the owner / manager.");
    const now = new Date();
    const bill: OfflineBill = {
      clientId: `off_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
      billNumber: nextOfflineBillNumber(r.billPrefix),
      tableName: type === "dine_in" ? table : null,
      customerName: customer.name.trim() || null,
      customerPhone: customer.phone.trim() || null,
      createdAt: now,
      paidAt: now,
      businessDate: todayKey(r.timezone, now),
      ...draft,
      payments: totals.total > 0 ? [{ method, amount: totals.total }] : [],
      total: totals.total,
    };
    saveOfflineBill(bill);
    printHtml(billHtml(boot, bill), boot.restaurant.printWidthMm);
    setLines([]);
    setDiscount("");
    setCustomer({ name: "", phone: "" });
    setMessage(`Bill ${bill.billNumber} saved on this device · ${m(totals.total)} by ${method.toUpperCase()}`);
    refreshLists();
    trySync();
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className={cn("sticky top-0 z-10 flex flex-wrap items-center gap-3 px-4 py-2 text-white", online ? "bg-emerald-700" : "bg-red-700")}>
        {online ? <Wifi className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
        <p className="font-semibold">
          {online ? "Internet is back." : "No internet — offline billing."} {pending > 0 ? `${pending} bill${pending === 1 ? "" : "s"} waiting to sync.` : "All bills are synced."}
          {online && returnTo && (backIn !== null ? ` Going back to normal billing in ${backIn} s…` : " Finish this bill and the app goes back to normal billing.")}
        </p>
        <span className="ml-auto flex items-center gap-2">
          {online && pending > 0 && (
            <button onClick={trySync} className="flex items-center gap-1 rounded-lg bg-white/20 px-3 py-1 text-sm font-semibold">
              <RefreshCw className="h-4 w-4" /> Sync now
            </button>
          )}
          {online && backIn !== null && (
            <button onClick={stayOffline} className="rounded-lg px-3 py-1 text-sm font-semibold underline">
              Stay here
            </button>
          )}
          {online && (
            <Link href={returnTo ?? "/"} onClick={() => setReturnTo(null)} className="rounded-lg bg-white px-3 py-1 text-sm font-semibold text-emerald-800">
              Back to normal billing
            </Link>
          )}
        </span>
      </header>
      {message && (
        <p className="mx-4 mt-3 rounded-md bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm" role="status">
          {message}
        </p>
      )}

      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <section className="space-y-3">
          <div className="flex items-center gap-2 rounded-md bg-white px-3 py-2 ring-1 ring-slate-200">
            <Search className="h-4 w-4 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes or type a short code" className="w-full bg-transparent outline-none" aria-label="Search dishes" />
          </div>
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
            {["all", ...categories].map((c) => (
              <button key={c} onClick={() => setCat(c)} className={cn("shrink-0 rounded-md px-3 py-1.5 text-sm font-semibold", cat === c ? "bg-primary-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}>
                {c === "all" ? "All" : c}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {shown.map((item) => (
              <button
                key={item.id}
                disabled={!item.available}
                onClick={() => (item.variants.length ? setPick(item) : add(item, null))}
                className="rounded-md bg-white p-3 text-left ring-1 ring-slate-200 hover:ring-primary-400 disabled:opacity-40"
              >
                <span className="flex items-start gap-1.5">
                  <span className={cn("mt-1 h-2.5 w-2.5 shrink-0 rounded-sm border-2", item.foodType === "veg" ? "border-emerald-600" : item.foodType === "egg" ? "border-amber-500" : "border-red-600")} />
                  <span className="font-semibold leading-tight text-slate-900">{item.name}</span>
                </span>
                <span className="mt-1 block text-sm text-slate-500">{item.variants.length ? `from ${m(Math.min(...item.variants.map((v) => v.price)))}` : m(item.price)}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500">Menu saved {new Date(boot.savedAt).toLocaleString("en-IN", { timeZone: r.timezone, dateStyle: "medium", timeStyle: "short" })}. Special prices and offers are not used offline.</p>
        </section>

        <aside className="space-y-3 lg:sticky lg:top-14 lg:self-start">
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1 text-sm font-semibold">
              {(["dine_in", "takeaway", "delivery"] as const).map((t) => (
                <button key={t} onClick={() => setType(t)} className={cn("rounded-lg py-1.5", type === t ? "bg-white shadow-sm" : "text-slate-500")}>
                  {t === "dine_in" ? "Dine-in" : t === "takeaway" ? "Takeaway" : "Delivery"}
                </button>
              ))}
            </div>
            {type === "dine_in" && (
              <select value={table} onChange={(e) => setTable(e.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 px-2 py-1.5" aria-label="Table">
                <option value="">Choose table…</option>
                {boot.tables.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            )}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} placeholder="Customer name" className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm" aria-label="Customer name" />
              <input value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} placeholder="Phone" inputMode="tel" className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm" aria-label="Customer phone" />
            </div>
            <ul className="mt-3 max-h-[40vh] divide-y divide-slate-100 overflow-y-auto">
              {lines.length === 0 && <li className="py-6 text-center text-sm text-slate-500">Tap dishes to add them.</li>}
              {lines.map((l) => (
                <li key={l.key} className="flex items-center gap-2 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{l.item.name}{l.variant ? ` (${l.variant})` : ""}</span>
                  <button aria-label={`One less ${l.item.name}`} onClick={() => setLines((ls) => ls.flatMap((x) => (x.key !== l.key ? [x] : x.quantity > 1 ? [{ ...x, quantity: x.quantity - 1 }] : [])))} className="rounded-md p-1 ring-1 ring-slate-200">
                    {l.quantity > 1 ? <Minus className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
                  <b className="w-5 text-center">{l.quantity}</b>
                  <button aria-label={`One more ${l.item.name}`} onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity + 1 } : x)))} className="rounded-md p-1 ring-1 ring-slate-200">
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-20 text-right font-semibold">{m(l.price * l.quantity)}</span>
                </li>
              ))}
            </ul>
            {totals && (
              <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-sm">
                <label className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Discount (₹)</span>
                  <input type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-right" aria-label="Discount" />
                </label>
                {totals.tax - totals.includedTax > 0 && (
                  <p className="flex justify-between text-slate-600"><span>Tax</span><span>{m(totals.tax - totals.includedTax)}</span></p>
                )}
                {totals.chargesTotal > 0 && (
                  <p className="flex justify-between text-slate-600"><span>Charges</span><span>{m(totals.chargesTotal)}</span></p>
                )}
                <p className="flex justify-between text-lg font-semibold"><span>Total</span><span>{m(totals.total)}</span></p>
              </div>
            )}
            <div className="mt-3 grid gap-2">
              <button disabled={!lines.length} onClick={printKot} className="flex items-center justify-center gap-2 rounded-md px-4 py-2 font-semibold ring-1 ring-slate-300 disabled:opacity-40">
                <Printer className="h-4 w-4" /> Print KOT
              </button>
              <div className="grid grid-cols-3 gap-2">
                {(["cash", "upi", "card"] as const).map((method) => (
                  <button key={method} disabled={!lines.length} onClick={() => pay(method)} className="rounded-md bg-primary-600 px-2 py-2.5 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-40">
                    Paid by {method.toUpperCase()}
                  </button>
                ))}
              </div>
              <p className="text-center text-xs text-slate-500">Prints the bill and saves it on this device.</p>
            </div>
          </div>

          {recent.length > 0 && (
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <p className="mb-2 font-semibold text-slate-800">Offline bills</p>
              <ul className="divide-y divide-slate-100 text-sm">
                {recent.map((b) => {
                  const waiting = getQueue().find((x) => x.clientId === b.clientId);
                  return (
                    <li key={b.clientId} className="flex items-center gap-2 py-1.5">
                      <span className="flex-1">
                        <b>{b.billNumber}</b> · {m(b.total)}
                        <span className={cn("ml-2 text-xs", waiting ? (waiting.error ? "text-red-700" : "text-amber-700") : "text-emerald-700")}>
                          {waiting ? (waiting.error ? `not saved: ${waiting.error}` : "waiting to sync") : `synced · order #${b.orderNumber}`}
                        </span>
                      </span>
                      <button onClick={() => printHtml(billHtml(boot, b), boot.restaurant.printWidthMm)} className="text-xs font-semibold text-primary-700">Reprint</button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {pick && (
        <div className="fixed inset-0 z-20 flex items-end justify-center bg-slate-900/50 sm:items-center" onClick={() => setPick(null)}>
          <div className="w-full max-w-sm rounded-t-2xl bg-white p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Choose portion of ${pick.name}`}>
            <p className="mb-3 font-semibold">{pick.name}</p>
            <div className="grid gap-2">
              {pick.variants.map((v) => (
                <button key={v.name} onClick={() => add(pick, v)} className="flex justify-between rounded-md px-4 py-2 ring-1 ring-slate-200 hover:ring-primary-400">
                  <span>{v.name}</span>
                  <b>{m(v.price)}</b>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
