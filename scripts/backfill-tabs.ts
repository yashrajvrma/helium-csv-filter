/**
 * Adds the missing tabs of every spreadsheet already registered.
 *
 * Before adding a link pulled every tab, each link brought in one tab. This
 * goes through every distinct spreadsheet (file id) in the sheets table, lists
 * its tabs, and adds the ones not registered yet, exactly as pasting the link
 * again would: same code, same skipping of tabs with no Kit No. column.
 * Tabs already registered are never touched.
 *
 * Dry run by default. It reads Google and the database and writes nothing:
 *
 *   npm run tabs:backfill
 *
 * Then, to write:
 *
 *   npm run tabs:backfill -- --apply
 *
 * Uses DATABASE_URL from .env, so point that at the database to update.
 */
import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { addTabs, planTabs, type TabPlan } from "../src/lib/add-tabs";
import { fetchSheetCsv, SheetFetchError } from "../src/lib/sheets";
import { parseInstallationCsv } from "../src/lib/csv";
import { loadColumnSchema } from "../src/lib/column-schema";

const apply = process.argv.includes("--apply");

function databaseHost(): string {
  try {
    return new URL(process.env.DATABASE_URL ?? "").host || "unknown";
  } catch {
    return "unknown";
  }
}

/** What adding a tab would do, without writing: fetch and parse only. */
async function preview(fileId: string, gid: string): Promise<string> {
  try {
    const { csv } = await fetchSheetCsv({ fileId, gid });
    const parsed = parseInstallationCsv(csv, null, await loadColumnSchema());
    if (!parsed.matchedHeaders.includes("kitNo")) return "skip, no Kit No. column";
    return `add, ${parsed.rows.length.toLocaleString()} rows`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return error instanceof SheetFetchError ? `skip, ${message}` : `error, ${message}`;
  }
}

async function main() {
  console.log(`Database: ${databaseHost()}`);
  console.log(apply ? "Mode: APPLY, writing changes\n" : "Mode: dry run, nothing is written\n");

  const files = await prisma.sheet.findMany({
    distinct: ["fileId"],
    select: { fileId: true, name: true },
    orderBy: { createdAt: "asc" },
  });

  const totals = { spreadsheets: files.length, added: 0, rows: 0, skipped: 0, failed: 0, unreadable: 0 };

  for (const { fileId, name } of files) {
    let plan: TabPlan;
    try {
      // No fallback tab: if the list cannot be read there is nothing to add.
      plan = await planTabs(fileId);
    } catch (error) {
      totals.unreadable += 1;
      console.log(`${name}\n  could not list tabs: ${(error as Error).message}\n`);
      continue;
    }

    const title = plan.title ?? name;
    if (!plan.listed) {
      totals.unreadable += 1;
      console.log(`${title}\n  could not read the tab list, left as is\n`);
      continue;
    }

    console.log(
      `${title}\n  ${plan.tabs.length} tabs, ${plan.registered} already added, ${plan.newTabs.length} new`,
    );

    if (plan.newTabs.length === 0) {
      console.log();
      continue;
    }

    if (!apply) {
      for (const tab of plan.newTabs) {
        console.log(`  - ${tab.name}: ${await preview(fileId, tab.gid)}`);
      }
      console.log();
      continue;
    }

    const result = await addTabs(plan);
    for (const tab of result.added) {
      console.log(`  + added   ${tab.name}, ${tab.rowCount.toLocaleString()} rows`);
      totals.added += 1;
      totals.rows += tab.rowCount;
    }
    for (const tab of result.skipped) {
      console.log(`  - skipped ${tab.name}: ${tab.reason}`);
      totals.skipped += 1;
    }
    for (const tab of result.failed) {
      console.log(`  ! failed  ${tab.name}: ${tab.reason}`);
      totals.failed += 1;
    }
    console.log();
  }

  if (apply) {
    console.log(
      `Done. ${totals.spreadsheets} spreadsheets, ${totals.added} tabs added ` +
        `(${totals.rows.toLocaleString()} rows), ${totals.skipped} skipped, ` +
        `${totals.failed} failed, ${totals.unreadable} unreadable.`,
    );
    if (totals.failed > 0) console.log("Failed tabs can be retried by running this again.");
  } else {
    console.log(`Dry run done. Run with --apply to write: npm run tabs:backfill -- --apply`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
