"use client";

import { useMemo, useState } from "react";
import { Button, Field, Input, Modal, Textarea, Tip } from "@/components/ui";
import { round2 } from "@/lib/billing";
import { cn, formatCurrency } from "@/lib/utils";
import type { OrderItemDTO } from "@/lib/types";

/**
 * An owner / manager changes dish prices on a paid bill (also after the day was closed). The bill
 * keeps its number; every change is kept in Reports → Bill edits and the activity history.
 */
export function EditPricesDialog({
  billNumber,
  items,
  total,
  onClose,
  onSave,
}: {
  billNumber: string | null;
  items: OrderItemDTO[];
  total: number;
  onClose: () => void;
  onSave: (body: { items: Array<{ itemId: string; price: number }>; reason: string }) => Promise<void>;
}) {
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, String(i.price)])));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const changed = useMemo(
    () => items.filter((i) => prices[i.id] !== "" && Number.isFinite(Number(prices[i.id])) && Math.abs(round2(Number(prices[i.id])) - i.price) > 0.001),
    [items, prices]
  );
  const itemsBefore = round2(items.reduce((s, i) => s + i.price * i.quantity, 0));
  const itemsAfter = round2(items.reduce((s, i) => s + (prices[i.id] === "" ? i.price : Number(prices[i.id]) || 0) * i.quantity, 0));
  const invalid = items.some((i) => prices[i.id] === "" || !Number.isFinite(Number(prices[i.id])) || Number(prices[i.id]) < 0);

  async function save() {
    setError("");
    if (reason.trim().length < 3) return setError("Write why the price is being changed.");
    setBusy(true);
    try {
      await onSave({ items: changed.map((i) => ({ itemId: i.id, price: round2(Number(prices[i.id])) })), reason: reason.trim() });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit prices · Bill ${billNumber ?? ""}`}
      description="The bill keeps its number. The change, who made it and why are saved in Activity and in Reports → Bill edits."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={busy || invalid || changed.length === 0}>
            Save {changed.length ? `${changed.length} change${changed.length === 1 ? "" : "s"}` : "changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {items.map((i) => {
            const isChanged = changed.includes(i);
            return (
              <li key={i.id} className={cn("flex items-center gap-3 px-3 py-2", isChanged && "bg-amber-50")}>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">
                    {i.name}
                    {i.variant ? <span className="text-slate-500"> ({i.variant})</span> : null}
                  </p>
                  <p className="text-sm text-slate-500">
                    {i.quantity} × {formatCurrency(i.price)}
                    {isChanged && <span className="font-semibold text-amber-800"> → {formatCurrency(Number(prices[i.id]))}</span>}
                  </p>
                </div>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  aria-label={`Price of ${i.name}`}
                  className="w-28 text-right"
                  value={prices[i.id]}
                  onChange={(e) => setPrices((p) => ({ ...p, [i.id]: e.target.value }))}
                />
              </li>
            );
          })}
        </ul>
        <p className="flex justify-between text-sm text-slate-700">
          <span>Dishes total</span>
          <span>
            {formatCurrency(itemsBefore)}
            {itemsAfter !== itemsBefore && <b> → {formatCurrency(itemsAfter)}</b>}
          </span>
        </p>
        <Tip>
          The bill total ({formatCurrency(total)} now) is worked out again with tax and charges. The difference is put on the payment —
          cash first — so the bill still adds up.
        </Tip>
        <Field label="Reason for the change" hint="Shown in the activity history and the Bill edits report.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="e.g. Regular customer rate agreed with owner" />
        </Field>
        {error && <p className="text-sm font-semibold text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}
