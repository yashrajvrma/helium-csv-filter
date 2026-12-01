import { NextResponse } from "next/server";
import { updateColumn } from "@/lib/column-admin";
import { columnErrorResponse, readBody, updateColumnBody } from "@/lib/column-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Rename a column, or change an added column's type. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await readBody(request, updateColumnBody);
  if (!body.ok) return body.response;
  try {
    await updateColumn(id, body.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return columnErrorResponse(error);
  }
}
