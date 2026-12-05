-- Local-network kitchen link: devices introduced to each other while online, linked directly over Wi-Fi.
-- AlterTable
ALTER TABLE "RestaurantSettings" ADD COLUMN     "lanKitchen" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "LanPeer" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "peerId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "name" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LanPeer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LanSignal" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "fromPeer" TEXT NOT NULL,
    "toPeer" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LanSignal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LanPeer_restaurantId_peerId_key" ON "LanPeer"("restaurantId", "peerId");

-- CreateIndex
CREATE INDEX "LanSignal_restaurantId_toPeer_idx" ON "LanSignal"("restaurantId", "toPeer");

-- AddForeignKey
ALTER TABLE "LanPeer" ADD CONSTRAINT "LanPeer_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LanSignal" ADD CONSTRAINT "LanSignal_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

