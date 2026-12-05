"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, ReceiptText } from "lucide-react";
import { Button, Field, Input, Modal, Select, Textarea, Tip } from "@/components/ui";
import { api } from "@/lib/client";
import { round2 } from "@/lib/billing";
import { amountCredit, creditedQuantities, dishesCredit, fullCredit, type CreditKind } from "@/lib/credit-notes";
import { cn, formatCurrency, label } from "@/lib/utils";
import type { OrderDTO } from "@/lib/types";

interface Note {
  id: string;
  noteNumber: string;
  total: number;
  refundMethod: string;
  reason: string;
  createdAt: string;
  lines: Array<{ itemId?: string; quantity: number }>;
}

/** The credit notes already made on a bill, with a link to print each. */
export function CreditNotesList({ orderId, refresh }: { orderId: string; refresh: number }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  useEffect(() => {
    api<{ notes: Note[] }>(`/api/orders/${orderId}/credit-notes`).then((r) => setNotes(r.notes), () => setNotes([]));
  }, [orderId, refresh]);
  if (!notes?.length) return null;
  return (
    <ul className="mt-1 space-y-0.5">
      {notes.map((n) => (
        <li key={n.id} className="flex items-center gap-1 text-sm">
          <ReceiptText className="h-4 w-4 shrink-0" />
          <a href={`/print/credit-note/${n.id}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            Credit note {n.noteNumber}
          </a>
          <span>
            · {formatCurrency(n.total)} back by {label(n.refundMethod)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Money given back on a paid bill: some dishes, the whole bill or an amount. The bill stays as it was
 * issued; the credit note has its own number and goes into the GST return and the day's cash.
 */
export function CreditNoteDialog({ order, onClose, onDone }: { order: OrderDTO; onClose: () => void; onDone: (note: { id: string; noteNumber: string; total: number }) => void }) {
  const items = order.items.filter((i) => i.status === "active");
  const left = round2(order.totals.total - (order.creditedTotal ?? 0));
  const [kind, setKind] = useState<CreditKind>("dishes");
  const [done, setDone] = useState<Map<string, number>>(new Map());
  const [qty, setQty] = useState<Record<string, number>>({});
  const [amount, setAmount] = useState(String(left));
  const [method, setMethod] = useState(order.payments.some((p) => p.method === "cash") ? "cash" : (order.payments[0]?.method ?? "cash"));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ notes: Note[] }>(`/api/orders/${order.id}/credit-notes`).then((r) => setDone(creditedQuantities(r.notes.map((n) => ({ lines: JSON.stringify(n.lines) })))), () => undefined);
  }, [order.id]);

  const rules = { taxMode: order.taxMode, pricesIncludeTax: order.pricesIncludeTax, serviceChargePercent: order.serviceChargePercent, roundOff: order.roundOff };
  const chosen = items.filter((i) => (qty[i.id] ?? 0) > 0);
  const preview = useMemo(() => {
    if (kind === "full") return fullCredit(order.totals);
    if (kind === "amount") return Number(amount) > 0 ? amountCredit(Number(amount), order.totals) : null;
    if (!chosen.length) return null;
    return dishesCredit(
      chosen.map((i) => ({ itemId: i.id, name: i.name, variant: i.variant, price: i.price, quantity: qty[i.id], taxRate: i.taxRate, taxIncluded: i.taxIncluded, taxKind: i.taxKind })),
      rules,
      order.totals
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, amount, qty, order]);
  const total = preview ? Math.min(preview.total, left) : 0;
  const methods = ["cash", "upi", "card", "other", ...(order.customerId ? ["account"] : [])];

  async function save() {
    setError("");
    if (reason.trim().length < 3) return setError("Write why the money is given back.");
    setBusy(true);
    try {
      const r = await api<{ note: { id: string; noteNumber: string; total: number } }>(`/api/orders/${order.id}/credit-notes`, {
        body: { kind, lines: chosen.map((i) => ({ itemId: i.id, quantity: qty[i.id] })), amount: kind === "amount" ? Number(amount) : undefined, refundMethod: method, reason: reason.trim() },
      });
      onDone(r.note);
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
      title={`Credit note · Bill ${order.billNumber}`}
      description="Give money back without changing the bill: the credit note gets its own number, prints, comes off the day's cash and goes into the GST return."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={busy || !preview || total <= 0}>
            Give back {total > 0 ? formatCurrency(total) : ""}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["dishes", "Some dishes"],
              ["full", "Whole bill"],
              ["amount", "An amount"],
            ] as const
          ).map(([k, text]) => (
            <button
              key={k}
              type="button"
              disabled={k === "full" && (order.creditedTotal ?? 0) > 0}
              onClick={() => setKind(k)}
              className={cn("rounded-md border px-3 py-2 text-sm font-semibold disabled:opacity-40", kind === k ? "border-primary-600 bg-primary-50 text-primary-800" : "border-slate-200 text-slate-700")}
            >
              {text}
            </button>
          ))}
        </div>

        {kind === "dishes" && (
          <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
            {items.map((i) => {
              const free = i.quantity - (done.get(i.id) ?? 0);
              const n = qty[i.id] ?? 0;
              return (
                <li key={i.id} className={cn("flex items-center gap-3 px-3 py-2", n > 0 && "bg-amber-50")}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {i.name}
                      {i.variant ? <span className="text-slate-500"> ({i.variant})</span> : null}
                    </p>
                    <p className="text-sm text-slate-500">
                      {i.quantity} × {formatCurrency(i.price)}
                      {free < i.quantity && ` · ${i.quantity - free} already given back`}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" aria-label={`One less ${i.name}`} disabled={n <= 0} onClick={() => setQty((q) => ({ ...q, [i.id]: n - 1 }))}>
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="w-8 text-center font-semibold">{n}</span>
                  <Button size="sm" variant="outline" aria-label={`One more ${i.name}`} disabled={n >= free} onClick={() => setQty((q) => ({ ...q, [i.id]: n + 1 }))}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {kind === "amount" && (
          <Field label="Amount to give back" hint={`At most ${formatCurrency(left)}. Tax is taken back in proportion.`}>
            <Input type="number" min={0} step="0.01" inputMode="decimal" aria-label="Amount to give back" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        )}
        {kind === "full" && <Tip>The whole bill ({formatCurrency(order.totals.total)}) is given back, with all its tax.</Tip>}

        {preview && (
          <div className="space-y-1 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">
            <p className="flex justify-between">
              <span>Taxable value</span>
              <span>{formatCurrency(preview.taxable)}</span>
            </p>
            <p className="flex justify-between">
              <span>Tax</span>
              <span>{formatCurrency(preview.tax)}</span>
            </p>
            <p className="flex justify-between text-base font-semibold text-slate-900">
              <span>Credit note total</span>
              <span>{formatCurrency(total)}</span>
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Give the money back by">
            <Select aria-label="Give the money back by" value={method} onChange={(e) => setMethod(e.target.value)}>
              {methods.map((m) => (
                <option key={m} value={m}>
                  {m === "account" ? "Customer's account (lowers what they owe)" : label(m)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reason">
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Cold food — 1 Paneer Tikka returned" />
          </Field>
        </div>
        {method === "cash" && <p className="text-sm text-slate-500">Cash given back comes off today&apos;s expected cash in Day close.</p>}
        {error && <p className="text-sm font-semibold text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}
