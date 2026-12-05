import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSession } from "@/lib/auth";
import { prisma, runForRestaurant } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { parseBillTemplate } from "@/lib/bill-template";
import { pageCss } from "@/components/bill-view";
import { CreditNoteView } from "@/components/credit-note-view";
import { PrintButton } from "@/components/print-button";
import { formatCurrency } from "@/lib/utils";
import { printedIrn } from "@/lib/einvoice-server";
import QRCode from "qrcode";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Credit note" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ auto?: string }> };

/** A credit note for the printer (same paper and font as the bills). */
export default async function PrintCreditNotePage({ params, searchParams }: Props) {
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");
  if (session.role === "kitchen") redirect("/kitchen");
  const { id } = await params;
  const { auto } = await searchParams;
  const data = await runForRestaurant(session.restaurantId, async () => ({
    settings: await getSettings(),
    note: await prisma.creditNote.findFirst({ where: { id } }),
    irn: await printedIrn({ creditNoteId: id }),
  }));
  if (!data.note) notFound();
  const { settings, note } = data;
  const template = parseBillTemplate(settings.billTemplate);
  const qr = data.irn?.signedQr ? await QRCode.toDataURL(data.irn.signedQr, { margin: 1, width: 360, errorCorrectionLevel: "L" }) : null;
  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      <style>{pageCss(template)}</style>
      <PrintButton auto={auto === "1"} title={`Credit note ${note.noteNumber}`} />
      <div className="py-6 print:py-0">
        <div className="mx-auto w-fit bg-white p-4 shadow print:p-0 print:shadow-none">
          <CreditNoteView
            note={{ ...note, lines: JSON.parse(note.lines), taxLines: JSON.parse(note.taxLines), irn: data.irn?.irn, ackNo: data.irn?.ackNo, ackDate: data.irn?.ackDate }}
            qrDataUrl={qr}
            template={template}
            profile={settings}
            timezone={settings.timezone}
            money={(n) => formatCurrency(n, settings.currency)}
          />
        </div>
      </div>
    </div>
  );
}
