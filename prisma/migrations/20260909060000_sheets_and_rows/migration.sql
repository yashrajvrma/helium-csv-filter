-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('PENDING', 'SYNCING', 'READY', 'FAILED');

-- DropTable
DROP TABLE "installations";

-- CreateTable
CREATE TABLE "sheets" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "file_id" TEXT NOT NULL,
    "gid" TEXT NOT NULL DEFAULT '0',
    "sync_status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "sync_error" TEXT,
    "last_synced_at" TIMESTAMP(3),
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_no_kit" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rows" (
    "id" SERIAL NOT NULL,
    "sheet_id" TEXT NOT NULL,
    "row_index" INTEGER NOT NULL,
    "kit_no" TEXT NOT NULL,
    "order_no" TEXT,
    "customer_name" TEXT,
    "mobile" TEXT,
    "email" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "zone" TEXT,
    "ac_units" INTEGER,
    "delivery_date" DATE,
    "batch" TEXT,
    "source" TEXT,
    "status" TEXT,
    "install_date" DATE,
    "technician_name" TEXT,
    "service_partner" TEXT,
    "indoor_serial_no" TEXT,
    "outdoor_serial_no" TEXT,
    "photos_url" TEXT,
    "remarks" TEXT,
    "billing_status" TEXT,

    CONSTRAINT "rows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sheets_created_at_idx" ON "sheets"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sheets_file_id_gid_key" ON "sheets"("file_id", "gid");

-- CreateIndex
CREATE INDEX "rows_sheet_id_row_index_idx" ON "rows"("sheet_id", "row_index");

-- CreateIndex
CREATE INDEX "rows_sheet_id_kit_no_idx" ON "rows"("sheet_id", "kit_no");

-- CreateIndex
CREATE INDEX "rows_sheet_id_customer_name_idx" ON "rows"("sheet_id", "customer_name");

-- CreateIndex
CREATE INDEX "rows_sheet_id_mobile_idx" ON "rows"("sheet_id", "mobile");

-- CreateIndex
CREATE INDEX "rows_sheet_id_city_idx" ON "rows"("sheet_id", "city");

-- CreateIndex
CREATE INDEX "rows_sheet_id_status_idx" ON "rows"("sheet_id", "status");

-- AddForeignKey
ALTER TABLE "rows" ADD CONSTRAINT "rows_sheet_id_fkey" FOREIGN KEY ("sheet_id") REFERENCES "sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

