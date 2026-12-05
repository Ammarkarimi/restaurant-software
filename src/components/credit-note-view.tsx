// The printed credit note: same paper and font as the restaurant's bills. Pure markup (no hooks).
import { paperSpec, type BillTemplate } from "@/lib/bill-template";
import { taxRowsFor, type BillTotals, type TaxLine } from "@/lib/billing";
import { cn, label } from "@/lib/utils";

export interface CreditNoteData {
  noteNumber: string;
  businessDate: string;
  createdAt: Date | string;
  billNumber: string | null;
  billDate: string | null;
  kind: string;
  reason: string;
  refundMethod: string;
  lines: Array<{ name: string; variant: string | null; quantity: number; price: number }>;
  taxable: number;
  tax: number;
  taxLines: TaxLine[];
  roundOff: number;
  total: number;
  taxMode: string;
  customerName: string | null;
  customerGstin: string | null;
  staffName: string;
  /** E-invoice details once the note is registered on the IRP. */
  irn?: string | null;
  ackNo?: string | null;
  ackDate?: string | null;
}

const FONT: Record<string, string> = {
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
  sans: "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
  serif: "Georgia, Cambria, 'Times New Roman', serif",
};

export function CreditNoteView({
  note,
  template: t,
  profile,
  timezone,
  money,
  qrDataUrl,
}: {
  note: CreditNoteData;
  template: BillTemplate;
  profile: { restaurantName: string; legalName: string | null; address: string | null; phone: string | null; gstin: string | null; taxName: string };
  timezone: string;
  money: (n: number) => string;
  qrDataUrl?: string | null;
}) {
  const paper = paperSpec(t);
  const a4 = paper.layout === "page";
  const rule = a4 ? "border-t border-slate-300" : "border-t border-dashed border-black";
  const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(note.createdAt));
  const taxRows = taxRowsFor({ taxLines: note.taxLines } as BillTotals, note.taxMode, profile.taxName);
  const Line = ({ l, v, strong }: { l: string; v: string; strong?: boolean }) => (
    <div className={cn("flex justify-between gap-3", strong && "font-bold")} style={strong ? { fontSize: "1.15em" } : undefined}>
      <span>{l}</span>
      <span className="text-right">{v}</span>
    </div>
  );
  return (
    <div
      className="print-sheet mx-auto bg-white text-black"
      style={{ width: `${paper.widthMm}mm`, maxWidth: "100%", padding: paper.padding, fontFamily: FONT[t.fontStyle] ?? FONT.mono, fontSize: a4 ? "13.5px" : "12.5px", lineHeight: 1.35 }}
    >
      <div className="text-center">
        <p className="font-bold" style={{ fontSize: "1.3em" }}>
          {profile.legalName || profile.restaurantName}
        </p>
        {profile.address && <p>{profile.address}</p>}
        {profile.phone && <p>Ph: {profile.phone}</p>}
        {profile.gstin && <p>GSTIN: {profile.gstin}</p>}
      </div>
      <div className={cn("my-1.5", rule)} />
      <p className="text-center font-bold uppercase tracking-wider" style={{ fontSize: "1.15em" }}>
        Credit note
      </p>
      <div className={cn("my-1.5", rule)} />
      <Line l="Note No" v={note.noteNumber} />
      <Line l="Date" v={when} />
      <Line l="Against bill" v={`${note.billNumber ?? "—"}${note.billDate ? ` of ${note.billDate.split("-").reverse().join("/")}` : ""}`} />
      {note.customerName && <Line l="Customer" v={note.customerName} />}
      {note.customerGstin && <Line l="Customer GSTIN" v={note.customerGstin} />}
      <div className={cn("my-1.5", rule)} />
      {note.lines.length > 0 && note.kind !== "amount" ? (
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className="text-left font-semibold">Item</th>
              <th className="text-right font-semibold">Qty</th>
              <th className="text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {note.lines.map((l, i) => (
              <tr key={i}>
                <td>
                  {l.name}
                  {l.variant ? ` (${l.variant})` : ""}
                </td>
                <td className="text-right">{l.quantity}</td>
                <td className="text-right">{money(l.price * l.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Amount given back on the bill</p>
      )}
      <div className={cn("my-1.5", rule)} />
      <Line l="Taxable value" v={money(note.taxable)} />
      {taxRows.map((r) => (
        <Line key={r.label} l={r.label} v={money(r.amount)} />
      ))}
      {note.roundOff !== 0 && <Line l="Round off" v={money(note.roundOff)} />}
      <div className={cn("my-1", rule)} />
      <Line l="CREDIT TOTAL" v={money(note.total)} strong />
      <div className={cn("my-1.5", rule)} />
      <Line l="Given back by" v={label(note.refundMethod)} />
      <p>Reason: {note.reason}</p>
      <p>By: {note.staffName}</p>
      {note.irn && (
        <div className="mt-2 break-all" style={{ fontSize: "0.85em" }}>
          <p>IRN: {note.irn}</p>
          {note.ackNo && (
            <p>
              Ack No: {note.ackNo}
              {note.ackDate ? ` · ${note.ackDate}` : ""}
            </p>
          )}
        </div>
      )}
      {qrDataUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={qrDataUrl} alt="E-invoice QR code" className="mx-auto mt-2" style={{ width: a4 ? "38mm" : "34mm" }} />
      )}
      {a4 && <p className="mt-8 text-right">Authorised signatory</p>}
    </div>
  );
}
