CREATE TABLE "GiftoraSettings" ("shop" TEXT NOT NULL PRIMARY KEY, "config" TEXT NOT NULL, "syncedAt" DATETIME, "updatedAt" DATETIME NOT NULL);
CREATE TABLE "InventoryJob" ("id" TEXT NOT NULL PRIMARY KEY, "shop" TEXT NOT NULL, "orderId" TEXT NOT NULL, "changes" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'pending', "error" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL);
CREATE INDEX "InventoryJob_shop_status_idx" ON "InventoryJob"("shop", "status");
