import { NextResponse } from "next/server";
import { deleteHeader, updateHeader } from "@/lib/column-admin";
import { columnErrorResponse, readBody, updateHeaderBody } from "@/lib/column-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Change an equivalent header's spelling, or move it to another column. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await readBody(request, updateHeaderBody);
  if (!body.ok) return body.response;
  try {
    await updateHeader(id, body.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return columnErrorResponse(error);
  }
}

/** Delete an equivalent header. A column's own name cannot be deleted. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    await deleteHeader(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return columnErrorResponse(error);
  }
}
