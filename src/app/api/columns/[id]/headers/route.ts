import { NextResponse } from "next/server";
import { addHeader } from "@/lib/column-admin";
import { addHeaderBody, columnErrorResponse, readBody } from "@/lib/column-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Add an equivalent header to a column. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await readBody(request, addHeaderBody);
  if (!body.ok) return body.response;
  try {
    await addHeader(id, body.data.header);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    return columnErrorResponse(error);
  }
}
