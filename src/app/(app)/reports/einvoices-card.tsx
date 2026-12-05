"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileUp } from "lucide-react";
import { Button, Card, CardContent, CardHeader } from "@/components/ui";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/client";

interface Check {
  ready: number;
  done: number;
  missing: Array<{ docType: string; docNumber: string; problems: string[] }>;
}

/** Reports → GST e-invoices: the period's bills to businesses (and their credit notes) for the e-invoice portal. */
export function EInvoicesCard({ from, to }: { from: string; to: string }) {
  const { toast } = useApp();
  const [data, setData] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<Check>(`/api/einvoice/json?from=${from}&to=${to}&check=1`).then(setData, () => setData(null)), [from, to]);
  useEffect(() => {
    load();
  }, [load]);
  if (!data || data.ready + data.done + data.missing.length === 0) return null;

  async function importFile(file: File) {
    setBusy(true);
    try {
      const r = await api<{ saved: number; unmatched: string[] }>("/api/einvoice/import", { body: JSON.parse(await file.text()) });
      toast(`${r.saved} IRN${r.saved === 1 ? "" : "s"} saved${r.unmatched.length ? ` · not matched: ${r.unmatched.join(", ")}` : ""}`, r.unmatched.length ? "info" : "success");
      await load();
    } catch (e) {
      toast(e instanceof SyntaxError ? "This is not a JSON file from the e-invoice portal." : (e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="GST e-invoices" description="Bills to businesses with a GSTIN, and their credit notes, in this period" />
      <CardContent className="space-y-3">
        <p className="text-sm text-slate-700">
          <b>{data.done}</b> registered · <b>{data.ready}</b> ready to upload · <b>{data.missing.length}</b> missing details
        </p>
        {data.missing.length > 0 && (
          <ul className="list-inside list-disc text-sm text-amber-800">
            {data.missing.slice(0, 10).map((m) => (
              <li key={m.docType + m.docNumber}>
                {m.docType === "INV" ? "Bill" : "Credit note"} {m.docNumber}: {m.problems.join("; ")}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <a href={data.ready ? `/api/einvoice/json?from=${from}&to=${to}` : undefined}>
            <Button size="sm" variant="outline" disabled={!data.ready}>
              <Download className="h-4 w-4" /> JSON for the e-invoice portal ({data.ready})
            </Button>
          </a>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700">
            <FileUp className="h-4 w-4" /> {busy ? "Loading…" : "Load the portal's file (IRNs)"}
            <input type="file" accept=".json,application/json" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
          </label>
        </div>
        <p className="text-xs text-slate-500">Upload the JSON on einvoice1.gst.gov.in (Bulk upload). The IRN and QR code then print on each bill.</p>
      </CardContent>
    </Card>
  );
}
