"use client";

import { useMemo, useState } from "react";
import { Minus, Plus, RotateCcw, Search, X } from "lucide-react";
import { Button, Field, Input, Modal, Select, Textarea, Tip } from "@/components/ui";
import { round2 } from "@/lib/billing";
import { parseVariants, priceFor } from "@/lib/menu";
import { cn, formatCurrency } from "@/lib/utils";
import type { MenuItemDTO, OrderItemDTO } from "@/lib/types";

export interface EditBillBody {
  lines: Array<{ itemId: string; quantity: number; price: number }>;
  add: Array<{ menuItemId: string; variant: string | null; quantity: number; price: number }>;
  discount?: number;
  reason: string;
}

interface AddRow {
  key: number;
  dish: MenuItemDTO;
  variant: string | null;
  quantity: number;
  price: string;
}

const num = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? NaN : Number(s));

/**
 * An owner / manager corrects a paid bill (also after the day was closed): quantities, prices,
 * dishes taken off or added, and the discount. The bill keeps its number; every change is kept in
 * Reports → Bill edits and the activity history.
 */
export function EditBillDialog({
  billNumber,
  items,
  menu,
  discount,
  discountEditable,
  total,
  onClose,
  onSave,
}: {
  billNumber: string | null;
  items: OrderItemDTO[];
  menu: MenuItemDTO[];
  discount: number;
  discountEditable: boolean;
  total: number;
  onClose: () => void;
  onSave: (body: EditBillBody) => Promise<void>;
}) {
  const [rows, setRows] = useState<Record<string, { quantity: number; price: string }>>(() =>
    Object.fromEntries(items.map((i) => [i.id, { quantity: i.quantity, price: String(i.price) }]))
  );
  const [adds, setAdds] = useState<AddRow[]>([]);
  const [search, setSearch] = useState("");
  const [discountText, setDiscountText] = useState(String(discount));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return menu.filter((m) => m.name.toLowerCase().includes(q) || m.shortCode?.toLowerCase() === q).slice(0, 6);
  }, [menu, search]);

  const changedLines = items.filter((i) => rows[i.id].quantity !== i.quantity || Math.abs(round2(num(rows[i.id].price)) - i.price) > 0.001);
  const newDiscount = num(discountText);
  const discountChanged = discountEditable && Number.isFinite(newDiscount) && Math.abs(round2(newDiscount) - discount) > 0.001;
  const changeCount = changedLines.length + adds.length + (discountChanged ? 1 : 0);

  const before = round2(items.reduce((s, i) => s + i.price * i.quantity, 0));
  const after = round2(
    items.reduce((s, i) => s + (num(rows[i.id].price) || 0) * rows[i.id].quantity, 0) + adds.reduce((s, a) => s + (num(a.price) || 0) * a.quantity, 0)
  );
  const left = items.filter((i) => rows[i.id].quantity > 0).length + adds.length;
  const invalid =
    items.some((i) => !(num(rows[i.id].price) >= 0)) ||
    adds.some((a) => !(num(a.price) >= 0) || (parseVariants(a.dish.variants).length > 0 && !a.variant)) ||
    (discountEditable && !(newDiscount >= 0)) ||
    left === 0;

  function setQty(id: string, quantity: number) {
    setRows((r) => ({ ...r, [id]: { ...r[id], quantity: Math.max(0, Math.min(999, quantity)) } }));
  }

  function addDish(dish: MenuItemDTO) {
    const portions = parseVariants(dish.variants);
    const variant = portions[0]?.name ?? null;
    setAdds((a) => [...a, { key: Date.now() + Math.random(), dish, variant, quantity: 1, price: String(priceFor(dish, variant) ?? dish.price) }]);
    setSearch("");
  }

  async function save() {
    setError("");
    if (reason.trim().length < 3) return setError("Write why the bill is being changed.");
    setBusy(true);
    try {
      await onSave({
        lines: changedLines.map((i) => ({ itemId: i.id, quantity: rows[i.id].quantity, price: round2(num(rows[i.id].price)) })),
        add: adds.map((a) => ({ menuItemId: a.dish.id, variant: a.variant, quantity: a.quantity, price: round2(num(a.price)) })),
        ...(discountChanged && { discount: round2(newDiscount) }),
        reason: reason.trim(),
      });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Edit bill ${billNumber ?? ""}`}
      description="Correct a wrong bill: quantities, prices, dishes and discount. The bill keeps its number; who changed what and why goes to Activity and Reports → Bill edits."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={busy || invalid || changeCount === 0}>
            Save {changeCount ? `${changeCount} change${changeCount === 1 ? "" : "s"}` : "changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {items.map((i) => {
            const row = rows[i.id];
            const gone = row.quantity === 0;
            const changed = changedLines.includes(i);
            return (
              <li key={i.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2", changed && !gone && "bg-amber-50", gone && "bg-red-50")}>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate font-medium text-slate-900", gone && "text-red-700 line-through")}>
                    {i.name}
                    {i.variant ? <span className="text-slate-500"> ({i.variant})</span> : null}
                  </p>
                  <p className="text-sm text-slate-500">
                    was {i.quantity} × {formatCurrency(i.price)}
                    {gone && <span className="font-semibold text-red-700"> · will be removed</span>}
                  </p>
                </div>
                {gone ? (
                  <Button size="sm" variant="outline" onClick={() => setQty(i.id, i.quantity)}>
                    <RotateCcw className="h-4 w-4" /> Undo
                  </Button>
                ) : (
                  <>
                    <Stepper value={row.quantity} onChange={(q) => setQty(i.id, q)} label={i.name} min={0} />
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      aria-label={`Price of ${i.name}`}
                      className="w-24 text-right"
                      value={row.price}
                      onChange={(e) => setRows((r) => ({ ...r, [i.id]: { ...r[i.id], price: e.target.value } }))}
                    />
                    <Button size="sm" variant="ghost" aria-label={`Remove ${i.name}`} onClick={() => setQty(i.id, 0)} className="text-red-700">
                      <X className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </li>
            );
          })}
          {adds.map((a) => {
            const portions = parseVariants(a.dish.variants);
            return (
              <li key={a.key} className="flex flex-wrap items-center gap-3 bg-emerald-50 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">{a.dish.name}</p>
                  <p className="text-sm font-semibold text-emerald-800">will be added</p>
                </div>
                {portions.length > 0 && (
                  <Select
                    aria-label={`Portion of ${a.dish.name}`}
                    className="w-32"
                    value={a.variant ?? ""}
                    onChange={(e) =>
                      setAdds((list) => list.map((x) => (x.key === a.key ? { ...x, variant: e.target.value, price: String(priceFor(x.dish, e.target.value) ?? x.price) } : x)))
                    }
                  >
                    {portions.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                )}
                <Stepper value={a.quantity} onChange={(q) => setAdds((list) => list.map((x) => (x.key === a.key ? { ...x, quantity: Math.max(1, Math.min(999, q)) } : x)))} label={a.dish.name} min={1} />
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  aria-label={`Price of ${a.dish.name}`}
                  className="w-24 text-right"
                  value={a.price}
                  onChange={(e) => setAdds((list) => list.map((x) => (x.key === a.key ? { ...x, price: e.target.value } : x)))}
                />
                <Button size="sm" variant="ghost" aria-label={`Don't add ${a.dish.name}`} onClick={() => setAdds((list) => list.filter((x) => x.key !== a.key))}>
                  <X className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>

        <div className="relative">
          <div className="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2">
            <Search className="h-4 w-4 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Add a dish that was missed — type its name or short code" className="w-full bg-transparent outline-none" aria-label="Add a dish" />
          </div>
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg">
              {matches.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => addDish(m)} className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-slate-50">
                    <span>{m.name}</span>
                    <span className="text-sm text-slate-500">{parseVariants(m.variants).length ? "portions" : formatCurrency(m.price)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-1 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <p className="flex justify-between">
            <span>Dishes total</span>
            <span>
              {formatCurrency(before)}
              {after !== before && <b> → {formatCurrency(after)}</b>}
            </span>
          </p>
          {discountEditable ? (
            <label className="flex items-center justify-between gap-3">
              <span>Discount (₹)</span>
              <Input type="number" min={0} step="0.01" inputMode="decimal" aria-label="Discount" className="w-28 text-right" value={discountText} onChange={(e) => setDiscountText(e.target.value)} />
            </label>
          ) : (
            discount > 0 && <p className="text-slate-500">Discount {formatCurrency(discount)} came from an offer or loyalty points and stays as it is.</p>
          )}
        </div>
        <Tip>
          The bill total ({formatCurrency(total)} now) is worked out again with tax and charges. The difference goes on the payment — cash first — and stock
          follows the dishes.
        </Tip>
        {left === 0 && <p className="text-sm font-semibold text-red-700">A bill needs at least one dish. To undo the whole bill, cancel it instead.</p>}
        <Field label="Reason for the change" hint="Shown in the activity history and the Bill edits report.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="e.g. Wrong dish billed — guest had Dal Makhani, not Dal Fry" />
        </Field>
        {error && <p className="text-sm font-semibold text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}

function Stepper({ value, onChange, label, min }: { value: number; onChange: (n: number) => void; label: string; min: number }) {
  return (
    <div className="flex items-center gap-1">
      <Button size="sm" variant="outline" aria-label={`One less ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Minus className="h-4 w-4" />
      </Button>
      <span className="w-8 text-center font-semibold">{value}</span>
      <Button size="sm" variant="outline" aria-label={`One more ${label}`} onClick={() => onChange(value + 1)}>
        <Plus className="h-4 w-4" />
      </Button>
    </div>
  );
}
