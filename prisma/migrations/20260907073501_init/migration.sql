-- CreateTable
CREATE TABLE "installations" (
    "id" SERIAL NOT NULL,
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
    "source_sheet" TEXT,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "installations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "installations_kit_no_key" ON "installations"("kit_no");

-- CreateIndex
CREATE INDEX "installations_customer_name_idx" ON "installations"("customer_name");

-- CreateIndex
CREATE INDEX "installations_mobile_idx" ON "installations"("mobile");

-- CreateIndex
CREATE INDEX "installations_city_idx" ON "installations"("city");

-- CreateIndex
CREATE INDEX "installations_status_idx" ON "installations"("status");

-- CreateIndex
CREATE INDEX "installations_uploaded_at_idx" ON "installations"("uploaded_at");
