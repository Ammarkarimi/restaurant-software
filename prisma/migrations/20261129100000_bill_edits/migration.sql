-- Price changes made on paid bills by an owner / manager (Reports → Bill edits).
-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "editCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastEditedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "BillEdit" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "billNumber" TEXT,
    "businessDate" TEXT,
    "dayClosed" BOOLEAN NOT NULL DEFAULT false,
    "staffId" TEXT,
    "staffName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "totalBefore" DOUBLE PRECISION NOT NULL,
    "totalAfter" DOUBLE PRECISION NOT NULL,
    "changes" TEXT NOT NULL,
    "payment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillEdit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillEdit_restaurantId_createdAt_idx" ON "BillEdit"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "BillEdit_orderId_idx" ON "BillEdit"("orderId");

-- AddForeignKey
ALTER TABLE "BillEdit" ADD CONSTRAINT "BillEdit_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillEdit" ADD CONSTRAINT "BillEdit_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

