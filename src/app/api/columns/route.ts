import { NextResponse } from "next/server";
import { createColumn, getColumnsOverview } from "@/lib/column-admin";
import { columnErrorResponse, createColumnBody, readBody } from "@/lib/column-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every column with its headers and usage, for the table and the Columns page. */
export async function GET() {
  return NextResponse.json(await getColumnsOverview());
}

/** Add a column. Columns are never deleted, so there is no DELETE here. */
export async function POST(request: Request) {
  const body = await readBody(request, createColumnBody);
  if (!body.ok) return body.response;
  try {
    return NextResponse.json({ column: await createColumn(body.data) }, { status: 201 });
  } catch (error) {
    return columnErrorResponse(error);
  }
}
