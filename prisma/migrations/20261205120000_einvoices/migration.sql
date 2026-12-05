-- GST e-invoicing (IRN) for B2B bills and credit notes.
-- AlterTable
ALTER TABLE "RestaurantSettings" ADD COLUMN     "einvoiceApiUrl" TEXT,
ADD COLUMN     "einvoiceClientId" TEXT,
ADD COLUMN     "einvoiceClientSecret" TEXT,
ADD COLUMN     "einvoiceEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "einvoiceMode" TEXT NOT NULL DEFAULT 'manual',
ADD COLUMN     "einvoicePassword" TEXT,
ADD COLUMN     "einvoicePublicKey" TEXT,
ADD COLUMN     "einvoiceSek" TEXT,
ADD COLUMN     "einvoiceToken" TEXT,
ADD COLUMN     "einvoiceTokenExpiry" TIMESTAMP(3),
ADD COLUMN     "einvoiceUsername" TEXT,
ADD COLUMN     "pincode" TEXT;

-- CreateTable
CREATE TABLE "EInvoice" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "docNumber" TEXT NOT NULL,
    "docDate" TEXT NOT NULL,
    "orderId" TEXT,
    "creditNoteId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "irn" TEXT,
    "ackNo" TEXT,
    "ackDate" TEXT,
    "signedQr" TEXT,
    "buyer" TEXT NOT NULL DEFAULT '{}',
    "error" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EInvoice_orderId_idx" ON "EInvoice"("orderId");

-- CreateIndex
CREATE INDEX "EInvoice_creditNoteId_idx" ON "EInvoice"("creditNoteId");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoice_restaurantId_docType_docNumber_key" ON "EInvoice"("restaurantId", "docType", "docNumber");

-- AddForeignKey
ALTER TABLE "EInvoice" ADD CONSTRAINT "EInvoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoice" ADD CONSTRAINT "EInvoice_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoice" ADD CONSTRAINT "EInvoice_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

