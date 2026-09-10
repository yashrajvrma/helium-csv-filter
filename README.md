# Helium Installation Search

Register a Google Sheets link once, then search it. Refresh pulls the latest
from the sheet.

Stack: Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + TanStack Query +
Prisma + PostgreSQL (Neon).

## Running it

```bash
npm install
npm run db:migrate
npm run dev
```

Open http://localhost:3000, open the sheet picker, and paste a link.

`DATABASE_URL` lives in `.env`. There are no other secrets: reading a public
sheet needs no Google credentials at all.

| Command | What it does |
| --- | --- |
| `npm run db:migrate` | Applies the schema. |
| `npm run sheet:template` | Regenerates the template CSV after a column change. |
| `npm run sheet:check -- "sheet.csv"` | Dry-runs a local CSV, reports what would map, writes nothing. |
| `npm run sync:test -- "sheet.csv"` | Loads a local CSV through the real sync write path, for throughput checks. |

## How it works

A **Sheet** is a registered link. Its **Rows** are a disposable snapshot of what
that sheet held at the last refresh. Nothing here is a system of record, so a
refresh does the simplest possible thing:

```
fetch the CSV  ->  parse  ->  DELETE all rows for this sheet  ->  bulk insert
```

No upserts, no diffing, no unique constraint to check per row. All of it runs in
one transaction, so a refresh that fails partway leaves the previous rows intact.

### Reading the sheet

The sheet must be shared as **"Anyone with the link" → Viewer**. That exposes
every tab at a plain export URL, which is all this needs:

```
https://docs.google.com/spreadsheets/d/{FILE_ID}/export?format=csv&gid={GID}
```

No API key, no service account, no Google client library.

The catch, handled in [src/lib/sheets.ts](src/lib/sheets.ts): a sheet that is
**not** public does not fail cleanly. Google answers with an HTML sign-in or
not-found page, which a CSV parser would happily turn into junk rows. So every
response is checked for `text/csv` before it is parsed, and anything else
becomes a message telling the user to fix the sharing setting.

Bear in mind what that sharing setting means. Anyone holding the URL can read
every name, phone number and address in the sheet, with no Google login. If that
is not acceptable, the fix is a service account, and the fetch layer is the only
part that would change.

### Refreshing

Refresh is manual, one button per sheet, with "synced 3 minutes ago" beside it.

A sheet's name always comes from Google, never typed. The CSV download carries a
`Content-Disposition` filename of `{Spreadsheet} - {Tab}.csv`, which is parsed in
`titleFromDisposition`. Every refresh re-reads it, so renaming a tab in Google
and hitting Refresh renames it here too.

Removing a sheet asks for confirmation first, naming the sheet and the row count
that goes with it.

There is no automatic re-sync. Detecting that a sheet changed without
downloading it needs the Drive API's `modifiedTime`, which needs credentials.
Until then, polling would mean re-downloading every sheet on a timer.

Concurrent refreshes of the same sheet are collapsed into one run, so two people
hitting the button at once cannot race two wholesale replaces over each other.

### Performance

Measured against Neon in ap-southeast-1, on a 5,349 row sheet:

| Step | Time |
| --- | --- |
| Parse CSV | 188 ms |
| Write to Postgres | 6.3 s, **4 queries**, ~850 rows/sec |

The row count is not the query count. `createMany` compiles to a multi-row
`INSERT`, so 5,349 rows is 4 statements. Chunk size was tuned by measurement:
1000 gave ~700 rows/sec, 2000 gave ~850, 5000 dropped back to ~720. Expect
roughly 12 seconds for a 10k row sheet, dominated by network latency.

## The sheet format

The importer reads **23 columns**. Only **Kit No.** is required. Every other
column can be missing from the file or blank in a row. Column order does not
matter, headers are matched by name.

| Column | Notes |
| --- | --- |
| `Kit No.` | Required. |
| `Order No.` | |
| `Customer Name` | |
| `Mobile` | Stored as digits only. |
| `Email` | |
| `Address` | |
| `City` | |
| `State` | |
| `Pincode` | |
| `Zone` | |
| `AC Units` | Whole number. |
| `Delivery Date` | `DD-MM-YYYY` |
| `Batch` | |
| `Source` | |
| `Status` | |
| `Installation Date` | `DD-MM-YYYY` |
| `Technician Name` | |
| `Service Partner` | |
| `Indoor Unit Serial No.` | |
| `Outdoor Unit Serial No.` | |
| `Installation Photos` | Drive link or similar. |
| `Remarks` | |
| `Billing Status` | |

A ready to use header row is in [docs/installation-sheet-template.csv](docs/installation-sheet-template.csv).

### Dates

`DD-MM-YYYY`. `DD/MM/YYYY`, `DD.MM.YYYY`, two digit years and `YYYY-MM-DD` are
also accepted. Day always comes first, so a US style `MM/DD` entry imports as
the wrong date silently. That is the reason to standardise on one format.

Anything unparseable (`3rd Party`, `#VALUE!`, `NA`, `-`) is stored empty rather
than failing the row.

### Header names

Matching ignores case, spaces and punctuation, so `Kit No.`, `kit no` and
`KIT_NO` all work. The older header spellings from the master, Jaipur and Mumbai
sheets are kept as aliases in [src/lib/columns.ts](src/lib/columns.ts).

### Rows that are skipped

- No kit number. The master sheet carries around 14,600 of these as empty
  spreadsheet padding.
- A kit number repeated within one sheet. The first occurrence wins.

The same kit appearing in two different sheets is fine and is not deduplicated.

## Search

Matches case insensitively against these 15 columns, with partial matches
everywhere:

| | |
| --- | --- |
| Kit No. | Status |
| Order No. | Technician Name |
| Customer Name | Service Partner |
| Mobile | Indoor Unit Serial No. |
| Email | Outdoor Unit Serial No. |
| Address | Remarks |
| City | |
| State | |
| Pincode | |

Mobiles are stored as bare digits, and a search term is reduced the same way
before matching, so `+91 98765 43210`, `098765 43210`, `98765-43210` and
`9876543210` all find the same row. `mobileDigits` in
[src/lib/csv.ts](src/lib/csv.ts) is shared by import and search so the two
cannot drift apart.

The picker scopes search to any subset of sheets, or all of them. Results are 25
per page and the table shows all 23 columns plus which sheet each row came from.

## Export

Exports whatever the current search and sheet selection produce, not just the
visible page. Streamed in batches of 2000 so a large export never holds the
whole result set in memory. Dates come out as `DD-MM-YYYY`.

## Layout

| Path | What it does |
| --- | --- |
| [src/lib/columns.ts](src/lib/columns.ts) | Column names, aliases and types. The one place to edit when the sheet changes. |
| [src/lib/csv.ts](src/lib/csv.ts) | CSV parsing, header matching, date and mobile cleanup. |
| [src/lib/sheets.ts](src/lib/sheets.ts) | Google Sheets URL parsing and CSV fetching. |
| [src/lib/sync.ts](src/lib/sync.ts) | The refresh: fetch, parse, replace, bookkeeping. |
| [src/lib/search.ts](src/lib/search.ts) | Shared search and sheet scoping clauses. |
| [src/lib/prisma.ts](src/lib/prisma.ts) | Prisma client. |
| [src/app/api/sheets/route.ts](src/app/api/sheets/route.ts) | List and add sheets. |
| [src/app/api/sheets/[id]/route.ts](src/app/api/sheets/%5Bid%5D/route.ts) | Remove a sheet and its rows. |
| [src/app/api/sheets/[id]/sync/route.ts](src/app/api/sheets/%5Bid%5D/sync/route.ts) | The refresh button. |
| [src/app/api/rows/route.ts](src/app/api/rows/route.ts) | Search and pagination. |
| [src/app/api/rows/export/route.ts](src/app/api/rows/export/route.ts) | Streaming CSV export. |
| [src/components/sheet-manager.tsx](src/components/sheet-manager.tsx) | Sheet picker, add dialog, refresh and remove. |
| [src/app/page.tsx](src/app/page.tsx) | The single page. |
| [prisma/schema.prisma](prisma/schema.prisma) | Database schema. |

## Look and feel

Fonts and colours come from helium-production. Inter for body text, Gatwick for
headings (woff2 files in [public/fonts/](public/fonts/)), on the Helium teal
`#3b787b`, deep green `#033129`, gold `#f5b841` and warm off white `#f5f5f0`.

Light only on purpose. There is no dark block in the CSS.

## Adding a column later

1. Add it to `COLUMNS` in `src/lib/columns.ts`.
2. Add the field to `model Row` in `prisma/schema.prisma`.
3. Map it in `parseInstallationCsv` in `src/lib/csv.ts` and in `toRowCreate` in
   `src/lib/sync.ts`.
4. `npm run db:migrate`
5. Add it to `SEARCHABLE_FIELDS` if it should be searchable.
