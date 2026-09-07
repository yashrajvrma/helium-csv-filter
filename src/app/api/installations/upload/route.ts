import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseInstallationCsv } from "@/lib/csv";
import { COLUMNS, LABELS } from "@/lib/columns";

export const runtime = "nodejs";
export const maxDuration = 60;

const CHUNK_SIZE = 1000;

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Could not read the upload. Send the file as form data." },
      { status: 400 },
    );
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file was attached." }, { status: 400 });
  }
  if (!/\.csv$/i.test(file.name)) {
    return NextResponse.json(
      { error: "Only .csv files can be uploaded. Export the sheet as CSV first." },
      { status: 400 },
    );
  }

  const text = await file.text();
  const result = parseInstallationCsv(text, file.name);

  if (!result.matchedHeaders.includes("kitNo")) {
    return NextResponse.json(
      {
        error:
          "No Kit No. column found. The sheet needs a column named \"Kit No.\" to import.",
        unknownHeaders: result.unknownHeaders,
      },
      { status: 400 },
    );
  }

  if (result.rows.length === 0) {
    return NextResponse.json(
      { error: "No rows with a kit number were found in this file." },
      { status: 400 },
    );
  }

  let inserted = 0;
  for (let i = 0; i < result.rows.length; i += CHUNK_SIZE) {
    const chunk = result.rows.slice(i, i + CHUNK_SIZE);
    const { count } = await prisma.installation.createMany({
      data: chunk,
      skipDuplicates: true,
    });
    inserted += count;
  }

  const missingHeaders = COLUMNS.filter(
    (c) => !result.matchedHeaders.includes(c.key),
  ).map((c) => c.label);

  return NextResponse.json({
    fileName: file.name,
    totalDataRows: result.totalDataRows,
    parsed: result.rows.length,
    inserted,
    skippedExisting: result.rows.length - inserted,
    skippedNoKit: result.skippedNoKit,
    duplicateInFile: result.duplicateInFile,
    matchedHeaders: result.matchedHeaders.map((k) => LABELS[k]),
    missingHeaders,
    unknownHeaders: result.unknownHeaders,
  });
}
