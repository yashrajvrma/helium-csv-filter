import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Removes the sheet and, by cascade, every row snapshotted from it. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const sheet = await prisma.sheet.findUnique({ where: { id } });
  if (!sheet) {
    return NextResponse.json({ error: "No such sheet." }, { status: 404 });
  }

  await prisma.sheet.delete({ where: { id } });
  return NextResponse.json({ removed: sheet.name });
}
