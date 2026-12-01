/**
 * Seeds the 24 built-in columns and every header spelling the app matched
 * before header mappings moved into the database.
 *
 *   npm run db:seed
 *
 * Uses DATABASE_URL from .env, so point that at the database to seed, or pass
 * it inline: DATABASE_URL="postgres://..." npm run db:seed
 *
 * Safe to run any number of times, on dev or prod:
 *   - A built-in column that already exists is left exactly as it is, label,
 *     headers and all, so a rename or an equivalent deleted from the Columns
 *     drawer is never undone by running this again.
 *   - Only a missing built-in column is created, together with its headers.
 *   - Columns added from the drawer are never touched.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { BUILT_IN_COLUMNS, normalizeHeader, type FieldKey } from "../src/lib/columns";

/**
 * Header spellings found in the master, Jaipur, Mumbai and client sheets, as
 * they were hard coded in src/lib/columns.ts. Each column's own label and its
 * key ("photosUrl") also match, and are added below.
 */
const ALIASES: Record<FieldKey, string[]> = {
  kitNo: ["KIT", "Kit ID", "kit id", "Kit Number", "Kit"],
  orderNo: ["order no.", "Reference No.", "Ref No", "Order ID", "Order / Reference No.", "CaseID"],
  customerName: ["Consignee Name", "Customer", "Name", "FirstName"],
  mobile: ["Mobile No", "Mobile Number", "Phone", "Phone No", "Contact", "Contact No", "MobilePhone"],
  email: ["Email Id", "Email ID", "Mail", "Email Address"],
  address: ["Delivery Address", "Customer Address"],
  city: ["Destination City"],
  state: ["Destination State"],
  pincode: ["PIN", "Pin Code", "Postal Code", "Zip"],
  zone: ["Region"],
  acUnits: ["Ac Units", "No of Units", "Units", "Qty", "Quantity"],
  deliveryDate: ["Actual Date of Delivery", "Date of Delivery", "Delivered Date"],
  batch: [],
  source: ["Channel"],
  status: ["Installation Status"],
  callAssignDate: ["Call Assigned Date", "Partner Acknowledgement", "Partner Acknowledgment", "Partner Acknowledged On"],
  installDate: ["Actual Visit Date", "close date", "Close Date", "Closed Date", "Install Date"],
  technicianName: ["Technician", "Engineer Name"],
  servicePartner: ["Partner"],
  indoorSerialNo: ["Indoor Unit Serial Number", "IDU Serial Number", "IDU Serial No"],
  outdoorSerialNo: ["Outdoor Unit Serial Number", "ODU Serial Number", "ODU Serial No"],
  photosUrl: ["Installation Serial Number & Photos", "Photos", "Photo Link"],
  remarks: ["Remark", "Comments", "Note", "Notes"],
  billingStatus: [],
};

/** Label first (the primary header), then the key, then the aliases, deduplicated. */
function headersFor(key: FieldKey, label: string) {
  const seen = new Set<string>();
  const out: { header: string; normalized: string; isPrimary: boolean }[] = [];
  for (const [i, header] of [label, key, ...ALIASES[key]].entries()) {
    const normalized = normalizeHeader(header);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push({ header, normalized, isPrimary: i === 0 });
  }
  return out;
}

function databaseHost(url: string): string {
  try {
    return new URL(url).host || "unknown";
  } catch {
    return "unknown";
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  console.log(`Seeding columns on ${databaseHost(url)}`);

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

  try {
    const summary = await prisma.$transaction(async (tx) => {
      const existing = new Set(
        (await tx.column.findMany({ select: { key: true } })).map((c) => c.key),
      );

      // Headers already taken by some column, built-in or added. A spelling
      // the client has since mapped elsewhere stays where they put it.
      const taken = new Set(
        (await tx.columnHeader.findMany({ select: { normalized: true } })).map(
          (h) => h.normalized,
        ),
      );

      const created: string[] = [];
      let headers = 0;
      let skippedHeaders = 0;

      for (const [index, col] of BUILT_IN_COLUMNS.entries()) {
        if (existing.has(col.key)) continue;

        const rows = headersFor(col.key, col.label).filter((h) => {
          if (taken.has(h.normalized)) {
            skippedHeaders++;
            return false;
          }
          taken.add(h.normalized);
          return true;
        });

        await tx.column.create({
          data: {
            id: "col_" + col.key,
            key: col.key,
            label: col.label,
            type: col.type,
            builtIn: true,
            position: index + 1,
            headers: { create: rows },
          },
        });
        created.push(col.label);
        headers += rows.length;
      }

      return { created, headers, skippedHeaders, alreadyThere: existing.size };
    }, {
      // Prisma's default is two seconds to get a connection for the
      // transaction. A suspended Neon compute takes longer than that to wake,
      // which fails with P2028 "Unable to start a transaction in the given
      // time". Same budget as a sheet sync.
      maxWait: 15_000,
      timeout: 60_000,
    });

    if (summary.created.length === 0) {
      console.log(`Nothing to do. All ${BUILT_IN_COLUMNS.length} built-in columns already exist.`);
    } else {
      console.log(
        `Created ${summary.created.length} column(s) with ${summary.headers} header(s): ${summary.created.join(", ")}`,
      );
    }
    if (summary.skippedHeaders > 0) {
      console.log(
        `Left out ${summary.skippedHeaders} header(s) already mapped to another column.`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
