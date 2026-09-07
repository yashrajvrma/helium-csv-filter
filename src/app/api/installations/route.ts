import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { SEARCHABLE_FIELDS } from "@/lib/columns";
import { mobileDigits } from "@/lib/csv";
import type { Prisma } from "@/generated/prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

/**
 * One case insensitive "contains" clause per searchable column.
 *
 * Mobiles are stored as bare digits, so a number typed with its formatting
 * ("+91 98765 43210", "098765 43210") would never match on the raw text. When
 * the term reduces to a run of digits, that reduced form gets its own clause.
 */
function buildOr(q: string): Prisma.InstallationWhereInput[] {
  const clauses = SEARCHABLE_FIELDS.map((field) => ({
    [field]: { contains: q, mode: "insensitive" },
  })) as Prisma.InstallationWhereInput[];

  const digits = mobileDigits(q);
  if (digits.length >= 6 && digits !== q) {
    clauses.push({ mobile: { contains: digits } });
  }

  return clauses;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const q = (searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE),
  );

  const where: Prisma.InstallationWhereInput = q ? { OR: buildOr(q) } : {};

  const [total, rows] = await Promise.all([
    prisma.installation.count({ where }),
    prisma.installation.findMany({
      where,
      orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return NextResponse.json({
    rows,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  });
}
