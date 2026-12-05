"use client";
// Plain-HTML slips (bills and kitchen tickets) for offline billing, printed from a hidden frame. The same
// HTML goes over the local-network kitchen link, so a kitchen printer station prints exactly this.

/** A whole printable page for a thermal slip. */
export function slipDocument(body: string, widthMm = 72) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { margin: 0; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #000; width: ${widthMm - 2}mm; margin: 0 auto; padding: 0 1mm; }
    h1 { font-size: 15px; margin: 0; text-align: center; } .c { text-align: center; } .r { text-align: right; }
    table { width: 100%; border-collapse: collapse; } td { padding: 1px 0; vertical-align: top; }
    hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; } .b { font-weight: bold; } .big { font-size: 15px; }
  </style></head><body>${body}</body></html>`;
}

/** Prints a slip page from a hidden frame. */
export function printSlip(html: string) {
  const f = document.createElement("iframe");
  Object.assign(f.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
  document.body.appendChild(f);
  const doc = f.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    f.contentWindow?.focus();
    f.contentWindow?.print();
    setTimeout(() => f.remove(), 30_000);
  }, 50);
}
