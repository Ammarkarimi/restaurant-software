"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, PencilLine } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, Loading } from "@/components/ui";
import { api } from "@/lib/client";
import { useApp } from "@/components/app-provider";
import { cn, formatCurrency, formatDateTime } from "@/lib/utils";

interface Edit {
  id: string;
  orderId: string;
  billNumber: string | null;
  businessDate: string | null;
  editedAt: string;
  editedBy: string;
  reason: string;
  dayClosed: boolean;
  totalBefore: number;
  totalAfter: number;
  difference: number;
  payment: string | null;
  changes: Array<{ name: string; variant: string | null; quantity: number; before: number; after: number }>;
}

interface Response {
  summary: { edits: number; bills: number; dishes: number; netChange: number; lowered: number; raised: number; afterDayClose: number; byPerson: Array<{ name: string; count: number }> };
  edits: Edit[];
}

function signed(n: number) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCurrency(Math.abs(n))}`;
}

/** Reports → Bill edits: price changes made on paid bills in the chosen days, and what each one changed. */
export function BillEditsCard({ from, to }: { from: string; to: string }) {
  const { settings } = useApp();
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    setData(null);
    setError("");
    api<Response>(`/api/reports/bill-edits?from=${from}&to=${to}`)
      .then((d) => !stop && setData(d))
      .catch((e) => !stop && setError((e as Error).message));
    return () => {
      stop = true;
    };
  }, [from, to]);

  const s = data?.summary;
  return (
    <Card>
      <CardHeader
        title="Bill edits"
        description="Prices changed on bills after they were paid (by the day the change was made)"
        action={
          <a href={`/api/reports/bill-edits?from=${from}&to=${to}&format=csv`}>
            <Button size="sm" variant="outline">
              <Download className="h-4 w-4" /> CSV
            </Button>
          </a>
        }
      />
      <CardContent>
        {error ? (
          <p className="text-red-700">{error}</p>
        ) : !data || !s ? (
          <Loading />
        ) : s.edits === 0 ? (
          <p className="text-slate-500">No paid bill was edited in this period.</p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Changes made" value={String(s.edits)} hint={`${s.bills} bill${s.bills === 1 ? "" : "s"}, ${s.dishes} dish price${s.dishes === 1 ? "" : "s"}`} />
              <Stat label="Sales changed by" value={signed(s.netChange)} hint={`${signed(s.lowered)} lowered · ${signed(s.raised)} raised`} tone={s.netChange < 0 ? "bad" : undefined} />
              <Stat label="After the day was closed" value={String(s.afterDayClose)} tone={s.afterDayClose ? "warn" : undefined} />
              <Stat label="Made by" value={s.byPerson.map((p) => `${p.name} (${p.count})`).join(", ")} small />
            </div>
            <ul className="divide-y divide-slate-100">
              {data.edits.map((e) => (
                <li key={e.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <PencilLine className="h-4 w-4 text-amber-700" />
                    <Link href={`/orders/${e.orderId}`} className="font-semibold text-primary-700 hover:underline">
                      Bill {e.billNumber}
                    </Link>
                    <span className="text-sm text-slate-500">
                      {formatDateTime(e.editedAt, settings.timezone)} · by {e.editedBy}
                    </span>
                    {e.dayClosed && <Badge variant="warning">Day was closed</Badge>}
                    <span className={cn("ml-auto font-semibold", e.difference < 0 ? "text-red-700" : "text-slate-900")}>
                      {formatCurrency(e.totalBefore)} → {formatCurrency(e.totalAfter)} ({signed(e.difference)})
                    </span>
                  </div>
                  <ul className="mt-1 text-sm text-slate-700">
                    {e.changes.map((c, i) => (
                      <li key={i}>
                        {c.name}
                        {c.variant ? ` (${c.variant})` : ""} × {c.quantity}: {formatCurrency(c.before)} → <b>{formatCurrency(c.after)}</b>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-sm text-slate-500">
                    Reason: {e.reason}
                    {e.payment ? ` · Payment: ${e.payment}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, hint, tone, small }: { label: string; value: string; hint?: string; tone?: "bad" | "warn"; small?: boolean }) {
  return (
    <div className="rounded-md bg-slate-50 px-3 py-2">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cn("font-semibold", small ? "text-sm" : "text-lg", tone === "bad" && "text-red-700", tone === "warn" && "text-amber-800")}>{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
