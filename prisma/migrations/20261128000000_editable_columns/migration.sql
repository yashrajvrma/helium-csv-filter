-- Editable columns: header mappings move from src/lib/columns.ts into the
-- database, and columns can be added without a deploy.
--
-- Schema only. The 24 built-in columns and their headers are inserted by
-- prisma/seed.ts (npm run db:seed), which must run right after this.

-- CreateEnum
CREATE TYPE "ColumnType" AS ENUM ('TEXT', 'NUMBER', 'DATE');

-- AlterTable
ALTER TABLE "sheets" ADD COLUMN     "headers" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "resync_requested_at" TIMESTAMP(3),
ADD COLUMN     "unknown_headers" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "rows" ADD COLUMN     "extra" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "extra_search" TEXT;

-- CreateTable
CREATE TABLE "columns" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "ColumnType" NOT NULL DEFAULT 'TEXT',
    "built_in" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "columns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "column_headers" (
    "id" TEXT NOT NULL,
    "column_id" TEXT NOT NULL,
    "header" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "column_headers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "columns_key_key" ON "columns"("key");

-- CreateIndex
CREATE UNIQUE INDEX "column_headers_normalized_key" ON "column_headers"("normalized");

-- CreateIndex
CREATE INDEX "column_headers_column_id_idx" ON "column_headers"("column_id");

-- AddForeignKey
ALTER TABLE "column_headers" ADD CONSTRAINT "column_headers_column_id_fkey" FOREIGN KEY ("column_id") REFERENCES "columns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
