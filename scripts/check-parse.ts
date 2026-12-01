/**
 * Dry-runs local CSVs through the parser with the header mapping from the
 * database, the same mapping a sync uses. Reads the database, writes nothing.
 *
 *   npm run sheet:check -- "sheet.csv"
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { parseInstallationCsv } from "../src/lib/csv";
import { loadColumnSchema } from "../src/lib/column-schema";

const files = process.argv.slice(2);

async function main() {
  const schema = await loadColumnSchema();

  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    const r = parseInstallationCsv(text, path.basename(f), schema);
    console.log("#".repeat(60));
    console.log(path.basename(f));
    console.log("  totalDataRows:", r.totalDataRows);
    console.log("  parsed rows  :", r.rows.length);
    console.log("  skippedNoKit :", r.skippedNoKit);
    console.log("  dupInFile    :", r.duplicateInFile);
    console.log("  matched      :", r.matchedHeaders.join(", "));
    console.log("  unknown      :", r.unknownHeaders.join(" | "));
    console.log("  sample       :", JSON.stringify(r.rows[0]));
    const n = r.rows.length;
    const c = (fn: (x: (typeof r.rows)[0]) => unknown) => r.rows.filter(fn).length;
    console.log(
      `  fill: mobile=${c((x) => x.mobile)}/${n} delivery=${c((x) => x.deliveryDate)} install=${c((x) => x.installDate)} status=${c((x) => x.status)} city=${c((x) => x.city)}`,
    );
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
