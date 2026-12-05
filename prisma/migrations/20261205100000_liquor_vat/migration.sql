-- Liquor in a bar carries state VAT instead of GST: a tax type per dish, copied onto each order line.
ALTER TABLE "MenuItem" ADD COLUMN "taxKind" TEXT NOT NULL DEFAULT 'gst';
ALTER TABLE "OrderItem" ADD COLUMN "taxKind" TEXT NOT NULL DEFAULT 'gst';
