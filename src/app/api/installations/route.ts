import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { SEARCHABLE_FIELDS } from "@/lib/columns";
import type { Prisma } from "@/generated/prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const q = (searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE),
  );

  const where: Prisma.InstallationWhereInput = q
    ? {
        OR: SEARCHABLE_FIELDS.map((field) => ({
          [field]: { contains: q, mode: "insensitive" },
        })) as Prisma.InstallationWhereInput[],
      }
    : {};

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
