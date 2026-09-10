import { NextResponse } from "next/server";
import { syncSheet } from "@/lib/sync";
import { SheetFetchError } from "@/lib/sheets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The Refresh button. Pulls the sheet again and replaces its rows. */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  try {
    return NextResponse.json({ result: await syncSheet(id) });
  } catch (error) {
    if (error instanceof SheetFetchError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: "The refresh failed." }, { status: 500 });
  }
}
