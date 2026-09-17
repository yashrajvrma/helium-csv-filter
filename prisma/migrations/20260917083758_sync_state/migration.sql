-- CreateEnum
CREATE TYPE "GlobalSyncStatus" AS ENUM ('IDLE', 'PENDING', 'SUCCESS', 'FAILED');

-- CreateTable
CREATE TABLE "sync_state" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "status" "GlobalSyncStatus" NOT NULL DEFAULT 'IDLE',
    "started_at" TIMESTAMP(3),
    "last_sync_at" TIMESTAMP(3),
    "total" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sync_state_pkey" PRIMARY KEY ("id")
);

-- The one and only row. Every Sync all run updates it in place.
INSERT INTO "sync_state" ("id", "updated_at") VALUES ('global', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
