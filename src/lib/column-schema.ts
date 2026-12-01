import { prisma as defaultPrisma } from "@/lib/prisma";
import type { PrismaClient } from "@/generated/prisma/client";
import type { ColumnInfo } from "@/lib/columns";

/**
 * The column list and header mapping, read from the database.
 *
 * Every sync loads this fresh, which is what makes a mapping edited on the
 * Columns page apply on the very next sync without a deploy. It is two small
 * tables, a few dozen columns and a couple of hundred headers, so one query.
 * On Vercel each request is its own process anyway, so there is no cache to
 * invalidate.
 */
export interface ColumnSchema {
  /** Every column, in table order. */
  columns: ColumnInfo[];
  /** normalizeHeader(header) to the column it fills. */
  lookup: Map<string, ColumnInfo>;
}

export async function loadColumnSchema(
  db: Pick<PrismaClient, "column"> = defaultPrisma,
): Promise<ColumnSchema> {
  const rows = await db.column.findMany({
    orderBy: { position: "asc" },
    include: { headers: { select: { normalized: true } } },
  });

  if (rows.length === 0) {
    throw new Error(
      "The column list is empty. Seed it with npm run db:seed.",
    );
  }

  const columns: ColumnInfo[] = [];
  const lookup = new Map<string, ColumnInfo>();
  for (const { headers, createdAt, updatedAt, ...row } of rows) {
    void createdAt;
    void updatedAt;
    const column: ColumnInfo = row;
    columns.push(column);
    for (const h of headers) lookup.set(h.normalized, column);
  }

  return { columns, lookup };
}

/** Just the column list, for the table and exports. */
export async function loadColumns(): Promise<ColumnInfo[]> {
  const rows = await defaultPrisma.column.findMany({
    orderBy: { position: "asc" },
    select: {
      id: true,
      key: true,
      label: true,
      type: true,
      builtIn: true,
      position: true,
    },
  });
  return rows;
}
