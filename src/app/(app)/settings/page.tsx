"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, KeyRound, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, EmptyState, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Tip, Toggle } from "@/components/ui";
import { useApp } from "@/components/app-provider";
import { BillSummary } from "@/components/pos/bill-summary";
import { BillDesigner } from "./bill-designer";
import { api } from "@/lib/client";
import { calculateBill } from "@/lib/billing";
import { formatDateTime, label } from "@/lib/utils";
import { parseList } from "@/lib/menu";
import { parseRiders } from "@/lib/riders";
import { DEFAULT_PERMISSIONS, RIGHTS, parsePermissions, type Permissions } from "@/lib/permissions";
import type { SettingsDTO } from "@/lib/types";

type Tab = "restaurant" | "tax" | "bill" | "loyalty" | "qr" | "online" | "kitchen" | "alerts" | "connect" | "staff" | "activity";
const TABS: Tab[] = ["restaurant", "tax", "bill", "loyalty", "qr", "online", "kitchen", "alerts", "connect", "staff", "activity"];

import { SaveBar, useSettingsForm } from "./form";
import { AlertsTab } from "./alerts-tab";
import { IntegrationsTab } from "./integrations-tab";
import { PrinterStationCard } from "./printer-station-card";

const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Kathmandu", "Asia/Dhaka", "Asia/Colombo", "Asia/Singapore", "Europe/London", "America/New_York", "Australia/Sydney"];


function RestaurantTab({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { form: f, set, save, saving, changed } = useSettingsForm(settings, onSaved, [
    "restaurantName",
    "legalName",
    "address",
    "city",
    "pincode",
    "phone",
    "email",
    "gstin",
    "fssai",
    "currency",
    "timezone",
  ]);
  const text = (k: keyof SettingsDTO) => ({ value: (f[k] as string | null) ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [k]: e.target.value } as Partial<SettingsDTO>) });
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Restaurant details" description="Printed at the top of every bill." />
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Restaurant name">
            <Input {...text("restaurantName")} required />
          </Field>
          <Field label="Registered business name" optional hint="If different, e.g. Sharma Foods Pvt Ltd">
            <Input {...text("legalName")} />
          </Field>
          <Field label="Address" optional className="sm:col-span-2">
            <Input {...text("address")} />
          </Field>
          <Field label="City" optional>
            <Input {...text("city")} />
          </Field>
          <Field label="PIN code" optional hint="Needed on GST e-invoices">
            <Input inputMode="numeric" maxLength={6} {...text("pincode")} />
          </Field>
          <Field label="Phone" optional>
            <Input type="tel" {...text("phone")} />
          </Field>
          <Field label="Email" optional>
            <Input type="email" {...text("email")} />
          </Field>
          <Field label="GSTIN" optional hint="15 characters, printed on tax invoices">
            <Input {...text("gstin")} maxLength={20} style={{ textTransform: "uppercase" }} />
          </Field>
          <Field label="FSSAI licence number" optional hint="14 digits. Printing it on bills is required for food businesses in India.">
            <Input {...text("fssai")} maxLength={20} inputMode="numeric" />
          </Field>
          <Field label="Currency" hint="3-letter code: INR, AED, USD…">
            <Input {...text("currency")} maxLength={3} style={{ textTransform: "uppercase" }} />
          </Field>
          <Field label="Time zone" hint="Decides when “today” starts for sales">
            <Select value={f.timezone as string} onChange={(e) => set({ timezone: e.target.value })}>
              {[...new Set([f.timezone as string, ...TIMEZONES])].map((z) => (
                <option key={z} value={z}>{z}</option>
              ))}
            </Select>
          </Field>
        </CardContent>
      </Card>
      <SaveBar saving={saving} changed={changed} onSave={save} />
      <Card>
        <CardHeader title="Backup: download all my data" description="Every bill, customer, dish, stock entry, expense and more — CSV files that open in Excel, and one complete JSON copy. Passwords and API keys are left out." />
        <CardContent>
          <a href="/api/backup" download>
            <Button variant="outline">
              <Download className="h-4 w-4" /> Download all data (ZIP)
            </Button>
          </a>
          <p className="mt-2 text-sm text-slate-500">Keep it somewhere safe, for example once a month. It can take a minute for a big restaurant.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function TaxTab({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { form: f, set, save, saving, changed } = useSettingsForm(settings, onSaved, [
    "taxMode",
    "taxName",
    "defaultTaxRate",
    "pricesIncludeTax",
    "serviceChargePercent",
    "packingCharge",
    "deliveryCharge",
    "roundOff",
    "billPrefix",
  ]);
  const example = calculateBill([{ price: 1000, quantity: 1, taxRate: Number(f.defaultTaxRate) || 0 }], {
    taxMode: f.taxMode as string,
    pricesIncludeTax: Boolean(f.pricesIncludeTax),
    serviceChargePercent: Number(f.serviceChargePercent) || 0,
    roundOff: Boolean(f.roundOff),
  });
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Tax" description="Changes apply to new orders. Bills already started keep the old rules." />
          <CardContent className="space-y-4">
            <Field label="How tax is shown">
              <Select value={f.taxMode as string} onChange={(e) => set({ taxMode: e.target.value })}>
                <option value="gst">GST — split into CGST + SGST (India)</option>
                <option value="simple">One tax line (VAT / sales tax)</option>
                <option value="none">No tax on bills</option>
              </Select>
            </Field>
            {f.taxMode !== "none" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Tax rate for dishes (%)" hint={f.taxMode === "gst" ? "Most restaurants: 5%. You can set a different rate on any dish." : "You can set a different rate on any dish."}>
                  <Input type="number" min={0} max={100} step="0.01" value={String(f.defaultTaxRate)} onChange={(e) => set({ defaultTaxRate: Number(e.target.value) })} />
                </Field>
                {f.taxMode === "simple" && (
                  <Field label="Tax name" hint="Printed on the bill, e.g. VAT">
                    <Input value={f.taxName as string} onChange={(e) => set({ taxName: e.target.value })} maxLength={20} />
                  </Field>
                )}
                <div className="sm:col-span-2">
                  <Toggle
                    checked={Boolean(f.pricesIncludeTax)}
                    onChange={(v) => set({ pricesIncludeTax: v })}
                    label="Menu prices already include tax"
                    description="On: a ₹105 dish costs the guest ₹105 (₹100 + ₹5 tax). Off: tax is added on top of the menu price."
                  />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Charges & bill numbers" />
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Service charge (%)" hint="0 for none. Added after discount; taxed like the food.">
              <Input type="number" min={0} max={50} step="0.01" value={String(f.serviceChargePercent)} onChange={(e) => set({ serviceChargePercent: Number(e.target.value) })} />
            </Field>
            <Field label="Packing charge (per takeaway / delivery order)" hint="0 for none. You can change it on any order.">
              <Input type="number" min={0} step="0.01" value={String(f.packingCharge)} onChange={(e) => set({ packingCharge: Number(e.target.value) })} />
            </Field>
            <Field label="Delivery charge (per delivery order)" hint="0 for free delivery. You can change it on any order.">
              <Input type="number" min={0} step="0.01" value={String(f.deliveryCharge)} onChange={(e) => set({ deliveryCharge: Number(e.target.value) })} />
            </Field>
            <Field label="Bill number prefix" optional hint={`Bills will be numbered ${(f.billPrefix as string) || ""}1, ${(f.billPrefix as string) || ""}2…`}>
              <Input value={f.billPrefix as string} onChange={(e) => set({ billPrefix: e.target.value })} maxLength={12} placeholder="e.g. SG/25-26/" />
            </Field>
            <div className="sm:col-span-2">
              <Toggle checked={Boolean(f.roundOff)} onChange={(v) => set({ roundOff: v })} label="Round off the total" description="₹1,049.50 becomes ₹1,050, so you don't deal with coins." />
            </div>
          </CardContent>
        </Card>
        <SaveBar saving={saving} changed={changed} onSave={save} />
      </div>
      <Card className="h-fit">
        <CardHeader title="Example" description="A ₹1,000 order with these settings" />
        <CardContent>
          <BillSummary
            totals={example}
            taxMode={f.taxMode as string}
            taxName={f.taxName as string}
            pricesIncludeTax={Boolean(f.pricesIncludeTax)}
            serviceChargePercent={Number(f.serviceChargePercent) || 0}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function LoyaltyTab({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { form: f, set, save, saving, changed } = useSettingsForm(settings, onSaved, ["loyaltyEnabled", "loyaltyEarnPercent", "loyaltyMinRedeem"]);
  const earn = Number(f.loyaltyEarnPercent) || 0;
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Loyalty points"
          description="Bring guests back: every paid bill with a phone number earns points, and points can be used as money off a later bill. 1 point = ₹1."
        />
        <CardContent className="space-y-4">
          <Toggle checked={Boolean(f.loyaltyEnabled)} onChange={(v) => set({ loyaltyEnabled: v })} label="Give loyalty points" description="Customers are saved from the phone number on their bill, whether this is on or off." />
          {f.loyaltyEnabled && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Points earned (% of the bill)" hint={`A ₹1,000 bill earns ${Math.floor(earn * 10)} points`}>
                <Input type="number" min={0} max={100} step="0.5" value={String(f.loyaltyEarnPercent)} onChange={(e) => set({ loyaltyEarnPercent: Number(e.target.value) })} />
              </Field>
              <Field label="Points needed before they can be used" hint="So small balances are not used on every bill">
                <Input type="number" min={0} step="1" value={String(f.loyaltyMinRedeem)} onChange={(e) => set({ loyaltyMinRedeem: Number(e.target.value) })} />
              </Field>
            </div>
          )}
        </CardContent>
      </Card>
      <Tip>
        On the order screen, add the customer&apos;s phone number. The cashier sees their points and can tap “Use points”. After payment, send the bill on WhatsApp: it shows the points they earned.
      </Tip>
      <SaveBar saving={saving} changed={changed} onSave={save} />
    </div>
  );
}

function KitchenTab({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { toast } = useApp();
  const saved = parseList(settings.kitchenStations);
  const [stations, setStations] = useState<string[]>(saved);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const changed = JSON.stringify(stations) !== JSON.stringify(saved);
  function add() {
    const n = name.trim();
    if (!n) return;
    if (stations.some((s) => s.toLowerCase() === n.toLowerCase())) return toast(`${n} is already a station`, "info");
    setStations([...stations, n]);
    setName("");
  }
  async function save() {
    setSaving(true);
    try {
      const r = await api<{ settings: SettingsDTO }>("/api/settings", { method: "PATCH", body: { kitchenStations: stations } });
      onSaved(r.settings);
      toast("Kitchen stations saved");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-6">
      <PrinterStationCard settings={settings} onSaved={onSaved} />
      <Card>
        <CardHeader
          title="Kitchen stations"
          description="When different people cook different things — tandoor, Chinese, bar, desserts — each station gets its own kitchen ticket with only its dishes, and can show only its dishes on its kitchen screen."
        />
        <CardContent className="space-y-4">
          {stations.length === 0 ? (
            <p className="text-sm text-slate-500">No stations: every dish goes on one kitchen ticket. That is right for most small kitchens.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
              <li className="flex items-center justify-between px-3 py-2 text-sm text-slate-500">Main kitchen <span className="text-xs">for categories without a station</span></li>
              {stations.map((st, i) => (
                <li key={st} className="flex items-center justify-between gap-2 px-3 py-2 text-sm font-semibold">
                  {st}
                  <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setStations(stations.filter((_, j) => j !== i))} aria-label={`Remove ${st}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="e.g. Tandoor, Bar, Chinese" maxLength={30} aria-label="New station name" />
            <Button variant="outline" onClick={add} disabled={!name.trim()}>Add station</Button>
          </div>
        </CardContent>
      </Card>
      <Tip>
        Then open <b>Menu</b>, choose a category and pick its station (for example Breads → Tandoor, Beverages → Bar). Each station&apos;s ticket prints on its own slip; on a station&apos;s kitchen screen tap its name at the top.
      </Tip>
      <SaveBar saving={saving} changed={changed} onSave={save} />
      <Card>
        <CardHeader
          title="Token screen for takeaway"
          description="Put a TV or tablet where guests wait. It shows takeaway and delivery order numbers as Preparing, then Ready — with a sound and a voice saying the number. The number is printed big on takeaway bills."
        />
        <CardContent>
          <a href="/display" target="_blank" rel="noopener noreferrer">
            <Button variant="outline">Open the token screen</Button>
          </a>
          <p className="mt-2 text-sm text-slate-500">Sign in on the TV with a kitchen account, open this page and tap “Tap to turn sound on”. Orders show as ready when the kitchen marks them ready, and go away when they are marked served.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function LinkBox({ url, label: text }: { url: string; label: string }) {
  const { toast } = useApp();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-slate-50 px-3 py-2">
      <span className="text-sm font-semibold text-slate-700">{text}</span>
      <code className="min-w-0 flex-1 truncate text-sm text-slate-600">{url}</code>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          navigator.clipboard?.writeText(url).then(() => toast("Link copied"), () => toast(url, "info"));
        }}
      >
        Copy link
      </Button>
      <a href={url} target="_blank" rel="noopener noreferrer">
        <Button size="sm" variant="outline">Open</Button>
      </a>
    </div>
  );
}

function OnlineTab({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { form: f, set, save, saving, changed } = useSettingsForm(settings, onSaved, ["onlineOrderingEnabled", "onlineDeliveryEnabled", "onlineMinOrder", "onlineBookingEnabled"]);
  const [slug, setSlug] = useState<string | null>(null);
  useEffect(() => {
    api<{ slug: string }>("/api/settings/slug").then((r) => setSlug(r.slug), () => null);
  }, []);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Order online from your own link" description="Guests order takeaway (and delivery) from your link on Instagram, Google Maps or WhatsApp — no commission. Orders appear on the Tables screen for you to accept." />
        <CardContent className="space-y-4">
          <Toggle checked={Boolean(f.onlineOrderingEnabled)} onChange={(v) => set({ onlineOrderingEnabled: v })} label="Take online orders" description="Guests pay at pickup or delivery (cash or UPI). You accept each order before it goes to the kitchen." />
          {f.onlineOrderingEnabled && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Toggle checked={Boolean(f.onlineDeliveryEnabled)} onChange={(v) => set({ onlineDeliveryEnabled: v })} label="Also deliver" description="Otherwise pickup only. Your delivery charge is added." />
              <Field label="Minimum order (₹)" hint="0 for none">
                <Input type="number" min={0} step="1" value={String(f.onlineMinOrder ?? 0)} onChange={(e) => set({ onlineMinOrder: Number(e.target.value) })} />
              </Field>
            </div>
          )}
          {slug && settings.onlineOrderingEnabled && (
            <>
              <LinkBox url={`${origin}/m/${slug}?order=1`} label="Ordering link" />
              <LinkBox url={`${origin}/m/${slug}?kiosk=1`} label="Self-order kiosk" />
              <p className="text-sm text-slate-500">Open the kiosk link on a tablet at the counter: guests order takeaway themselves, get a number and pay at the counter.</p>
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Table booking link" description="Guests ask for a table from your link. Requests appear in Reservations for you to confirm on WhatsApp." />
        <CardContent className="space-y-4">
          <Toggle checked={Boolean(f.onlineBookingEnabled)} onChange={(v) => set({ onlineBookingEnabled: v })} label="Take booking requests" />
          {slug && settings.onlineBookingEnabled && <LinkBox url={`${origin}/r/${slug}`} label="Booking link" />}
        </CardContent>
      </Card>
      <SaveBar saving={saving} changed={changed} onSave={save} />
      {(!settings.onlineOrderingEnabled || !settings.onlineBookingEnabled) && <p className="text-sm text-slate-500">Links appear here after you switch them on and save.</p>}
      <RidersCard settings={settings} onSaved={onSaved} />
      <CommissionCard settings={settings} onSaved={onSaved} />
    </div>
  );
}

function CommissionCard({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { toast } = useApp();
  const initial = (() => {
    try {
      return JSON.parse(settings.appCommission || "{}") as Record<string, number>;
    } catch {
      return {};
    }
  })();
  const [values, setValues] = useState<Record<string, string>>({ zomato: String(initial.zomato ?? ""), swiggy: String(initial.swiggy ?? ""), app: String(initial.app ?? "") });
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    try {
      const body = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)]));
      const r = await api<{ settings: SettingsDTO }>("/api/settings", { method: "PATCH", body: { appCommission: body } });
      onSaved(r.settings);
      toast("Commission saved");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card>
      <CardHeader title="What the apps keep" description="The commission % Zomato, Swiggy and other apps take. Reports then show roughly what you get paid for app orders." />
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          {(["zomato", "swiggy", "app"] as const).map((k) => (
            <Field key={k} label={`${label(k)} %`}>
              <Input type="number" min={0} max={60} step="0.5" value={values[k]} onChange={(e) => setValues({ ...values, [k]: e.target.value })} placeholder="e.g. 25" />
            </Field>
          ))}
        </div>
        <Button variant="outline" loading={saving} onClick={save}>Save commission</Button>
      </CardContent>
    </Card>
  );
}

function RidersCard({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { toast } = useApp();
  const saved = parseRiders(settings.deliveryRiders);
  const [riders, setRiders] = useState(saved);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  async function save(next: typeof riders) {
    setSaving(true);
    try {
      const r = await api<{ settings: SettingsDTO }>("/api/settings", { method: "PATCH", body: { deliveryRiders: next } });
      onSaved(r.settings);
      setRiders(next);
      toast("Riders saved");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card>
      <CardHeader title="Delivery riders" description="Choose the rider on a delivery order, mark it out for delivery and delivered. Reports show each rider's deliveries and the cash they collected." />
      <CardContent className="space-y-3">
        {riders.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
            {riders.map((r, i) => (
              <li key={r.name} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>
                  <b>{r.name}</b> {r.phone && <span className="text-slate-500">· {r.phone}</span>}
                </span>
                <Button size="sm" variant="ghost" className="text-red-600" disabled={saving} onClick={() => save(riders.filter((_, j) => j !== i))} aria-label={`Remove ${r.name}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rider name" aria-label="Rider name" className="w-48" maxLength={40} />
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" aria-label="Rider phone" className="w-44" maxLength={20} type="tel" />
          <Button
            variant="outline"
            disabled={!name.trim() || saving}
            onClick={() => {
              if (riders.some((r) => r.name.toLowerCase() === name.trim().toLowerCase())) return toast(`${name.trim()} is already a rider`, "info");
              save([...riders, { name: name.trim(), phone: phone.trim() }]);
              setName("");
              setPhone("");
            }}
          >
            Add rider
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function QrTab({ settings, onSaved }: { settings: SettingsDTO; onSaved: (s: SettingsDTO) => void }) {
  const { form: f, set, save, saving, changed } = useSettingsForm(settings, onSaved, ["qrMenuEnabled", "qrOrderingEnabled"]);
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="QR menu & table ordering" description="Print a QR code for each table. Guests scan it with their phone camera — no app needed." />
        <CardContent className="space-y-4">
          <Toggle
            checked={Boolean(f.qrMenuEnabled)}
            onChange={(v) => set({ qrMenuEnabled: v, ...(!v && { qrOrderingEnabled: false }) })}
            label="Guests can see the menu from a QR code"
            description="Your dishes, prices, veg marks and what is sold out today, always up to date. Table QR codes also let guests call a waiter or ask for the bill."
          />
          <Toggle
            checked={Boolean(f.qrOrderingEnabled)}
            onChange={(v) => set({ qrOrderingEnabled: v, ...(v && { qrMenuEnabled: true }) })}
            label="Guests can order from the table QR code"
            description="Their dishes appear on the table's order, marked “ordered by guest”. Staff check them and press Send to kitchen — nothing reaches the kitchen without staff."
          />
        </CardContent>
      </Card>
      <SaveBar saving={saving} changed={changed} onSave={save} />
      <Card>
        <CardHeader title="QR codes" description="One for each table, plus one for the menu only (for the entrance, counter or social media)." />
        <CardContent className="flex flex-wrap gap-2">
          <a href="/print/qr" target="_blank" rel="noopener noreferrer">
            <Button>Print QR codes</Button>
          </a>
        </CardContent>
      </Card>
    </div>
  );
}

interface StaffRow {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  createdAt: string;
  permissions: string;
}

/** What one cashier / captain may do. */
function RightsDialog({ staff, onClose, onSave }: { staff: StaffRow; onClose: () => void; onSave: (p: Permissions) => Promise<void> }) {
  const [p, setP] = useState<Permissions>(parsePermissions(staff.permissions));
  const [saving, setSaving] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={`What ${staff.name} may do`}
      description="Taking orders, sending them to the kitchen, printing bills and taking payment are always allowed."
      size="lg"
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={() => setP({ ...DEFAULT_PERMISSIONS })}>
            Back to the usual
          </Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            loading={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(p);
              } finally {
                setSaving(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Discounts by hand" hint="Offers you set up in Menu → Offers can always be applied">
          <Select value={String(p.discountMax)} onChange={(e) => setP({ ...p, discountMax: Number(e.target.value) })}>
            <option value="0">Not allowed</option>
            {[5, 10, 15, 20, 25, 50].map((n) => (
              <option key={n} value={n}>Up to {n}%</option>
            ))}
            <option value="100">Any discount</option>
          </Select>
        </Field>
        <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {RIGHTS.map((r) => (
            <label key={r.key} className="flex cursor-pointer items-start gap-3 px-4 py-3">
              <input type="checkbox" checked={p[r.key]} onChange={(e) => setP({ ...p, [r.key]: e.target.checked })} className="mt-1 h-4 w-4 accent-primary-600" />
              <span>
                <span className="block font-semibold text-slate-800">{r.label}</span>
                {r.hint && <span className="text-sm text-slate-500">{r.hint}</span>}
              </span>
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function StaffTab() {
  const { toast, confirm, user } = useApp();
  const [staff, setStaff] = useState<StaffRow[] | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "staff" });
  const [resetFor, setResetFor] = useState<StaffRow | null>(null);
  const [rightsFor, setRightsFor] = useState<StaffRow | null>(null);
  const [newPassword, setNewPassword] = useState("");

  const load = useCallback(() => {
    api<StaffRow[]>("/api/staff").then(setStaff).catch(() => setStaff([]));
  }, []);
  useEffect(() => load(), [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("/api/staff", { body: form });
      toast(`${form.name} can now sign in`);
      setAddOpen(false);
      setForm({ name: "", email: "", password: "", role: "staff" });
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  async function update(s: StaffRow, body: Record<string, unknown>, msg: string) {
    try {
      await api(`/api/staff/${s.id}`, { method: "PUT", body });
      toast(msg);
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  async function remove(s: StaffRow) {
    const ok = await confirm({ title: `Remove ${s.name}?`, message: "They will no longer be able to sign in. Their past actions stay in the activity history.", confirmText: "Remove", danger: true });
    if (!ok) return;
    try {
      await api(`/api/staff/${s.id}`, { method: "DELETE" });
      toast("Staff account removed");
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  if (!staff) return <Loading />;
  return (
    <Card>
      <CardHeader
        title="Staff accounts"
        description="Give each cashier and captain their own sign-in, so you can see who did what. They take orders and bills, but cannot see reports or change the menu or settings. Use Rights to choose discounts, cancelling, reprints and more for each one."
        action={
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <UserPlus className="h-4 w-4" /> Add staff
          </Button>
        }
      />
      <ul className="divide-y divide-slate-100">
        {staff.map((s) => (
          <li key={s.id} className="flex flex-col gap-2 px-5 py-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                {s.name} {s.id === user.id && <Badge variant="info">You</Badge>} {!s.active && <Badge variant="danger">Disabled</Badge>}
              </p>
              <p className="text-sm text-slate-500">
                {s.email} · {label(s.role)}
              </p>
            </div>
            {s.id !== user.id && (
              <div className="flex flex-wrap gap-2">
                <Select value={s.role} onChange={(e) => update(s, { role: e.target.value }, "Access changed")} className="min-h-9 w-48 py-1 text-sm" aria-label="Access">
                  <option value="staff">Cashier / Captain</option>
                  <option value="admin">Owner / Manager</option>
                  <option value="kitchen">Kitchen screen only</option>
                </Select>
                {s.role === "staff" && (
                  <Button size="sm" variant="outline" onClick={() => setRightsFor(s)}>
                    <ShieldCheck className="h-4 w-4" /> Rights
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => (setResetFor(s), setNewPassword(""))}>
                  <KeyRound className="h-4 w-4" /> Reset password
                </Button>
                <Button size="sm" variant="outline" onClick={() => update(s, { active: !s.active }, s.active ? "Account disabled" : "Account enabled")}>
                  {s.active ? "Disable" : "Enable"}
                </Button>
                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => remove(s)} aria-label={`Remove ${s.name}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add a staff member">
        <form onSubmit={add} className="space-y-4">
          <Field label="Name">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus />
          </Field>
          <Field label="Email (used to sign in)">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </Field>
          <Field label="Password" hint="At least 8 characters. They can change it later in My account.">
            <Input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} />
          </Field>
          <Field label="Access">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="staff">Cashier / Captain — orders, KOT, bills, payments</option>
              <option value="admin">Owner / Manager — everything incl. reports, menu & settings</option>
              <option value="kitchen">Kitchen — only the kitchen screen (for a tablet in the kitchen)</option>
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">Add staff</Button>
          </div>
        </form>
      </Modal>

      {rightsFor && (
        <RightsDialog
          staff={rightsFor}
          onClose={() => setRightsFor(null)}
          onSave={async (permissions) => {
            await update(rightsFor, { permissions }, `${rightsFor.name}'s rights saved`);
            setRightsFor(null);
          }}
        />
      )}

      <Modal
        open={!!resetFor}
        onClose={() => setResetFor(null)}
        title={`New password for ${resetFor?.name ?? ""}`}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setResetFor(null)}>Cancel</Button>
            <Button
              disabled={newPassword.length < 8}
              onClick={async () => {
                if (resetFor) await update(resetFor, { password: newPassword }, "Password changed. Tell the staff member their new password.");
                setResetFor(null);
              }}
            >
              Save password
            </Button>
          </>
        }
      >
        <Field label="New password" hint="At least 8 characters.">
          <Input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </Card>
  );
}

function AttendanceCard() {
  const { settings } = useApp();
  const [month, setMonth] = useState(settings.today.slice(0, 7));
  const [data, setData] = useState<{ people: Array<{ staffId: string; name: string; days: number; hours: number; onShift: boolean }>; rows: Array<{ id: string; staffName: string; date: string; inAt: string; outAt: string | null }> } | null>(null);
  useEffect(() => {
    setData(null);
    api<NonNullable<typeof data>>(`/api/attendance?month=${month}`).then(setData, () => setData({ people: [], rows: [] }));
  }, [month]);
  const time = (d: string) => formatDateTime(d, settings.timezone).split(", ").pop();
  return (
    <Card>
      <CardHeader
        title="Attendance"
        description="Staff tap “Start my shift” and “End” in the menu on the left. See days worked and hours for salaries."
        action={<Input type="month" value={month} max={settings.today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="min-h-9 w-44 py-1" aria-label="Month" />}
      />
      <CardContent>
        {!data ? (
          <Loading />
        ) : data.people.length === 0 ? (
          <p className="text-sm text-slate-500">No shifts in this month yet.</p>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-sm text-slate-500">
                  <th className="py-2 font-semibold">Staff</th>
                  <th className="py-2 text-right font-semibold">Days worked</th>
                  <th className="py-2 text-right font-semibold">Hours</th>
                </tr>
              </thead>
              <tbody>
                {data.people.map((p) => (
                  <tr key={p.staffId} className="border-b border-slate-100">
                    <td className="py-2 font-semibold">
                      {p.name} {p.onShift && <Badge variant="success">On shift now</Badge>}
                    </td>
                    <td className="py-2 text-right">{p.days}</td>
                    <td className="py-2 text-right">{p.hours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold text-slate-600">Every shift ({data.rows.length})</summary>
              <ul className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto">
                {data.rows.map((r) => (
                  <li key={r.id} className="flex justify-between py-1.5">
                    <span>{r.staffName} · {r.date}</span>
                    <span className="text-slate-600">
                      {time(r.inAt)} – {r.outAt ? time(r.outAt) : "still on"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ActivityTab() {
  const { settings } = useApp();
  const [items, setItems] = useState<Array<{ id: string; staffName: string; action: string; details: string | null; createdAt: string }>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback((after?: string) => {
    setLoading(true);
    api<{ items: typeof items; nextCursor: string | null }>(`/api/activity${after ? `?cursor=${after}` : ""}`)
      .then((r) => {
        setItems((prev) => (after ? [...prev, ...r.items] : r.items));
        setCursor(r.nextCursor);
      })
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => load(), [load]);

  const risky = /cancel|removed item|discount/i;
  return (
    <Card>
      <CardHeader title="Activity history" description="Every order, kitchen ticket, bill, payment, discount, cancellation and change — and who did it." />
      {items.length === 0 && !loading ? (
        <div className="p-5"><EmptyState title="No activity yet" /></div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((a) => (
            <li key={a.id} className="flex flex-col gap-0.5 px-5 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span>
                <b>{a.staffName}</b> — <span className={risky.test(a.action) ? "font-semibold text-red-700" : ""}>{a.action}</span>
                {a.details && <span className="text-slate-500">: {a.details}</span>}
              </span>
              <span className="shrink-0 text-xs text-slate-400">{formatDateTime(a.createdAt, settings.timezone)}</span>
            </li>
          ))}
        </ul>
      )}
      {cursor && (
        <div className="p-4 text-center">
          <Button variant="outline" loading={loading} onClick={() => load(cursor)}>Show older</Button>
        </div>
      )}
    </Card>
  );
}

function SettingsView() {
  const { isAdmin } = useApp();
  const router = useRouter();
  const sp = useSearchParams();
  const requested = sp.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(requested && TABS.includes(requested) ? requested : "restaurant");
  const [settings, setSettings] = useState<SettingsDTO | null>(null);

  useEffect(() => {
    api<{ settings: SettingsDTO }>("/api/settings").then((r) => setSettings(r.settings));
  }, []);

  if (!isAdmin) return <Tip tone="warning">Only the owner / manager can change settings.</Tip>;
  if (!settings) return <Loading />;

  // The sidebar shows the name and logo; refresh it when they change.
  const saved = (s: SettingsDTO) => {
    const shellChanged = s.restaurantName !== settings.restaurantName || s.logoUrl !== settings.logoUrl || s.currency !== settings.currency;
    setSettings(s);
    if (shellChanged) router.refresh();
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Your restaurant's details, tax, bill design and staff." />
      <Tabs<Tab>
        value={tab}
        onChange={(t) => {
          setTab(t);
          window.history.replaceState(null, "", `/settings?tab=${t}`);
        }}
        tabs={[
          { value: "restaurant", label: "Restaurant" },
          { value: "tax", label: "Tax & charges" },
          { value: "bill", label: "Bill design" },
          { value: "loyalty", label: "Loyalty" },
          { value: "qr", label: "QR menu" },
          { value: "online", label: "Online & delivery" },
          { value: "kitchen", label: "Kitchen" },
          { value: "alerts", label: "Owner alerts" },
          { value: "connect", label: "UPI & Zomato / Swiggy" },
          { value: "staff", label: "Staff" },
          { value: "activity", label: "Activity history" },
        ]}
      />
      {tab === "restaurant" && <RestaurantTab key={settings.id + "r"} settings={settings} onSaved={saved} />}
      {tab === "tax" && <TaxTab key={settings.id + "t"} settings={settings} onSaved={saved} />}
      {tab === "bill" && <BillDesigner settings={settings} onChange={saved} />}
      {tab === "loyalty" && <LoyaltyTab key={settings.id + "l"} settings={settings} onSaved={saved} />}
      {tab === "qr" && <QrTab key={settings.id + "q"} settings={settings} onSaved={saved} />}
      {tab === "kitchen" && <KitchenTab key={settings.id + "k"} settings={settings} onSaved={saved} />}
      {tab === "online" && <OnlineTab key={settings.id + "o"} settings={settings} onSaved={saved} />}
      {tab === "alerts" && <AlertsTab key={settings.id + "a"} settings={settings} onSaved={saved} />}
      {tab === "connect" && <IntegrationsTab key={settings.id + "c"} settings={settings} onSaved={saved} />}
      {tab === "staff" && (
        <div className="space-y-6">
          <StaffTab />
          <AttendanceCard />
        </div>
      )}
      {tab === "activity" && <ActivityTab />}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <SettingsView />
    </Suspense>
  );
}
