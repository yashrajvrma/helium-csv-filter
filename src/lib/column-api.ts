import { NextResponse } from "next/server";
import { z } from "zod";
import { ColumnError } from "@/lib/column-admin";
import { COLUMN_TYPES } from "@/lib/columns";

/** Request bodies for the Columns page routes. */

const header = z.string().trim().min(1, "Type a header.").max(120, "Keep headers under 120 characters.");
const columnType = z.enum(COLUMN_TYPES as [string, ...string[]]).transform(
  (t) => t as (typeof COLUMN_TYPES)[number],
);

export const createColumnBody = z.object({
  label: header,
  type: columnType.default("TEXT"),
  headers: z.array(header).max(50).default([]),
});

export const updateColumnBody = z
  .object({ label: header.optional(), type: columnType.optional() })
  .refine((b) => b.label !== undefined || b.type !== undefined, "Nothing to change.");

export const addHeaderBody = z.object({ header });

export const updateHeaderBody = z
  .object({ header: header.optional(), columnId: z.string().min(1).optional() })
  .refine((b) => b.header !== undefined || b.columnId !== undefined, "Nothing to change.");

/** Parse a JSON body, or answer 400 with the first validation message. */
export async function readBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Expected a JSON body." }, { status: 400 }) };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request." },
        { status: 400 },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

/** ColumnError carries its own status and, for 409, the header it clashed with. */
export function columnErrorResponse(error: unknown): NextResponse {
  if (error instanceof ColumnError) {
    return NextResponse.json(
      { error: error.message, conflict: error.conflict ?? null },
      { status: error.status },
    );
  }
  console.error(error);
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
}
