import { prisma } from "@/lib/prisma";
import {
  BUILT_IN_KEYS,
  normalizeHeader,
  type ColumnInfo,
  type ColumnType,
} from "@/lib/columns";
import { Prisma } from "@/generated/prisma/client";

/**
 * Everything the Columns drawer can change: add a column, rename it, change an
 * added column's type, and add, edit, move or delete its equivalent headers.
 * Columns themselves are never deleted, so nothing ever cascades into rows.
 *
 * A change only saves the mapping. Stored rows are a snapshot of each sheet
 * as parsed at its last sync, so a change shows in the table once a sheet is
 * next synced, by Refresh or Sync all. Nothing is re-synced automatically.
 */

export interface HeaderConflict {
  headerId: string;
  header: string;
  columnId: string;
  columnLabel: string;
  /** The other column's own label, which cannot be moved. */
  isPrimary: boolean;
}

/** A change the page should explain to the user rather than a crash. */
export class ColumnError extends Error {
  constructor(
    message: string,
    public status: number = 400,
    public conflict?: HeaderConflict,
  ) {
    super(message);
    this.name = "ColumnError";
  }
}

/** Trimmed, with at least one letter or digit, since matching ignores the rest. */
function cleanHeader(text: string): { header: string; normalized: string } {
  const header = text.trim().replace(/\s+/g, " ");
  const normalized = normalizeHeader(header);
  if (!normalized) {
    throw new ColumnError("A header needs at least one letter or digit.");
  }
  return { header, normalized };
}

async function findConflict(
  normalized: string,
  allowColumnId?: string,
): Promise<HeaderConflict | null> {
  const existing = await prisma.columnHeader.findUnique({
    where: { normalized },
    include: { column: { select: { id: true, label: true } } },
  });
  if (!existing || existing.columnId === allowColumnId) return null;
  return {
    headerId: existing.id,
    header: existing.header,
    columnId: existing.column.id,
    columnLabel: existing.column.label,
    isPrimary: existing.isPrimary,
  };
}

/**
 * The header is taken. Say whether it is another column's own name or one of
 * its equivalent headers, since those read very differently to the user.
 */
function conflictError(header: string, conflict: HeaderConflict): ColumnError {
  return new ColumnError(
    conflict.isPrimary
      ? `"${header}" already exists as a column name.`
      : `"${header}" is already an equivalent header of "${conflict.columnLabel}".`,
    409,
    conflict,
  );
}

async function assertFree(header: string, normalized: string, allowColumnId?: string) {
  const conflict = await findConflict(normalized, allowColumnId);
  if (conflict) throw conflictError(header, conflict);
}

/** Two requests racing for the same header: the unique index catches the loser. */
function rethrowUnique(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new ColumnError("That header was just mapped by someone else. Reload and try again.", 409);
  }
  throw error;
}

/** "Warranty Expiry" -> "warrantyExpiry", unique, never a built-in's key. */
async function keyFor(label: string): Promise<string> {
  const words = label.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  let base = words
    .map((w, i) => (i === 0 ? w : w[0].toUpperCase() + w.slice(1)))
    .join("")
    .slice(0, 48);
  if (!base || /^\d/.test(base)) base = "column" + (base ? base[0].toUpperCase() + base.slice(1) : "");

  const taken = new Set(
    (
      await prisma.column.findMany({
        where: { key: { startsWith: base } },
        select: { key: true },
      })
    ).map((c) => c.key),
  );
  let key = base;
  for (let n = 2; taken.has(key) || BUILT_IN_KEYS.has(key); n++) key = base + n;
  return key;
}

// ---------------------------------------------------------------------------
// Reads

export interface HeaderView {
  id: string;
  header: string;
  isPrimary: boolean;
  /** Synced sheets whose last sync carried this header. */
  sheetCount: number;
}

export interface ColumnView extends ColumnInfo {
  headers: HeaderView[];
  /** Synced sheets that fill this column from any of its headers. */
  sheetCount: number;
}

export interface ColumnsOverview {
  columns: ColumnView[];
}

export async function getColumnsOverview(): Promise<ColumnsOverview> {
  const [columns, sheets] = await Promise.all([
    prisma.column.findMany({
      orderBy: { position: "asc" },
      include: {
        headers: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      },
    }),
    prisma.sheet.findMany({
      where: { lastSyncedAt: { not: null } },
      select: { headers: true },
    }),
  ]);

  const headerCounts = new Map<string, number>();
  const columnOf = new Map<string, string>();
  for (const c of columns) for (const h of c.headers) columnOf.set(h.normalized, c.id);

  const columnCounts = new Map<string, number>();
  for (const sheet of sheets) {
    const filled = new Set<string>();
    for (const n of sheet.headers) {
      headerCounts.set(n, (headerCounts.get(n) ?? 0) + 1);
      const columnId = columnOf.get(n);
      if (columnId) filled.add(columnId);
    }
    for (const id of filled) columnCounts.set(id, (columnCounts.get(id) ?? 0) + 1);
  }

  return {
    columns: columns.map((c) => ({
      id: c.id,
      key: c.key,
      label: c.label,
      type: c.type,
      builtIn: c.builtIn,
      position: c.position,
      sheetCount: columnCounts.get(c.id) ?? 0,
      headers: c.headers.map((h) => ({
        id: h.id,
        header: h.header,
        isPrimary: h.isPrimary,
        sheetCount: headerCounts.get(h.normalized) ?? 0,
      })),
    })),
  };
}

// ---------------------------------------------------------------------------
// Writes

export async function createColumn(input: {
  label: string;
  type: ColumnType;
  headers: string[];
}): Promise<ColumnInfo> {
  const primary = cleanHeader(input.label);
  const extras = new Map<string, string>();
  for (const text of input.headers) {
    const h = cleanHeader(text);
    if (h.normalized !== primary.normalized) extras.set(h.normalized, h.header);
  }

  await assertFree(primary.header, primary.normalized);
  for (const [normalized, header] of extras) await assertFree(header, normalized);

  const key = await keyFor(primary.header);
  const last = await prisma.column.aggregate({ _max: { position: true } });

  let column;
  try {
    column = await prisma.column.create({
      data: {
        key,
        label: primary.header,
        type: input.type,
        builtIn: false,
        position: (last._max.position ?? 0) + 1,
        headers: {
          create: [
            { header: primary.header, normalized: primary.normalized, isPrimary: true },
            ...[...extras].map(([normalized, header]) => ({ header, normalized })),
          ],
        },
      },
    });
  } catch (error) {
    rethrowUnique(error);
  }

  const { createdAt, updatedAt, ...info } = column;
  void createdAt;
  void updatedAt;
  return info;
}

/**
 * Rename any column, built-in or added, and change an added column's type.
 *
 * Renaming keeps the old name as an equivalent header, so every sheet that
 * used it keeps matching. Delete that equivalent afterwards if it is unwanted.
 */
export async function updateColumn(
  id: string,
  input: { label?: string; type?: ColumnType },
): Promise<void> {
  const column = await prisma.column.findUnique({
    where: { id },
    include: { headers: true },
  });
  if (!column) throw new ColumnError("That column no longer exists.", 404);

  if (input.type && input.type !== column.type && column.builtIn) {
    throw new ColumnError(
      "A built-in column's type cannot change. Its values are stored in a typed database column.",
    );
  }

  const next = input.label !== undefined ? cleanHeader(input.label) : null;
  const primary = column.headers.find((h) => h.isPrimary);

  try {
    await prisma.$transaction(async (tx) => {
      if (next && next.header !== column.label) {
        await assertFree(next.header, next.normalized, column.id);

        if (!primary || primary.normalized !== next.normalized) {
          const own = column.headers.find(
            (h) => !h.isPrimary && h.normalized === next.normalized,
          );
          // Already one of this column's equivalents: it becomes the primary.
          if (own) await tx.columnHeader.delete({ where: { id: own.id } });
        }

        if (primary) {
          await tx.columnHeader.update({
            where: { id: primary.id },
            data: { header: next.header, normalized: next.normalized },
          });
          // Keep the old name matching.
          if (primary.normalized !== next.normalized) {
            await tx.columnHeader.create({
              data: {
                columnId: column.id,
                header: primary.header,
                normalized: primary.normalized,
              },
            });
          }
        } else {
          await tx.columnHeader.create({
            data: {
              columnId: column.id,
              header: next.header,
              normalized: next.normalized,
              isPrimary: true,
            },
          });
        }
      }

      await tx.column.update({
        where: { id },
        data: {
          ...(next ? { label: next.header } : {}),
          ...(input.type && !column.builtIn ? { type: input.type } : {}),
        },
      });
    });
  } catch (error) {
    if (error instanceof ColumnError) throw error;
    rethrowUnique(error);
  }
}

export async function addHeader(columnId: string, text: string): Promise<void> {
  const column = await prisma.column.findUnique({ where: { id: columnId } });
  if (!column) throw new ColumnError("That column no longer exists.", 404);

  const { header, normalized } = cleanHeader(text);
  const conflict = await findConflict(normalized);
  if (conflict) {
    if (conflict.columnId === columnId) {
      throw new ColumnError(
        conflict.isPrimary
          ? `"${header}" is already this column's name.`
          : `"${header}" is already an equivalent header of "${column.label}".`,
        409,
      );
    }
    throw conflictError(header, conflict);
  }

  try {
    await prisma.columnHeader.create({ data: { columnId, header, normalized } });
  } catch (error) {
    rethrowUnique(error);
  }
}

/** Change a header's spelling, or move it to another column. */
export async function updateHeader(
  id: string,
  input: { header?: string; columnId?: string },
): Promise<void> {
  const existing = await prisma.columnHeader.findUnique({ where: { id } });
  if (!existing) throw new ColumnError("That header no longer exists.", 404);
  if (existing.isPrimary) {
    throw new ColumnError(
      "This is the column's own name. Rename the column to change it.",
    );
  }

  const data: Prisma.ColumnHeaderUncheckedUpdateInput = {};

  if (input.columnId && input.columnId !== existing.columnId) {
    const target = await prisma.column.findUnique({ where: { id: input.columnId } });
    if (!target) throw new ColumnError("That column no longer exists.", 404);
    data.columnId = target.id;
  }

  if (input.header !== undefined) {
    const next = cleanHeader(input.header);
    if (next.normalized !== existing.normalized) {
      const conflict = await findConflict(next.normalized);
      if (conflict) throw conflictError(next.header, conflict);
      data.normalized = next.normalized;
    }
    data.header = next.header;
  }

  if (Object.keys(data).length === 0) return;

  try {
    await prisma.columnHeader.update({ where: { id }, data });
  } catch (error) {
    rethrowUnique(error);
  }
}

export async function deleteHeader(id: string): Promise<void> {
  const existing = await prisma.columnHeader.findUnique({ where: { id } });
  if (!existing) throw new ColumnError("That header no longer exists.", 404);
  if (existing.isPrimary) {
    throw new ColumnError(
      "This is the column's own name and cannot be deleted. Rename the column instead.",
    );
  }

  await prisma.columnHeader.delete({ where: { id } });
}
