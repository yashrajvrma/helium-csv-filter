/**
 * Exercises the sync write path against a local CSV.
 *
 * Everything here is the real code except the HTTP fetch: same parser, same
 * wholesale replace, same chunked insert, same Sheet bookkeeping. Useful for
 * checking throughput without needing a live Google link.
 *
 *   npm run sync:test -- "path/to/sheet.csv"
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { parseInstallationCsv } from "../src/lib/csv";
import { loadColumnSchema } from "../src/lib/column-schema";

const CHUNK_SIZE = Number(process.env.CHUNK_SIZE) || 1000;

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Pass a CSV path: npm run sync:test -- "sheet.csv"');

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  });

  const name = path.basename(file).replace(/\.csv$/i, "");
  const fileId = "local-" + Buffer.from(name).toString("hex").slice(0, 24);

  const sheet = await prisma.sheet.upsert({
    where: { fileId_gid: { fileId, gid: "0" } },
    update: {},
    create: { name, url: "local://" + name, fileId, gid: "0" },
  });

  const schema = await loadColumnSchema(prisma);
  const parseStart = Date.now();
  const parsed = parseInstallationCsv(fs.readFileSync(file, "utf8"), name, schema);
  console.log(
    `parsed ${parsed.rows.length.toLocaleString()} rows in ${Date.now() - parseStart} ms ` +
      `(skipped ${parsed.skippedNoKit.toLocaleString()} without a kit, ${parsed.duplicateInFile} repeats)`,
  );

  const data = parsed.rows.map(({ sourceSheet, ...rest }, rowIndex) => {
    void sourceSheet; // the Row model tracks its sheet by id instead
    return { ...rest, sheetId: sheet.id, rowIndex };
  });

  const writeStart = Date.now();
  await prisma.$transaction(
    async (tx) => {
      await tx.row.deleteMany({ where: { sheetId: sheet.id } });
      for (let i = 0; i < data.length; i += CHUNK_SIZE) {
        await tx.row.createMany({ data: data.slice(i, i + CHUNK_SIZE) });
      }
    },
    { timeout: 120_000, maxWait: 15_000 },
  );
  const writeMs = Date.now() - writeStart;

  await prisma.sheet.update({
    where: { id: sheet.id },
    data: {
      syncStatus: "READY",
      lastSyncedAt: new Date(),
      rowCount: data.length,
      skippedNoKit: parsed.skippedNoKit,
      duplicates: parsed.duplicateInFile,
    },
  });

  const queries = Math.ceil(data.length / CHUNK_SIZE) + 1;
  console.log(
    `wrote ${data.length.toLocaleString()} rows in ${writeMs} ms ` +
      `(${queries} queries, ${Math.round(data.length / (writeMs / 1000)).toLocaleString()} rows/sec)`,
  );
  console.log("sheet id:", sheet.id);
  console.log("rows in table:", (await prisma.row.count()).toLocaleString());

  await prisma.$disconnect();
}

main();
