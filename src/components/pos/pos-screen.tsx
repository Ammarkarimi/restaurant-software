"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  ChefHat,
  Gift,
  Minus,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  PencilLine,
  Plus,
  Printer,
  ReceiptText,
  Save,
  Search,
  Split,
  Trash2,
  User,
  Wallet,
} from "lucide-react";
import { Badge, Button, Field, Input, Loading, Modal, StatusBadge, Tip } from "@/components/ui";
import { useApp } from "@/components/app-provider";
import { FoodMark } from "@/components/food-mark";
import { BillSummary } from "@/components/pos/bill-summary";
import {
  ChargesDialog,
  CustomerDialog,
  DiscountDialog,
  ItemOptionsDialog,
  MoveTableDialog,
  NoteDialog,
  OpenItemDialog,
  PaymentDialog,
  PointsDialog,
  ServiceChargeDialog,
  TransferDialog,
  type CustomerForm,
  type TransferTable,
} from "@/components/pos/pos-dialogs";
import { api, whatsappLink } from "@/lib/client";
import { setCarriedOrder } from "@/lib/offline-client";
import { EditBillDialog } from "@/components/pos/edit-bill-dialog";
import { CreditNoteDialog, CreditNotesList } from "@/components/pos/credit-note-dialog";
import { EInvoiceDialog } from "@/components/pos/einvoice-dialog";
import { normalizePhone } from "@/lib/phone";
import { calculateBill } from "@/lib/billing";
import { addonText, addonsTotal, groupsForItem, parseVariants, type ChosenAddon } from "@/lib/menu";
import { activeLists, menuPrice } from "@/lib/pricing";
import { cn, formatCurrency, formatTime, label, minutesSince } from "@/lib/utils";
import { parseRiders } from "@/lib/riders";
import { can, discountLimit } from "@/lib/permissions";
import type { AddonGroupDTO, CategoryDTO, CustomerLookup, MenuItemDTO, MenuResponse, OfferDTO, OrderDTO, OrderItemDTO, PriceListDTO, SettingsDTO, TableDTO } from "@/lib/types";

/** An item added on this screen and not saved yet. */
interface CartLine {
  key: string;
  menuItemId: string | null;
  name: string;
  variant: string | null;
  price: number;
  foodType: string;
  taxRate: number;
  taxIncluded: boolean;
  taxKind: string;
  quantity: number;
  note: string;
  addons: ChosenAddon[];
  /** The add-ons as the server wants them: group id and option name. */
  picks: Array<{ groupId: string; name: string }>;
}

type Dialog =
  | { kind: "options"; item: MenuItemDTO }
  | { kind: "open" }
  | { kind: "note"; target: { cartKey: string } | { itemId: string }; initial: string; title: string }
  | { kind: "customer" }
  | { kind: "discount" }
  | { kind: "charges" }
  | { kind: "points" }
  | { kind: "move"; tables: TableDTO[] }
  | { kind: "transfer"; tables: TransferTable[] }
  | { kind: "pay" }
  | { kind: "repay" }
  | { kind: "editBill" }
  | { kind: "creditNote" }
  | { kind: "einvoice" }
  | { kind: "service" }
  | { kind: "more" }
  | { kind: "rider" }
  | null;

const AUTO_KOT_KEY = "pos:auto-print-kot";
const BILL_STATION_KEY = "pos:bill-to-station";
const NEW_RIDER = "__new_rider__";

/** Adds a delivery rider from the order screen, so nobody has to leave the order for Settings. */
function NewRiderDialog({ canSave, onClose, onAdd }: { canSave: boolean; onClose: () => void; onAdd: (r: { name: string; phone: string }) => Promise<void> }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title="New rider"
      description={canSave ? "Saved to your riders list (Settings → Online & delivery) for next time." : "Noted on this order. The owner can add riders for good in Settings → Online & delivery."}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            loading={saving}
            disabled={!name.trim()}
            onClick={async () => {
              setSaving(true);
              await onAdd({ name: name.trim().slice(0, 40), phone: phone.trim() });
              setSaving(false);
            }}
          >
            Add rider
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Rider name" htmlFor="rider-name">
          <Input id="rider-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus />
        </Field>
        <Field label="Phone" htmlFor="rider-phone" optional hint="Sent to the customer with “Tell the customer”">
          <Input id="rider-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={15} />
        </Field>
      </div>
    </Modal>
  );
}

const CUSTOMER_SCREEN_KEY = "customer-display-counter";
function readCustomerScreen() {
  try {
    return localStorage.getItem(CUSTOMER_SCREEN_KEY) === "on";
  } catch {
    return false;
  }
}

function readAutoPrint() {
  try {
    return localStorage.getItem(AUTO_KOT_KEY) !== "off";
  } catch {
    return true;
  }
}

/** Opens the print window straight away (inside the click) so pop-up blockers allow it. */
function openPrintWindow() {
  return window.open("about:blank", "_blank", "width=480,height=760");
}

export function PosScreen({ orderId, newOrder }: { orderId?: string; newOrder?: { type: string; tableId: string | null } }) {
  const router = useRouter();
  const { toast, confirm, isAdmin, user, settings: shell } = useApp();
  const [categories, setCategories] = useState<CategoryDTO[] | null>(null);
  const [addonGroups, setAddonGroups] = useState<AddonGroupDTO[]>([]);
  const [priceLists, setPriceLists] = useState<PriceListDTO[]>([]);
  const [offers, setOffers] = useState<OfferDTO[] | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [settings, setSettings] = useState<SettingsDTO | null>(null);
  const [order, setOrder] = useState<OrderDTO | null>(null);
  const [table, setTable] = useState<TableDTO | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [mobileTab, setMobileTab] = useState<"menu" | "order">("menu");
  const [autoKot, setAutoKot] = useState(true);
  // Kitchen printer stations (Settings → Kitchen): whether one is open to print KOTs / bills.
  const [printing, setPrinting] = useState<{ mode: string; kitchenOnline: boolean; billOnline: boolean } | null>(null);
  const [billToStation, setBillToStation] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(BILL_STATION_KEY) === "on";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const load = () => api<{ mode: string; kitchenOnline: boolean; billOnline: boolean }>("/api/print-jobs").then(setPrinting, () => undefined);
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  const [draftCustomer, setDraftCustomer] = useState<CustomerForm>({ customerName: "", customerPhone: "", customerAddress: "", customerGstin: "", guests: "", notes: "", source: "counter", sourceRef: "" });
  const [known, setKnown] = useState<CustomerLookup | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const keySeq = useRef(1);

  const [customerScreen, setCustomerScreen] = useState(false);
  useEffect(() => {
    setAutoKot(readAutoPrint());
    setCustomerScreen(readCustomerScreen());
  }, []);
  // Happy-hour prices start and stop by the clock.
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    Promise.all([
      api<MenuResponse>("/api/menu"),
      api<{ settings: SettingsDTO }>("/api/settings"),
      orderId ? api<{ order: OrderDTO }>(`/api/orders/${orderId}`) : Promise.resolve(null),
      newOrder?.tableId ? api<{ tables: TableDTO[] }>("/api/tables") : Promise.resolve(null),
    ]).then(
      ([m, s, o, t]) => {
        setCategories(m.categories.filter((c) => c.active));
        setAddonGroups(m.addonGroups);
        setPriceLists(m.priceLists);
        setSettings(s.settings);
        if (o) setOrder(o.order);
        if (t) setTable(t.tables.find((x) => x.id === newOrder?.tableId) ?? null);
      },
      (e) => setError(e.message)
    );
  }, [orderId, newOrder?.tableId]);

  const editable = !order || order.status === "open" || order.status === "billed";

  // The screen facing the guest (/customer-display) follows the order open at this counter.
  // A paid bill stays on it a little longer ("Thank you"); anything else clears when the counter leaves.
  const statusRef = useRef<string | null>(null);
  statusRef.current = order?.status ?? null;
  const shownId = order?.id ?? null;
  useEffect(() => {
    if (!shownId || !customerScreen) return;
    const send = (id: string | null) => fetch("/api/display/customer", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: id }), keepalive: true }).catch(() => undefined);
    send(shownId);
    // Still here: the screen drops an order the counter stopped sending (closed tab, lost power).
    const beat = setInterval(() => send(shownId), 20_000);
    const leave = () => {
      if (statusRef.current !== "settled") send(null);
    };
    // Closing or reloading the page does not unmount React, so clear the screen then too.
    // Browsers drop ordinary requests while a page unloads; a beacon still goes out.
    const unload = () => {
      if (statusRef.current === "settled") return;
      if (!navigator.sendBeacon?.("/api/display/customer", new Blob([JSON.stringify({ orderId: null })], { type: "application/json" }))) send(null);
    };
    window.addEventListener("pagehide", unload);
    return () => {
      clearInterval(beat);
      window.removeEventListener("pagehide", unload);
      leave();
    };
  }, [shownId, customerScreen]);

  // A guest we know by phone: show their visits and loyalty points.
  const phone = normalizePhone(order ? order.customerPhone : draftCustomer.customerPhone);
  useEffect(() => {
    if (!phone) {
      setKnown(null);
      return;
    }
    api<{ customers: CustomerLookup[] }>(`/api/customers?q=${phone}`).then(
      (r) => setKnown(r.customers.find((c) => c.phone === phone) ?? null),
      () => setKnown(null)
    );
  }, [phone, order?.status]);
  const orderType = order?.type ?? newOrder?.type ?? "dine_in";
  const tableName = order?.table?.name ?? table?.name;
  const orderSource = order ? order.source : orderType === "dine_in" ? "counter" : draftCustomer.source;

  // Special prices in force for this order: its area, type, app and the time of day. The server checks them again.
  const inForce = useMemo(
    () => activeLists(priceLists, { area: order?.table?.area ?? table?.area, type: orderType, source: orderSource, at: new Date(clock), timezone: settings?.timezone ?? "Asia/Kolkata" }),
    [priceLists, order?.table?.area, table?.area, orderType, orderSource, clock, settings?.timezone]
  );
  const priceOf = useCallback((item: MenuItemDTO, variant: string | null) => menuPrice(item, variant, inForce).price, [inForce]);
  /** Lowest price on the card ("from ₹180"), and the menu price when a special price changes it. */
  const cardPrice = useCallback(
    (item: MenuItemDTO) => {
      const variants = parseVariants(item.variants);
      const names = variants.length ? variants.map((v) => v.name) : [null];
      const prices = names.map((n) => priceOf(item, n) ?? 0);
      const menu = variants.length ? Math.min(...variants.map((v) => v.price)) : item.price;
      return { price: Math.min(...prices), menu };
    },
    [priceOf]
  );

  // ---------- menu ----------
  const allItems = useMemo(() => (categories ?? []).flatMap((c) => c.items), [categories]);
  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return allItems
        .filter((i) => i.name.toLowerCase().includes(q) || i.shortCode?.toLowerCase().startsWith(q))
        .sort((a, b) => Number(b.shortCode?.toLowerCase() === q) - Number(a.shortCode?.toLowerCase() === q));
    }
    if (category === "all") return allItems;
    return categories?.find((c) => c.id === category)?.items ?? [];
  }, [allItems, categories, category, query]);

  const taxFor = useCallback((item: { taxRate: number | null }) => item.taxRate ?? settings?.defaultTaxRate ?? 0, [settings]);

  // Unsaved dishes follow the special prices in force (e.g. the order is changed to Swiggy before saving).
  useEffect(() => {
    setCart((c) => {
      let changed = false;
      const next = c.map((l) => {
        const item = l.menuItemId ? allItems.find((i) => i.id === l.menuItemId) : null;
        const base = item ? priceOf(item, l.variant) : null;
        if (base === null) return l;
        const price = Math.round((base + addonsTotal(l.addons)) * 100) / 100;
        if (price === l.price) return l;
        changed = true;
        return { ...l, price };
      });
      return changed ? next : c;
    });
  }, [allItems, priceOf]);

  // A new order not yet sent is handed to offline billing if the internet drops, so nothing is typed twice.
  // (An order already on the server stays there: offline billing can't see it.)
  useEffect(() => {
    if (order) return setCarriedOrder(null);
    const lines = cart.filter((l) => l.menuItemId).map((l) => ({ menuItemId: l.menuItemId!, name: l.name, variant: [l.variant, addonText(l.addons)].filter(Boolean).join(" + ") || null, price: l.price, quantity: l.quantity }));
    setCarriedOrder({ type: orderType, tableName: tableName ?? null, lines });
  }, [order, cart, orderType, tableName]);
  useEffect(() => () => setCarriedOrder(null), []);

  function addToCart(line: Omit<CartLine, "key" | "quantity" | "note">, quantity = 1) {
    const extras = JSON.stringify(line.addons);
    setCart((c) => {
      const same = c.find((l) => l.menuItemId && l.menuItemId === line.menuItemId && l.variant === line.variant && JSON.stringify(l.addons) === extras && !l.note);
      if (same) return c.map((l) => (l === same ? { ...l, quantity: l.quantity + quantity } : l));
      return [...c, { ...line, key: `c${keySeq.current++}`, quantity, note: "" }];
    });
  }

  function pickItem(item: MenuItemDTO) {
    if (!editable) return;
    if (!item.available) {
      toast(`${item.name} is sold out today`, "info");
      return;
    }
    if (parseVariants(item.variants).length > 0 || groupsForItem(item, addonGroups).length > 0) {
      setDialog({ kind: "options", item });
      return;
    }
    addToCart({ menuItemId: item.id, name: item.name, variant: null, price: priceOf(item, null) ?? item.price, foodType: item.foodType, taxRate: taxFor(item), taxIncluded: item.priceIncludesTax, taxKind: item.taxKind, addons: [], picks: [] });
  }

  // ---------- totals ----------
  const rules = order
    ? { taxMode: order.taxMode, pricesIncludeTax: order.pricesIncludeTax, serviceChargePercent: order.serviceChargePercent, roundOff: order.roundOff }
    : settings
      ? { taxMode: settings.taxMode, pricesIncludeTax: settings.pricesIncludeTax, serviceChargePercent: settings.serviceChargePercent, roundOff: settings.roundOff }
      : null;
  const activeItems = useMemo(() => (order?.items ?? []).filter((i) => i.status === "active"), [order]);
  // Packing / delivery charges: the order's own, or the restaurant's usual ones for a new order.
  const charges = order
    ? { packingCharge: order.packingCharge, deliveryCharge: order.deliveryCharge, taxRate: order.chargeTaxRate }
    : settings
      ? {
          packingCharge: orderType === "dine_in" ? 0 : settings.packingCharge,
          deliveryCharge: orderType === "delivery" ? settings.deliveryCharge : 0,
          taxRate: settings.defaultTaxRate,
        }
      : null;
  const totals = useMemo(() => {
    if (!rules || !charges) return null;
    return calculateBill([...activeItems, ...cart], rules, order ? { type: order.discountType, value: order.discountValue, max: order.discountMax } : null, {
      charges: [
        { name: "Packing charge", amount: charges.packingCharge, taxRate: charges.taxRate },
        { name: "Delivery charge", amount: charges.deliveryCharge, taxRate: charges.taxRate },
      ],
      pointsDiscount: order?.pointsRedeemed ?? 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItems, cart, order, rules?.taxMode, rules?.pricesIncludeTax, rules?.serviceChargePercent, rules?.roundOff, charges?.packingCharge, charges?.deliveryCharge, charges?.taxRate]);

  const sentItems = activeItems.filter((i) => i.kotNumber !== null);
  const readyItems = sentItems.filter((i) => i.kitchenStatus === "ready");
  const unsentItems = activeItems.filter((i) => i.kotNumber === null);
  const cancelledItems = (order?.items ?? []).filter((i) => i.status === "cancelled");
  const newCount = unsentItems.length + cart.length;

  // ---------- saving ----------
  const cartPayload = () =>
    cart.map((l) =>
      l.menuItemId
        ? { menuItemId: l.menuItemId, variant: l.variant, quantity: l.quantity, note: l.note || null, addons: l.picks }
        : { name: l.name, price: l.price, quantity: l.quantity, note: l.note || null }
    );

  /** Saves the cart (creating the order the first time). Returns the saved order. */
  async function saveCart(sendToKitchen: boolean): Promise<{ order: OrderDTO; kotNumber: number | null }> {
    if (!order) {
      const r = await api<{ order: OrderDTO; kotNumber: number | null }>("/api/orders", {
        body: {
          type: newOrder?.type ?? "dine_in",
          source: draftCustomer.source,
          sourceRef: draftCustomer.sourceRef || null,
          tableId: newOrder?.tableId ?? null,
          customerName: draftCustomer.customerName || null,
          customerPhone: draftCustomer.customerPhone || null,
          customerAddress: draftCustomer.customerAddress || null,
          customerGstin: draftCustomer.customerGstin || null,
          guests: Number(draftCustomer.guests) || 0,
          notes: draftCustomer.notes || null,
          items: cartPayload(),
          sendToKitchen,
        },
      });
      setCart([]);
      setOrder(r.order);
      return r;
    }
    if (cart.length) {
      const r = await api<{ order: OrderDTO; kotNumber: number | null }>(`/api/orders/${order.id}/items`, { body: { items: cartPayload(), sendToKitchen } });
      setCart([]);
      setOrder(r.order);
      return r;
    }
    if (sendToKitchen && order.unsentCount > 0) {
      const r = await api<{ order: OrderDTO; kotNumber: number | null }>(`/api/orders/${order.id}/kot`, { method: "POST" });
      setOrder(r.order);
      return r;
    }
    return { order, kotNumber: null };
  }

  async function run<T>(name: string, fn: () => Promise<T>, win?: Window | null): Promise<T | undefined> {
    setBusy(name);
    try {
      return await fn();
    } catch (e) {
      win?.close();
      toast((e as Error).message, "error");
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  /**
   * After the first save of a new order, move the address bar to the saved order so a
   * refresh shows it. Done only when nothing else is open, because it reloads the screen.
   */
  function showSavedOrder(id: string) {
    if (!orderId) router.replace(`/orders/${id}`);
  }

  function showPrint(win: Window | null, url: string) {
    if (win && !win.closed) win.location.href = url;
    else window.open(url, "_blank");
  }

  async function sendToKitchen() {
    if (newCount === 0) return toast("Add items first", "info");
    // A kitchen printer station that is open prints the ticket; otherwise this device does.
    const station = printing?.mode === "station" && printing.kitchenOnline;
    const win = autoKot && !station ? openPrintWindow() : null;
    const r = await run("kot", () => saveCart(true), win);
    if (!r) return;
    if (r.kotNumber) {
      toast(station ? `Sent to kitchen · KOT ${r.kotNumber} — printing in the kitchen` : `Sent to kitchen · KOT ${r.kotNumber}`);
      if (autoKot && !station) {
        showPrint(win, `/print/kot/${r.order.id}?kot=${r.kotNumber}&auto=1`);
        // Printed here: the kitchen station must not print it again when it opens.
        if (printing?.mode === "station") api("/api/print-jobs", { body: { action: "printed-here", orderId: r.order.id, kotNumber: r.kotNumber } }).catch(() => undefined);
      }
    } else win?.close();
    if (orderType === "dine_in") router.push("/");
    else showSavedOrder(r.order.id);
  }

  async function saveOnly() {
    if (cart.length === 0) return;
    const r = await run("save", () => saveCart(false));
    if (!r) return;
    toast("Order saved. Send it to the kitchen when ready.");
    showSavedOrder(r.order.id);
  }

  async function printBill() {
    if (activeItems.length + cart.length === 0) return toast("Add items first", "info");
    const toStation = billToStation && Boolean(printing?.billOnline);
    const win = toStation ? null : openPrintWindow();
    const r = await run(
      "bill",
      async () => {
        const saved = await saveCart(false);
        return api<{ order: OrderDTO; kotNumber: number | null }>(`/api/orders/${saved.order.id}/bill`, { method: "POST" });
      },
      win
    );
    if (!r) return;
    setOrder(r.order);
    if (toStation) {
      try {
        await api("/api/print-jobs", { body: { action: "bill", orderId: r.order.id } });
        toast(`Bill ${r.order.billNumber} sent to the counter printer`);
      } catch (e) {
        toast((e as Error).message, "error");
        showPrint(null, `/print/bill/${r.order.id}?auto=1`);
      }
    } else showPrint(win, `/print/bill/${r.order.id}?auto=1`);
    if (r.kotNumber) toast(`New items were sent to the kitchen as KOT ${r.kotNumber}`, "info");
    showSavedOrder(r.order.id);
  }

  async function openPayment() {
    if (activeItems.length + cart.length === 0) return toast("Add items first", "info");
    if (cart.length || !order) {
      const r = await run("pay", () => saveCart(false));
      if (!r) return;
    }
    setDialog({ kind: "pay" });
  }

  async function settle(payments: Array<{ method: string; amount: number; reference: string | null }>) {
    if (!order) return;
    const r = await api<{ order: OrderDTO; kotNumber: number | null }>(`/api/orders/${order.id}/settle`, { body: { payments } });
    setOrder(r.order);
    setDialog(null);
    toast(`Paid · Bill ${r.order.billNumber}${tableName ? ` · ${tableName} is free now` : ""}`);
    showSavedOrder(r.order.id);
  }

  /** The guest paid the Razorpay QR: the server already closed the bill. */
  const upiPaid = useCallback(
    (paid: OrderDTO) => {
      setOrder(paid);
      setDialog(null);
      toast(`UPI received · Bill ${paid.billNumber}${tableName ? ` · ${tableName} is free now` : ""}`);
      showSavedOrder(paid.id);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tableName]
  );

  /** Zomato / Swiggy order: accept, food ready, handed to the rider (UrbanPiper tells the app). */
  async function appStep(step: "acknowledged" | "food_ready" | "dispatched", done: string) {
    if (!order) return;
    await run("app", async () => {
      const r = await api<{ order: OrderDTO; kotNumber: number | null; warning: string | null }>(`/api/orders/${order.id}/aggregator`, { body: { step } });
      setOrder(r.order);
      toast(r.warning ? `${done} · but the app was not updated: ${r.warning}` : done, r.warning ? "error" : "success");
    });
  }

  async function markServed() {
    if (!order) return;
    await run("served", async () => {
      await api("/api/kitchen", { method: "PATCH", body: { itemIds: readyItems.map((i) => i.id), status: "served" } });
      const r = await api<{ order: OrderDTO }>(`/api/orders/${order.id}`);
      setOrder(r.order);
    });
  }

  async function patchOrder(body: Record<string, unknown>, message?: string) {
    if (!order) return;
    const r = await api<{ order: OrderDTO }>(`/api/orders/${order.id}`, { method: "PATCH", body });
    setOrder(r.order);
    if (message) toast(message);
  }

  // ---------- item changes ----------
  function changeCart(key: string, delta: number) {
    setCart((c) => c.flatMap((l) => (l.key !== key ? [l] : l.quantity + delta <= 0 ? [] : [{ ...l, quantity: l.quantity + delta }])));
  }

  async function changeSaved(item: OrderItemDTO, quantity: number) {
    if (!order) return;
    let reason: string | undefined;
    if (item.kotNumber !== null) {
      const ok = await confirm({
        title: quantity === 0 ? `Remove ${item.name}?` : `Reduce ${item.name} to ${quantity}?`,
        message: "The kitchen already has this item. Tell them it is cancelled. The owner can see this in the activity history.",
        askReason: "Reason",
        confirmText: "Remove",
        danger: true,
      });
      if (!ok) return;
      if (!ok.reason.trim()) return toast("Please give a reason", "error");
      reason = ok.reason.trim();
    }
    await run(`item-${item.id}`, async () => {
      const r = await api<{ order: OrderDTO }>(`/api/orders/${order.id}/items/${item.id}`, { method: "PATCH", body: { quantity, reason } });
      setOrder(r.order);
    });
  }

  async function saveNote(note: string) {
    if (dialog?.kind !== "note") return;
    const target = dialog.target;
    if ("cartKey" in target) {
      setCart((c) => c.map((l) => (l.key === target.cartKey ? { ...l, note } : l)));
    } else if (order) {
      await run("note", async () => {
        const r = await api<{ order: OrderDTO }>(`/api/orders/${order.id}/items/${target.itemId}`, { method: "PATCH", body: { note } });
        setOrder(r.order);
      });
    }
    setDialog(null);
  }

  async function cancelOrder() {
    setDialog(null);
    if (!order) {
      setCart([]);
      router.push("/");
      return;
    }
    const ok = await confirm({
      title: order.status === "settled" ? `Cancel paid bill ${order.billNumber}?` : `Cancel order #${order.number}?`,
      message:
        order.status === "settled"
          ? "The sale is removed from reports. Return the money to the customer yourself. This is recorded in the activity history."
          : "The table becomes free and the order is kept as cancelled in Bills.",
      askReason: "Reason for cancelling",
      confirmText: "Cancel order",
      cancelText: "Keep order",
      danger: true,
    });
    if (!ok) return;
    if (ok.reason.trim().length < 2) return toast("Please give a reason for cancelling", "error");
    const r = await run("cancel", () => api<{ order: OrderDTO }>(`/api/orders/${order.id}/cancel`, { body: { reason: ok.reason.trim() } }));
    if (r) {
      setOrder(r.order);
      toast("Order cancelled");
    }
  }

  async function setComplimentary(on: boolean) {
    setDialog(null);
    if (!order) return;
    if (!on) {
      await run("complimentary", () => patchOrder({ complimentary: false }, "No longer complimentary"));
      return;
    }
    const ok = await confirm({
      title: "Make this bill complimentary?",
      message: "Nothing is charged: no tax, service or packing. The dishes still come out of stock, and reports show it under Complimentary.",
      askReason: "Reason, e.g. owner's guest, staff meal, food complaint",
      confirmText: "On the house",
    });
    if (!ok) return;
    if (ok.reason.trim().length < 2) return toast("Please give a reason", "error");
    await run("complimentary", () => patchOrder({ complimentary: true, complimentaryReason: ok.reason.trim() }, "Bill is complimentary"));
  }

  async function closeComplimentary() {
    if (!order) return;
    if (cart.length) {
      const r = await run("pay", () => saveCart(false));
      if (!r) return;
    }
    await run("pay", () => settle([]));
  }

  async function delivery(body: { riderName?: string | null; status?: "out" | "delivered" | null }, message: string) {
    if (!order) return;
    await run("delivery", async () => {
      const r = await api<{ order: OrderDTO }>(`/api/orders/${order.id}/delivery`, { body });
      setOrder(r.order);
      toast(message);
    });
  }

  async function openMove() {
    setDialog(null);
    const r = await run("move", () => api<{ tables: Array<TableDTO & { order: unknown }> }>("/api/pos"));
    if (r) setDialog({ kind: "move", tables: r.tables.filter((t) => !t.order) });
  }

  function billMessage(o: OrderDTO) {
    const lines = [`Thank you for visiting ${settings!.restaurantName}!`, `Bill ${o.billNumber}: ${formatCurrency(o.totals.total)}`];
    if (o.pointsEarned > 0) lines.push(`You earned ${o.pointsEarned} loyalty points${known ? ` (balance ${known.points})` : ""}.`);
    lines.push(`Your bill (and a 10-second rating): ${window.location.origin}/b/${o.shareToken}`);
    return lines.join("\n");
  }

  async function openTransfer() {
    setDialog(null);
    if (cart.length) return toast("Save the new items first (Send to kitchen or Save), then move them", "info");
    const r = await run("transfer", () => api<{ tables: TransferTable[] }>("/api/pos"));
    if (r) setDialog({ kind: "transfer", tables: r.tables });
  }

  async function transfer(body: { items: Array<{ itemId: string; quantity: number }>; to: { tableId: string } | { newBill: true } }) {
    if (!order) return;
    try {
      const r = await api<{ order: OrderDTO | null; target: OrderDTO }>(`/api/orders/${order.id}/transfer`, { body });
      setDialog(null);
      const where = r.target.table && "tableId" in body.to ? `table ${r.target.table.name}` : `separate bill #${r.target.number}`;
      if (!r.order) {
        toast(`Moved to ${where}`);
        if (r.target.id === order.id) setOrder(r.target);
        else router.replace(`/orders/${r.target.id}`);
      } else if ("newBill" in body.to) {
        toast(`Separate bill #${r.target.number} made. Take its payment now.`);
        router.push(`/orders/${r.target.id}`);
      } else {
        setOrder(r.order);
        toast(`Moved to ${where}`);
      }
    } catch (e) {
      toast((e as Error).message, "error");
      throw e;
    }
  }

  // Keyboard: "/" focuses search, Enter adds the first match.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (error) return <Tip tone="danger">{error}</Tip>;
  if (!categories || !settings || !totals || (orderId && !order)) return <Loading />;
  const riders = parseRiders(settings.deliveryRiders);
  const minutesSinceLabel = (d: string) => minutesSince(d, clock);

  const title = orderType === "dine_in" ? `Table ${tableName ?? "?"}` : label(orderType);
  const source = order ? order.source : draftCustomer.source;
  const sourceRef = order ? order.sourceRef : draftCustomer.sourceRef;
  const fromApp = ["zomato", "swiggy", "app"].includes(source);
  const discountLabel = order?.complimentary
    ? "Complimentary"
    : order && order.discountValue > 0
      ? [order.offerId && order.discountReason?.replace(/^Offer: /, ""), order.discountType === "percent" ? `${order.discountValue}%` : null].filter(Boolean).join(" · ") || undefined
      : undefined;
  const customer = order ? order.customerName || order.customerPhone : draftCustomer.customerName || draftCustomer.customerPhone;
  const guests = order ? order.guests : Number(draftCustomer.guests) || 0;

  // ---------- render ----------
  const menuPanel = (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && visibleItems[0]) {
              pickItem(visibleItems[0]);
              setQuery("");
            }
            if (e.key === "Escape") setQuery("");
          }}
          placeholder="Search dish or short code  ( / )"
          className="min-h-11 w-full rounded-md border border-slate-300 bg-white pl-10 pr-3 text-sm shadow-xs outline-none focus:border-primary-500 focus:ring-3 focus:ring-primary-500/15"
          aria-label="Search the menu"
        />
      </div>
      {!query && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {[{ id: "all", name: "All" }, ...categories].map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={cn(
                "shrink-0 rounded-md px-3 py-1.5 text-[13px] font-medium transition",
                category === c.id ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-50"
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
      {allItems.length === 0 ? (
        <Tip>
          Your menu is empty. {isAdmin ? <Link href="/menu" className="font-semibold underline">Add dishes in Menu</Link> : "Ask the owner to add dishes."} — or use “Open item” below.
        </Tip>
      ) : visibleItems.length === 0 ? (
        <p className="py-8 text-center text-slate-500">No dish matches “{query}”.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {visibleItems.map((item) => {
            const inCart = cart.filter((l) => l.menuItemId === item.id).reduce((s, l) => s + l.quantity, 0);
            const hasPortions = parseVariants(item.variants).length > 0;
            const shown = cardPrice(item);
            return (
              <button
                key={item.id}
                onClick={() => pickItem(item)}
                disabled={!editable}
                className={cn(
                  "relative flex min-h-20 flex-col justify-between rounded-md border bg-white p-2.5 text-left transition hover:border-slate-300 active:scale-[0.98]",
                  item.available ? "border-slate-200 hover:border-primary-300" : "border-dashed border-slate-200 opacity-50",
                  inCart > 0 && "border-primary-300 bg-primary-50/50",
                  !editable && "cursor-not-allowed"
                )}
              >
                {inCart > 0 && <span className="absolute right-1.5 top-1.5 rounded bg-primary-600 px-1.5 text-[11px] font-semibold text-white">{inCart}</span>}
                <span className="flex items-start gap-1.5 pr-5">
                  <FoodMark type={item.foodType} className="mt-1" />
                  <span className="line-clamp-2 text-[13.5px] font-medium leading-snug text-slate-900">{item.name}</span>
                </span>
                <span className="mt-1 flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-700">
                    {hasPortions && <span className="font-normal text-slate-400">from </span>}
                    {shown.price !== shown.menu && <s className="mr-1 text-xs font-normal text-slate-400">{formatCurrency(shown.menu)}</s>}
                    <span className={cn(shown.price !== shown.menu && "text-primary-700")}>{formatCurrency(shown.price)}</span>
                  </span>
                  {!item.available ? <span className="text-xs font-semibold text-red-600">Sold out</span> : item.shortCode && <span className="text-xs text-slate-400">{item.shortCode}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {editable && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setDialog({ kind: "open" })}>
            <Plus className="h-4 w-4" /> Open item (not on menu)
          </Button>
        </div>
      )}
    </div>
  );

  const lineRow = (
    key: string,
    l: { name: string; variant: string | null; foodType: string; price: number; quantity: number; note: string | null; addons: string | ChosenAddon[] },
    opts: { onMinus?: () => void; onPlus?: () => void; onNote?: () => void; tag?: React.ReactNode; muted?: boolean; busyKey?: string }
  ) => (
    <li key={key} className={cn("flex items-start gap-2 py-1.5", opts.muted && "opacity-50")}>
      <FoodMark type={l.foodType} className="mt-1" />
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-semibold leading-snug text-slate-900", opts.muted && "line-through")}>
          {l.name}
          {l.variant && <span className="font-normal text-slate-500"> ({l.variant})</span>}
        </p>
        {addonText(l.addons) && <p className="text-xs font-medium text-slate-600">+ {addonText(l.addons)}</p>}
        <p className="text-xs text-slate-500">
          {formatCurrency(l.price)} each {opts.tag}
        </p>
        {l.note && <p className="text-xs font-medium text-amber-700">“{l.note}”</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {opts.onMinus ? (
          <div className="flex items-center gap-1">
            {opts.onNote && (
              <button onClick={opts.onNote} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Add a note for the kitchen">
                <MessageSquare className="h-4 w-4" />
              </button>
            )}
            <button onClick={opts.onMinus} disabled={busy === opts.busyKey} className="rounded-lg border border-slate-200 p-1 hover:bg-slate-50" aria-label="One less">
              {l.quantity === 1 ? <Trash2 className="h-4 w-4 text-red-600" /> : <Minus className="h-4 w-4" />}
            </button>
            <span className="w-7 text-center font-semibold">{l.quantity}</span>
            {opts.onPlus ? (
              <button onClick={opts.onPlus} disabled={busy === opts.busyKey} className="rounded-lg border border-slate-200 p-1 hover:bg-slate-50" aria-label="One more">
                <Plus className="h-4 w-4" />
              </button>
            ) : (
              <span className="w-[26px]" />
            )}
          </div>
        ) : (
          <span className="text-sm text-slate-500">× {l.quantity}</span>
        )}
        <span className="min-w-[4.25rem] text-right text-sm font-semibold">{formatCurrency(l.price * l.quantity)}</span>
      </div>
    </li>
  );

  const orderPanel = (
    <div className="flex flex-col rounded-lg border border-slate-200 bg-white lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
            {title}
            {order && <span className="text-sm font-medium text-slate-500">#{order.number}</span>}
            {order && <StatusBadge status={order.status} />}
            {source !== "counter" && (
              <Badge variant={fromApp ? "purple" : "info"}>
                {label(source)}
                {sourceRef ? ` #${sourceRef}` : ""}
              </Badge>
            )}
          </p>
          {order?.scheduledFor && (
            <p className="text-sm font-semibold text-amber-700">
              {orderType === "delivery" ? "Deliver" : "Pickup"} at {formatTime(order.scheduledFor, shell.timezone)}
            </p>
          )}
          {order?.trackToken && order.customerPhone && (
            <a
              href={whatsappLink(
                order.customerPhone,
                `Hello${order.customerName ? ` ${order.customerName}` : ""}, ${unsentItems.some((i) => i.byGuest) ? `we got your order #${order.number}` : `your order #${order.number} is accepted and being prepared`} at ${settings.restaurantName}. Follow it here: ${typeof window === "undefined" ? "" : window.location.origin}/o/${order.trackToken}`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-sm font-semibold text-emerald-700 hover:underline"
            >
              Send the tracking link on WhatsApp
            </a>
          )}
          <button onClick={() => setDialog({ kind: "customer" })} disabled={!editable} className="flex items-center gap-1 text-sm text-slate-500 hover:text-primary-700">
            <User className="h-3.5 w-3.5" />
            {customer || "Add customer"}
            {guests > 0 ? ` · ${guests} guest${guests === 1 ? "" : "s"}` : ""}
            {known && (
              <span className="text-emerald-700">
                {" "}· {known.visits} visit{known.visits === 1 ? "" : "s"}
                {settings.loyaltyEnabled && ` · ${known.points} pts`}
                {known.balance < 0 && <b className="text-red-700"> · owes {formatCurrency(-known.balance)}</b>}
                {known.balance > 0 && ` · wallet ${formatCurrency(known.balance)}`}
              </span>
            )}
          </button>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setDialog({ kind: "more" })} aria-label="More actions">
          <MoreHorizontal className="h-5 w-5" />
        </Button>
      </div>

      {order && order.aggregatorStatus && order.status !== "cancelled" && order.status !== "settled" && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-violet-50/70 px-4 py-2 text-sm">
          <span className="font-semibold text-violet-900">
            {label(source)}:{" "}
            {{ placed: "new order — accept it", acknowledged: "accepted, cooking", food_ready: "food ready, waiting for the rider", dispatched: "picked up by the rider", completed: "delivered" }[order.aggregatorStatus] ?? order.aggregatorStatus}
          </span>
          <span className="ml-auto flex gap-2">
            {order.aggregatorStatus === "placed" && (
              <>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => cancelOrder()}>Reject</Button>
                <Button size="sm" loading={busy === "app"} onClick={() => appStep("acknowledged", "Accepted · sent to the kitchen")}>Accept & send to kitchen</Button>
              </>
            )}
            {order.aggregatorStatus === "acknowledged" && (
              <Button size="sm" loading={busy === "app"} onClick={() => appStep("food_ready", "Marked food ready")}>Food ready</Button>
            )}
            {order.aggregatorStatus === "food_ready" && (
              <Button size="sm" loading={busy === "app"} onClick={() => appStep("dispatched", "Handed to the rider")}>Handed to rider</Button>
            )}
          </span>
        </div>
      )}

      {order && orderType === "delivery" && !order.aggregatorStatus && order.status !== "cancelled" && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-sky-50/60 px-4 py-2 text-sm">
          {order.deliveryStatus === "delivered" ? (
            <span className="font-semibold text-emerald-700">
              Delivered{order.riderName ? ` by ${order.riderName}` : ""}
              {order.deliveredAt ? ` at ${formatTime(order.deliveredAt, shell.timezone)}` : ""}
            </span>
          ) : order.deliveryStatus === "out" ? (
            <>
              <span className="font-semibold text-sky-800">
                {order.riderName ? `Out with ${order.riderName}` : "Out for delivery"}
                {order.outAt ? ` · ${minutesSinceLabel(order.outAt)}` : ""}
              </span>
              <Button size="sm" variant="success" className="ml-auto" loading={busy === "delivery"} onClick={() => delivery({ status: "delivered" }, "Marked delivered")}>
                Delivered
              </Button>
            </>
          ) : (
            <>
              <span className="text-slate-600">Rider</span>
              <select
                value={order.riderName ?? ""}
                onChange={(e) => {
                  if (e.target.value === NEW_RIDER) return setDialog({ kind: "rider" });
                  void delivery({ riderName: e.target.value || null }, e.target.value ? `${e.target.value} will deliver` : "Rider removed");
                }}
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm"
                aria-label="Rider"
              >
                <option value="">{riders.length ? "Choose…" : "No riders yet"}</option>
                {riders.map((r) => (
                  <option key={r.name} value={r.name}>{r.name}</option>
                ))}
                {order.riderName && !riders.some((r) => r.name === order.riderName) && <option value={order.riderName}>{order.riderName}</option>}
                <option value={NEW_RIDER}>+ New rider…</option>
              </select>
              <Button size="sm" className="ml-auto" loading={busy === "delivery"} onClick={() => delivery({ status: "out" }, order.riderName ? `Out for delivery with ${order.riderName}` : "Out for delivery")}>
                Out for delivery
              </Button>
            </>
          )}
          {order.customerPhone && order.deliveryStatus === "out" && (
            <a
              href={whatsappLink(
                order.customerPhone,
                `Hello${order.customerName ? ` ${order.customerName}` : ""}, your order #${order.number} from ${settings.restaurantName} is on the way${order.riderName ? ` with ${order.riderName}` : ""}${riders.find((r) => r.name === order.riderName)?.phone ? ` (${riders.find((r) => r.name === order.riderName)!.phone})` : ""}.`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold text-emerald-700 hover:underline"
            >
              Tell the customer
            </a>
          )}
        </div>
      )}

      <div className="min-h-[7.5rem] flex-1 overflow-y-auto px-4">
        {activeItems.length + cart.length === 0 && cancelledItems.length === 0 && (
          <p className="py-10 text-center text-slate-500">Tap dishes on the menu to add them.</p>
        )}
        {(unsentItems.length > 0 || cart.length > 0) && (
          <>
            <p className="pt-3 text-xs font-semibold uppercase tracking-wide text-red-600">New — not sent to kitchen</p>
            <ul className="divide-y divide-slate-100">
              {unsentItems.map((i) =>
                lineRow(i.id, i, {
                  tag: i.byGuest ? <b className="text-violet-700">· {source === "website" ? "online order" : fromApp ? `from ${label(source)}` : "ordered by guest (QR)"}</b> : undefined,
                  onMinus: editable ? () => changeSaved(i, i.quantity - 1) : undefined,
                  onPlus: editable ? () => changeSaved(i, i.quantity + 1) : undefined,
                  onNote: editable ? () => setDialog({ kind: "note", target: { itemId: i.id }, initial: i.note ?? "", title: `Note for ${i.name}` }) : undefined,
                  busyKey: `item-${i.id}`,
                })
              )}
              {cart.map((l) =>
                lineRow(l.key, l, {
                  onMinus: () => changeCart(l.key, -1),
                  onPlus: () => changeCart(l.key, 1),
                  onNote: () => setDialog({ kind: "note", target: { cartKey: l.key }, initial: l.note, title: `Note for ${l.name}` }),
                })
              )}
            </ul>
          </>
        )}
        {readyItems.length > 0 && (editable || (order?.status === "settled" && orderType !== "dine_in")) && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
            <span>
              {readyItems.length} dish{readyItems.length === 1 ? " is" : "es are"} ready in the kitchen
            </span>
            <Button size="sm" variant="success" loading={busy === "served"} onClick={markServed}>
              {orderType === "dine_in" ? "Served" : "Handed over"}
            </Button>
          </div>
        )}
        {sentItems.length > 0 && (
          <>
            <p className="pt-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Sent to kitchen</p>
            <ul className="divide-y divide-slate-100">
              {sentItems.map((i) =>
                lineRow(i.id, i, {
                  onMinus: editable ? () => changeSaved(i, i.quantity - 1) : undefined,
                  tag: (
                    <span className="text-slate-400">
                      · KOT {i.kotNumber}
                      {i.sentAt ? ` at ${formatTime(i.sentAt, shell.timezone)}` : ""}
                      {i.kitchenStatus === "ready" && <b className="text-emerald-600"> · Ready</b>}
                      {i.kitchenStatus === "served" && <span> · Served</span>}
                    </span>
                  ),
                  busyKey: `item-${i.id}`,
                })
              )}
            </ul>
          </>
        )}
        {cancelledItems.length > 0 && (
          <details className="py-2 text-sm">
            <summary className="cursor-pointer text-slate-500">{cancelledItems.length} removed item(s)</summary>
            <ul>
              {cancelledItems.map((i) => (
                <li key={i.id} className="py-1 text-slate-500">
                  <span className="line-through">{i.quantity} × {i.name}{i.variant ? ` (${i.variant})` : ""}</span>
                  {i.cancelReason && <span> — {i.cancelReason}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <div className="border-t border-slate-100 px-4 py-3">
        <BillSummary
          collapsible
          totals={totals}
          taxMode={rules!.taxMode}
          taxName={order?.taxName ?? settings.taxName}
          pricesIncludeTax={rules!.pricesIncludeTax}
          serviceChargePercent={rules!.serviceChargePercent}
          discountLabel={discountLabel}
          pointsAction={
            editable && order && !order.complimentary && settings.loyaltyEnabled && known && (known.points >= settings.loyaltyMinRedeem || order.pointsRedeemed > 0)
              ? { label: `Use loyalty points (${known.points})`, onClick: () => setDialog({ kind: "points" }) }
              : undefined
          }
          onServiceChargeClick={editable && order && !order.complimentary && (settings.serviceChargePercent > 0 || order.serviceChargePercent > 0) ? () => setDialog({ kind: "service" }) : undefined}
          usualServiceCharge={orderType === "dine_in" ? settings.serviceChargePercent : 0}
          onChargesClick={
            editable && orderType !== "dine_in"
              ? () => {
                  if (!order) return toast("Save or send the order first, then change the charges", "info");
                  setDialog({ kind: "charges" });
                }
              : undefined
          }
          onDiscountClick={
            editable && !order?.complimentary
              ? () => {
                  if (!order) return toast("Save or send the order first, then add a discount", "info");
                  setDialog({ kind: "discount" });
                  api<{ offers: OfferDTO[] }>("/api/offers").then((r) => setOffers(r.offers), () => setOffers([]));
                }
              : undefined
          }
        />
        {order?.complimentary && (
          <div className="mt-2 flex items-center gap-2 rounded-md bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-900">
            <Gift className="h-4 w-4 shrink-0" /> On the house — {order.discountReason?.replace(/^Complimentary: /, "")}
          </div>
        )}
        {order?.status === "settled" && (
          <div className="mt-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            Paid {order.payments.map((p) => `${label(p.method)} ${formatCurrency(p.amount)}`).join(" + ") || "(nothing to pay)"}
            {order.billNumber && <> · Bill <b>{order.billNumber}</b></>}
            {order.creditedTotal > 0 && (
              <span className="mt-1 block font-semibold text-violet-800">
                Money given back: {formatCurrency(order.creditedTotal)}
                <CreditNotesList orderId={order.id} refresh={order.creditedTotal} />
              </span>
            )}
            {order.editCount > 0 && (
              <span className="mt-1 flex items-center gap-1 font-semibold text-amber-800">
                <PencilLine className="h-4 w-4" /> Bill edited after payment{order.editCount > 1 ? ` (${order.editCount} times)` : ""}
              </span>
            )}
          </div>
        )}
        {order?.status === "cancelled" && (
          <div className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">Cancelled: {order.cancelReason}</div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 p-3">
        {editable ? (
          <>
            <Button variant="warning" size="lg" className="col-span-2" loading={busy === "kot"} disabled={!!busy || newCount === 0} onClick={sendToKitchen}>
              <ChefHat className="h-5 w-5" /> Send to kitchen{newCount ? ` (${newCount})` : ""}
            </Button>
            <Button variant="outline" size="lg" className="whitespace-nowrap px-3 text-base" loading={busy === "bill"} disabled={!!busy || (order?.status === "billed" && !can(user, "reprint"))} onClick={printBill}>
              <ReceiptText className="h-5 w-5" /> {order?.billNumber ? "Reprint bill" : "Print bill"}
            </Button>
            {order?.complimentary ? (
              <Button variant="success" size="lg" className="whitespace-nowrap px-3 text-base" loading={busy === "pay"} disabled={!!busy} onClick={closeComplimentary}>
                <Gift className="h-5 w-5" /> Close bill
              </Button>
            ) : (
              <Button variant="success" size="lg" className="whitespace-nowrap px-3 text-base" loading={busy === "pay"} disabled={!!busy} onClick={openPayment}>
                <Wallet className="h-5 w-5" /> Take payment
              </Button>
            )}
            {cart.length > 0 && orderType !== "takeaway" && (
              <Button variant="ghost" size="sm" className="col-span-2" loading={busy === "save"} disabled={!!busy} onClick={saveOnly}>
                <Save className="h-4 w-4" /> Save without sending to kitchen
              </Button>
            )}
          </>
        ) : (
          <>
            {order?.status === "settled" && (
              <>
                <a href={`/print/bill/${order.id}?auto=1`} target="_blank" rel="noopener noreferrer" className="col-span-1">
                  <Button variant="outline" size="lg" className="w-full">
                    <Printer className="h-5 w-5" /> Print bill
                  </Button>
                </a>
                {order.shareToken && (
                  <a href={whatsappLink(order.customerPhone, billMessage(order))} target="_blank" rel="noopener noreferrer" className="col-span-1">
                    <Button variant="outline" size="lg" className="w-full whitespace-nowrap px-3 text-base text-emerald-700">
                      <MessageCircle className="h-5 w-5" /> WhatsApp bill
                    </Button>
                  </a>
                )}
              </>
            )}
            <Link href="/" className={order?.status === "settled" && !order.shareToken ? "" : "col-span-2"}>
              <Button size="lg" className="w-full">
                <ArrowLeft className="h-5 w-5" /> Back to tables
              </Button>
            </Link>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="pb-20 lg:pb-0">
      <div className="mb-3 flex items-center gap-3">
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> Tables
        </Link>
        <h1 className="text-xl font-semibold text-slate-900 lg:hidden">{title}</h1>
        {order?.status === "billed" && <Badge variant="info" className="ml-auto">Bill printed — waiting for payment</Badge>}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className={cn("min-w-0", mobileTab === "order" && "hidden lg:block")}>{menuPanel}</div>
        <div className={cn("min-w-0", mobileTab === "menu" && "hidden lg:block")}>{orderPanel}</div>
      </div>

      {/* Phone: switch between the menu and the order. */}
      <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 gap-2 border-t border-slate-200 bg-white p-2 lg:hidden">
        <Button variant={mobileTab === "menu" ? "primary" : "outline"} onClick={() => setMobileTab("menu")}>
          Menu
        </Button>
        <Button variant={mobileTab === "order" ? "primary" : "outline"} onClick={() => setMobileTab("order")}>
          Order · {formatCurrency(totals.total)}
          {newCount > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs text-white">{newCount}</span>}
        </Button>
      </div>

      {dialog?.kind === "options" && (
        <ItemOptionsDialog
          item={dialog.item}
          groups={groupsForItem(dialog.item, addonGroups)}
          priceOf={(variant) => priceOf(dialog.item, variant)}
          onClose={() => setDialog(null)}
          onAdd={(c) => {
            const it = dialog.item;
            addToCart({ menuItemId: it.id, name: it.name, variant: c.variant, price: c.unitPrice, foodType: it.foodType, taxRate: taxFor(it), taxIncluded: it.priceIncludesTax, taxKind: it.taxKind, addons: c.addons, picks: c.picks }, c.quantity);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "open" && (
        <OpenItemDialog
          onClose={() => setDialog(null)}
          onAdd={(name, price, quantity) => {
            addToCart({ menuItemId: null, name, variant: null, price, foodType: "veg", taxRate: settings.defaultTaxRate, taxIncluded: false, taxKind: "gst", addons: [], picks: [] }, quantity);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "note" && <NoteDialog initial={dialog.initial} title={dialog.title} onClose={() => setDialog(null)} onSave={saveNote} />}
      {dialog?.kind === "customer" && (
        <CustomerDialog
          isDelivery={orderType === "delivery"}
          showSource={orderType !== "dine_in"}
          initial={
            order
              ? {
                  customerName: order.customerName ?? "",
                  customerPhone: order.customerPhone ?? "",
                  customerAddress: order.customerAddress ?? "",
                  customerGstin: order.customerGstin ?? "",
                  guests: order.guests ? String(order.guests) : "",
                  notes: order.notes ?? "",
                  source: order.source,
                  sourceRef: order.sourceRef ?? "",
                }
              : draftCustomer
          }
          onClose={() => setDialog(null)}
          onSave={async (f) => {
            if (!order) {
              setDraftCustomer(f);
              setDialog(null);
              return;
            }
            try {
              await patchOrder(
                {
                  customerName: f.customerName || null,
                  customerPhone: f.customerPhone || null,
                  customerAddress: f.customerAddress || null,
                  customerGstin: f.customerGstin || null,
                  guests: Number(f.guests) || 0,
                  notes: f.notes || null,
                  ...(orderType !== "dine_in" && { source: f.source, sourceRef: f.sourceRef || null }),
                },
                "Saved"
              );
              setDialog(null);
            } catch (e) {
              toast((e as Error).message, "error");
            }
          }}
        />
      )}
      {dialog?.kind === "discount" && order && (
        <DiscountDialog
          initial={{ type: order.discountType, value: order.discountValue, reason: order.discountReason ?? "" }}
          itemsTotal={totals.itemsTotal}
          offers={offers}
          offerContext={{ type: order.type, timezone: settings.timezone, today: settings.today }}
          currentOfferId={order.offerId}
          handLimit={discountLimit(user)}
          onApplyOffer={async (o) => {
            await patchOrder(o, "offerId" in o && o.offerId === null ? "Offer removed" : "Offer applied");
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
          onSave={async (d) => {
            await patchOrder({ discountType: d.type, discountValue: d.value, discountReason: d.reason || null }, d.value ? "Discount applied" : "Discount removed");
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "points" && order && known && (
        <PointsDialog
          balance={known.points}
          minRedeem={settings.loyaltyMinRedeem}
          maxUsable={totals.itemsTotal - (totals.discount - totals.pointsDiscount)}
          initial={order.pointsRedeemed}
          onClose={() => setDialog(null)}
          onSave={async (points) => {
            try {
              await patchOrder({ pointsRedeemed: points }, points ? `${points} points used` : "Points removed");
              setDialog(null);
            } catch (e) {
              toast((e as Error).message, "error");
            }
          }}
        />
      )}
      {dialog?.kind === "rider" && order && (
        <NewRiderDialog
          canSave={isAdmin}
          onClose={() => setDialog(null)}
          onAdd={async (rider) => {
            // Owners keep the rider in Settings for next time; cashiers just note them on this order.
            if (isAdmin && !riders.some((r) => r.name.toLowerCase() === rider.name.toLowerCase())) {
              const r = await api<{ settings: SettingsDTO }>("/api/settings", { method: "PATCH", body: { deliveryRiders: [...riders, rider] } }).catch((e) => {
                toast((e as Error).message, "error");
                return null;
              });
              if (r) setSettings(r.settings);
            }
            setDialog(null);
            await delivery({ riderName: rider.name }, `${rider.name} will deliver`);
          }}
        />
      )}
      {dialog?.kind === "charges" && order && (
        <ChargesDialog
          initial={{ packingCharge: order.packingCharge, deliveryCharge: order.deliveryCharge }}
          isDelivery={orderType === "delivery"}
          onClose={() => setDialog(null)}
          onSave={async (c) => {
            try {
              await patchOrder(c, "Charges saved");
              setDialog(null);
            } catch (e) {
              toast((e as Error).message, "error");
            }
          }}
        />
      )}
      {dialog?.kind === "service" && order && (
        <ServiceChargeDialog
          current={order.serviceChargePercent}
          usual={settings.serviceChargePercent}
          onClose={() => setDialog(null)}
          onSave={async (percent) => {
            await patchOrder({ serviceChargePercent: percent }, percent ? `Service charge ${percent}%` : "Service charge removed");
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "repay" && order && (
        <PaymentDialog
          total={order.totals.total}
          upiId={null}
          payeeName={settings.restaurantName}
          currency={settings.currency}
          initialRows={order.payments}
          title={`Change payment mode · ${formatCurrency(order.totals.total)}`}
          submitLabel="Save payment mode"
          billLabel={`Bill ${order.billNumber} · paid ${order.payments.map((p) => `${label(p.method)} ${formatCurrency(p.amount)}`).join(" + ")}`}
          onClose={() => setDialog(null)}
          onPay={async (payments) => {
            const r = await api<{ order: OrderDTO; dayClosed: boolean }>(`/api/orders/${order.id}/payments`, { method: "PUT", body: { payments } });
            setOrder(r.order);
            setDialog(null);
            toast(r.dayClosed ? "Payment mode changed. That day was already closed: its cash count stays as it was." : "Payment mode changed", r.dayClosed ? "info" : "success");
          }}
        />
      )}
      {dialog?.kind === "einvoice" && order && <EInvoiceDialog orderId={order.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === "creditNote" && order && (
        <CreditNoteDialog
          order={order}
          onClose={() => setDialog(null)}
          onDone={async (note) => {
            setDialog(null);
            window.open(`/print/credit-note/${note.id}?auto=1`, "_blank", "noopener");
            try {
              const r = await api<{ order: OrderDTO }>(`/api/orders/${order.id}`);
              setOrder(r.order);
            } catch {
              // the note is saved; the screen refreshes on its next load
            }
            toast(`Credit note ${note.noteNumber}: ${formatCurrency(note.total)} given back`, "success");
          }}
        />
      )}
      {dialog?.kind === "editBill" && order && (
        <EditBillDialog
          billNumber={order.billNumber}
          items={activeItems}
          menu={allItems}
          discount={order.totals.discount}
          discountEditable={!order.offerId && !order.pointsRedeemed}
          total={order.totals.total}
          onClose={() => setDialog(null)}
          onSave={async (body) => {
            const r = await api<{ order: OrderDTO; totalBefore: number; totalAfter: number; dayClosed: boolean }>(`/api/orders/${order.id}/edit`, { method: "POST", body });
            setOrder(r.order);
            setDialog(null);
            toast(
              `Bill ${order.billNumber} changed: ${formatCurrency(r.totalBefore)} → ${formatCurrency(r.totalAfter)}${r.dayClosed ? ". That day was already closed: its cash count stays as it was." : ""}`,
              r.dayClosed ? "info" : "success"
            );
          }}
        />
      )}
      {dialog?.kind === "move" && (
        <MoveTableDialog
          tables={dialog.tables}
          current={order?.tableId ?? null}
          onClose={() => setDialog(null)}
          onMove={async (tableId) => {
            try {
              await patchOrder({ tableId }, "Order moved");
              setDialog(null);
            } catch (e) {
              toast((e as Error).message, "error");
            }
          }}
        />
      )}
      {dialog?.kind === "transfer" && order && (
        <TransferDialog items={activeItems} tables={dialog.tables} currentTableId={order.activeTableId} onClose={() => setDialog(null)} onTransfer={transfer} />
      )}
      {dialog?.kind === "pay" && order && (
        <PaymentDialog
          total={order.totals.total}
          upiId={settings.upiId}
          payeeName={settings.restaurantName}
          currency={settings.currency}
          initialMethod={fromApp ? "online" : "cash"}
          billLabel={`${title} · Order #${order.number}${order.billNumber ? ` · Bill ${order.billNumber}` : ""}`}
          account={
            phone
              ? { name: known?.name || order.customerName || phone, balance: known?.balance ?? 0, creditLimit: known?.creditLimit ?? null, canGiveCredit: can(user, "payLater") }
              : null
          }
          autoUpi={settings.razorpayConnected ? { orderId: order.id, onPaid: upiPaid } : null}
          onClose={() => setDialog(null)}
          onPay={settle}
        />
      )}
      {dialog?.kind === "more" && (
        <Modal open onClose={() => setDialog(null)} title="More actions" size="sm">
          <div className="grid gap-2">
            {editable && (
              <Button variant="outline" className="justify-start" onClick={() => setDialog({ kind: "customer" })}>
                <User className="h-4 w-4" /> Customer & guests
              </Button>
            )}
            {editable && order && (
              <Button variant="outline" className="justify-start" onClick={openMove}>
                <ArrowRightLeft className="h-4 w-4" /> {orderType === "dine_in" ? "Move to another table" : "Seat at a table"}
              </Button>
            )}
            {editable && order && activeItems.length > 0 && (
              <Button variant="outline" className="justify-start" onClick={openTransfer}>
                <Split className="h-4 w-4" /> Split bill / move items to another table
              </Button>
            )}
            {order && sentItems.length > 0 && (
              <a href={`/print/kot/${order.id}?auto=1`} target="_blank" rel="noopener noreferrer">
                <Button variant="outline" className="w-full justify-start">
                  <Printer className="h-4 w-4" /> Print all kitchen tickets again
                </Button>
              </a>
            )}
            {order?.billNumber && (
              <a href={`/print/bill/${order.id}`} target="_blank" rel="noopener noreferrer">
                <Button variant="outline" className="w-full justify-start">
                  <ReceiptText className="h-4 w-4" /> View bill
                </Button>
              </a>
            )}
            {order?.shareToken && order.status !== "cancelled" && (
              <a href={whatsappLink(order.customerPhone, billMessage(order))} target="_blank" rel="noopener noreferrer">
                <Button variant="outline" className="w-full justify-start">
                  <MessageCircle className="h-4 w-4" /> Send bill on WhatsApp
                </Button>
              </a>
            )}
            {editable && order && can(user, "complimentary") && activeItems.length > 0 && (
              <Button variant="outline" className="justify-start text-violet-700" onClick={() => setComplimentary(!order.complimentary)}>
                <Gift className="h-4 w-4" /> {order.complimentary ? "Take off complimentary (charge the bill)" : "Complimentary (on the house)"}
              </Button>
            )}
            {order?.status === "settled" && can(user, "changePayment") && order.payments.length > 0 && !order.payments.some((p) => p.method === "account") && (
              <Button variant="outline" className="justify-start" onClick={() => setDialog({ kind: "repay" })}>
                <Wallet className="h-4 w-4" /> Change payment mode
              </Button>
            )}
            {order?.status === "settled" && isAdmin && settings.einvoiceEnabled && /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test((order.customerGstin ?? "").toUpperCase()) && (
              <Button variant="outline" className="justify-start" onClick={() => setDialog({ kind: "einvoice" })}>
                <ReceiptText className="h-4 w-4" /> E-invoice (IRN)
              </Button>
            )}
            {order?.status === "settled" && isAdmin && !order.complimentary && order.creditedTotal < order.totals.total - 0.005 && (
              <Button variant="outline" className="justify-start" onClick={() => setDialog({ kind: "creditNote" })}>
                <ReceiptText className="h-4 w-4" /> Credit note / give money back
              </Button>
            )}
            {order?.status === "settled" && isAdmin && !order.complimentary && !order.creditedTotal && order.source !== "zomato" && order.source !== "swiggy" && !order.payments.some((p) => p.method === "account" || p.method === "gift_card") && activeItems.length > 0 && (
              <Button variant="outline" className="justify-start" onClick={() => setDialog({ kind: "editBill" })}>
                <PencilLine className="h-4 w-4" /> Edit this paid bill
              </Button>
            )}
            <label className="flex cursor-pointer items-center gap-3 rounded-md border border-slate-200 px-4 py-2.5 text-sm">
              <input
                type="checkbox"
                checked={autoKot}
                onChange={(e) => {
                  setAutoKot(e.target.checked);
                  try {
                    localStorage.setItem(AUTO_KOT_KEY, e.target.checked ? "on" : "off");
                  } catch {
                    // private mode: the choice lasts until the page closes
                  }
                }}
                className="h-4 w-4 accent-primary-600"
              />
              Print kitchen ticket when sending (this device)
            </label>
            <label className="flex cursor-pointer items-center gap-3 rounded-md border border-slate-200 px-4 py-2.5 text-sm">
              <input
                type="checkbox"
                checked={billToStation}
                onChange={(e) => {
                  setBillToStation(e.target.checked);
                  try {
                    localStorage.setItem(BILL_STATION_KEY, e.target.checked ? "on" : "off");
                  } catch {
                    // private mode: the choice lasts until the page closes
                  }
                }}
                className="h-4 w-4 accent-primary-600"
              />
              <span>
                Send bills to the counter printer station (this device)
                {billToStation && !printing?.billOnline && <span className="block text-xs text-amber-700">No station prints bills right now: bills print here.</span>}
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-3 rounded-md border border-slate-200 px-4 py-2.5 text-sm">
              <input
                type="checkbox"
                checked={customerScreen}
                onChange={(e) => {
                  setCustomerScreen(e.target.checked);
                  try {
                    localStorage.setItem(CUSTOMER_SCREEN_KEY, e.target.checked ? "on" : "off");
                  } catch {
                    // private mode: the choice lasts until the page closes
                  }
                }}
                className="h-4 w-4 accent-primary-600"
              />
              <span>
                Show orders on the customer screen (this device)
                <a href="/customer-display" target="_blank" rel="noreferrer" className="ml-1 text-sm font-semibold text-primary-700 underline">open screen</a>
              </span>
            </label>
            {(editable || (order?.status === "settled" && isAdmin)) && (
              <Button variant="outline" className="justify-start text-red-700" onClick={cancelOrder}>
                <Ban className="h-4 w-4" /> {!order ? "Discard this order" : order.status === "settled" ? "Cancel this paid bill" : "Cancel order"}
              </Button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
