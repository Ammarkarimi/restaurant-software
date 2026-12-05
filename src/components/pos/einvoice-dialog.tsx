"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileUp } from "lucide-react";
import { Badge, Button, Field, Input, Loading, Modal, Tip } from "@/components/ui";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/client";
import { formatCurrency } from "@/lib/utils";

interface Doc {
  docType: "INV" | "CRN";
  docNumber: string;
  docDate: string;
  total: number;
  status: string;
  irn: string | null;
  ackNo: string | null;
  ackDate: string | null;
  error: string | null;
  cancelReason: string | null;
  problems: string[];
}
interface Data {
  enabled: boolean;
  mode: string;
  gstin: string;
  buyer: { legalName: string; address: string; city: string; pin: string };
  docs: Doc[];
}

const STATUS: Record<string, { text: string; variant: string }> = {
  pending: { text: "No IRN yet", variant: "warning" },
  failed: { text: "Not registered", variant: "danger" },
  generated: { text: "IRN registered", variant: "success" },
  cancelled: { text: "IRN cancelled", variant: "default" },
};

/** E-invoices (IRN) for a bill to a registered business and its credit notes. */
export function EInvoiceDialog({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const { toast } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [buyer, setBuyer] = useState<Data["buyer"] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [entry, setEntry] = useState<{ key: string; irn: string; ackNo: string; ackDate: string; signedQr: string } | null>(null);

  const load = useCallback(async () => {
    const d = await api<Data>(`/api/orders/${orderId}/einvoice`);
    setData(d);
    setBuyer((b) => b ?? d.buyer);
  }, [orderId]);
  useEffect(() => {
    load().catch((e) => toast((e as Error).message, "error"));
  }, [load, toast]);

  async function run(key: string, fn: () => Promise<unknown>, done: string) {
    setBusy(key);
    try {
      await fn();
      await load();
      toast(done);
    } catch (e) {
      toast((e as Error).message, "error");
      await load().catch(() => undefined);
    } finally {
      setBusy(null);
    }
  }

  const saveBuyer = () => run("buyer", () => api(`/api/orders/${orderId}/einvoice`, { method: "PUT", body: buyer }), "Customer details saved");
  const act = (d: Doc, body: Record<string, unknown>, done: string) => run(`${d.docType}${d.docNumber}`, () => api(`/api/orders/${orderId}/einvoice`, { body: { docType: d.docType, docNumber: d.docNumber, ...body } }), done);

  async function importFile(file: File) {
    await run(
      "import",
      async () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(await file.text());
        } catch {
          throw new Error("This is not a JSON file from the e-invoice portal.");
        }
        const r = await api<{ saved: number; unmatched: string[] }>("/api/einvoice/import", { body: parsed });
        if (!r.saved) throw new Error(`No IRN in the file matched this bill${r.unmatched.length ? ` (found: ${r.unmatched.join(", ")})` : ""}.`);
      },
      "IRNs loaded from the portal's file"
    );
  }

  return (
    <Modal open onClose={onClose} size="lg" title="E-invoice (IRN)" description={data ? `Customer GSTIN ${data.gstin}` : undefined}>
      {!data || !buyer ? (
        <Loading />
      ) : !data.docs.length ? (
        <p className="text-slate-600">E-invoices are only for paid bills to a customer with a GSTIN.</p>
      ) : (
        <div className="space-y-5">
          {!data.enabled && <Tip tone="warning">E-invoicing is off. Switch it on in Settings → Integrations → GST e-invoicing.</Tip>}
          <div>
            <p className="mb-2 text-sm font-semibold text-slate-700">Customer details on the e-invoice</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Legal name">
                <Input value={buyer.legalName} onChange={(e) => setBuyer({ ...buyer, legalName: e.target.value })} />
              </Field>
              <Field label="Address">
                <Input value={buyer.address} onChange={(e) => setBuyer({ ...buyer, address: e.target.value })} />
              </Field>
              <Field label="City">
                <Input value={buyer.city} onChange={(e) => setBuyer({ ...buyer, city: e.target.value })} />
              </Field>
              <Field label="PIN code">
                <Input inputMode="numeric" maxLength={6} value={buyer.pin} onChange={(e) => setBuyer({ ...buyer, pin: e.target.value.replace(/\D/g, "") })} />
              </Field>
            </div>
            <Button size="sm" variant="outline" className="mt-2" loading={busy === "buyer"} onClick={saveBuyer}>
              Save customer details
            </Button>
          </div>

          <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
            {data.docs.map((d) => {
              const k = `${d.docType}${d.docNumber}`;
              const st = STATUS[d.status] ?? STATUS.pending;
              return (
                <li key={k} className="space-y-2 px-3 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {d.docType === "INV" ? "Bill" : "Credit note"} {d.docNumber}
                    </span>
                    <span className="text-sm text-slate-500">
                      {d.docDate.split("-").reverse().join("/")} · {formatCurrency(d.total)}
                    </span>
                    <Badge variant={st.variant}>{st.text}</Badge>
                  </div>
                  {d.irn && (
                    <p className="break-all text-xs text-slate-600">
                      IRN {d.irn}
                      {d.ackNo ? ` · Ack ${d.ackNo}` : ""}
                      {d.ackDate ? ` · ${d.ackDate}` : ""}
                      {d.cancelReason ? ` · cancelled: ${d.cancelReason}` : ""}
                    </p>
                  )}
                  {d.error && d.status === "failed" && <p className="text-sm text-red-700">{d.error}</p>}
                  {d.status !== "generated" && d.problems.length > 0 && <p className="text-sm text-amber-800">Fill in first: {d.problems.join("; ")}</p>}
                  {data.enabled && (
                    <div className="flex flex-wrap gap-2">
                      {d.status !== "generated" && data.mode === "api" && (
                        <Button size="sm" disabled={d.problems.length > 0} loading={busy === k} onClick={() => act(d, { action: "generate" }, "IRN registered")}>
                          Register IRN
                        </Button>
                      )}
                      {d.status !== "generated" && data.mode !== "api" && (
                        <>
                          <a href={d.problems.length ? undefined : `/api/orders/${orderId}/einvoice?json=${d.docType}:${encodeURIComponent(d.docNumber)}`}>
                            <Button size="sm" variant="outline" disabled={d.problems.length > 0}>
                              <Download className="h-4 w-4" /> Download JSON
                            </Button>
                          </a>
                          <Button size="sm" variant="outline" onClick={() => setEntry({ key: k, irn: "", ackNo: "", ackDate: "", signedQr: "" })}>
                            Type in the IRN
                          </Button>
                        </>
                      )}
                      {d.status === "generated" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-red-700"
                          loading={busy === k}
                          onClick={() => {
                            const reason = window.prompt("Why is the IRN cancelled? (allowed within 24 hours of making it)");
                            if (reason && reason.trim().length >= 3) act(d, { action: "cancel", reason: reason.trim() }, "IRN cancelled");
                          }}
                        >
                          Cancel IRN
                        </Button>
                      )}
                    </div>
                  )}
                  {entry?.key === k && (
                    <div className="grid gap-2 rounded-md bg-slate-50 p-3 sm:grid-cols-2">
                      <Field label="IRN (64 characters)" className="sm:col-span-2">
                        <Input value={entry.irn} onChange={(e) => setEntry({ ...entry, irn: e.target.value.trim() })} />
                      </Field>
                      <Field label="Ack No">
                        <Input value={entry.ackNo} onChange={(e) => setEntry({ ...entry, ackNo: e.target.value })} />
                      </Field>
                      <Field label="Ack date">
                        <Input value={entry.ackDate} onChange={(e) => setEntry({ ...entry, ackDate: e.target.value })} placeholder="2026-12-05 12:30:00" />
                      </Field>
                      <Field label="Signed QR code (text)" optional hint="From the portal, so the QR prints on the bill" className="sm:col-span-2">
                        <Input value={entry.signedQr} onChange={(e) => setEntry({ ...entry, signedQr: e.target.value.trim() })} />
                      </Field>
                      <div className="flex gap-2 sm:col-span-2">
                        <Button
                          size="sm"
                          loading={busy === k}
                          onClick={async () => {
                            await act(d, { action: "record", irn: entry.irn, ackNo: entry.ackNo || null, ackDate: entry.ackDate || null, signedQr: entry.signedQr || null }, "IRN saved");
                            setEntry(null);
                          }}
                        >
                          Save IRN
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEntry(null)}>
                          Close
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {data.enabled && data.mode !== "api" && (
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-primary-700">
              <FileUp className="h-4 w-4" /> Load the file the e-invoice portal gave back
              <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
            </label>
          )}
        </div>
      )}
    </Modal>
  );
}
