-- Header changes no longer re-sync sheets automatically: they apply on the
-- next Refresh or Sync all. The re-sync flag, and the unmapped header list it
-- fed, are no longer used.
ALTER TABLE "sheets" DROP COLUMN "resync_requested_at",
DROP COLUMN "unknown_headers";
