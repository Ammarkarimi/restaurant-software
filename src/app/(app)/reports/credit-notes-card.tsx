"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { Button, Card, CardContent, CardHeader, Loading } from "@/components/ui";
import { api } from "@/lib/client";
import { formatCurrency, label } from "@/lib/utils";

interface Response {
  summary: { count: number; total: number; tax: number; cash: number };
  notes: Array<{ id: string; orderId: string; noteNumber: string; businessDate: string; billNumber: string | null; total: number; tax: number; refundMethod: string; reason: string; staffName: string; kind: string }>;
}

/** Reports → Credit notes: money given back on bills in the chosen days. */
export function CreditNotesCard({ from, to }: { from: string; to: string }) {
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stop = false;
    setData(null);
    api<Response>(`/api/reports/credit-notes?from=${from}&to=${to}`)
      .then((d) => !stop && setData(d))
      .catch((e) => !stop && setError((e as Error).message));
    return () => {
      stop = true;
    };
  }, [from, to]);
  return (
    <Card>
      <CardHeader
        title="Credit notes"
        description="Money given back on bills (the bills stay as issued)"
        action={
          <a href={`/api/reports/credit-notes?from=${from}&to=${to}&format=csv`}>
            <Button size="sm" variant="outline">
              <Download className="h-4 w-4" /> CSV
            </Button>
          </a>
        }
      />
      <CardContent>
        {error ? (
          <p className="text-red-700">{error}</p>
        ) : !data ? (
          <Loading />
        ) : data.summary.count === 0 ? (
          <p className="text-slate-500">No credit notes in this period.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              <b>{data.summary.count}</b> credit note{data.summary.count === 1 ? "" : "s"} · <b>{formatCurrency(data.summary.total)}</b> given back ({formatCurrency(data.summary.cash)} in cash) · tax taken
              back {formatCurrency(data.summary.tax)}
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 font-semibold">Note</th>
                  <th className="py-2 font-semibold">Bill</th>
                  <th className="py-2 font-semibold">Reason</th>
                  <th className="py-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.notes.slice(0, 100).map((n) => (
                  <tr key={n.id} className="border-b border-slate-100 align-top">
                    <td className="py-2">
                      <a href={`/print/credit-note/${n.id}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary-700 hover:underline">
                        {n.noteNumber}
                      </a>
                      <span className="block text-xs text-slate-500">{n.businessDate.split("-").reverse().join("/")}</span>
                    </td>
                    <td className="py-2">
                      <Link href={`/orders/${n.orderId}`} className="hover:underline">
                        {n.billNumber}
                      </Link>
                    </td>
                    <td className="py-2 text-slate-600">
                      {n.reason}
                      <span className="block text-xs text-slate-500">
                        by {n.staffName} · {label(n.refundMethod)}
                      </span>
                    </td>
                    <td className="py-2 text-right font-semibold">{formatCurrency(n.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
