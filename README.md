# Helium Installation Search

Upload installation sheets as CSV and search every record from one page.

Stack: Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + TanStack Query +
Prisma + PostgreSQL (Neon).

## Running it

```bash
npm install
npm run db:migrate   # applies the schema to the database in DATABASE_URL
npm run db:seed      # 10 random rows so the page is not empty
npm run dev
```

Open http://localhost:3000. The page has an Upload CSV button, a search box, and
the results table with pagination.

`DATABASE_URL` lives in `.env`.

| Command | What it does |
| --- | --- |
| `npm run db:seed` | Inserts 10 random installations. Re-running replaces the previous seed rows and leaves real uploads alone. |
| `npm run db:clear` | Deletes every row in the table. |
| `npm run sheet:template` | Regenerates the template CSV after a column change. |
| `npm run sheet:check -- "sheet.csv"` | Dry-runs a sheet and reports what would map, without writing anything. |

## The sheet format

The importer reads **23 columns**. Only **Kit No.** is required. Every other
column can be missing from the file or blank in a row.

| Column | Notes |
| --- | --- |
| `Kit No.` | Required. Unique across the whole database. |
| `Order No.` | |
| `Customer Name` | |
| `Mobile` | Stored as digits only, so `+91 98765 43210` and `9876543210` both match in search. |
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
Regenerate it after changing the columns with `npm run sheet:template`.

### Dates

Every date column uses **`DD-MM-YYYY`** (for example `14-05-2026`). `DD/MM/YYYY`
and `YYYY-MM-DD` are also accepted so older exports still import. Anything else
is stored as empty rather than failing the row.

### Header names

Matching ignores case, spaces and punctuation, so `Kit No.`, `kit no` and
`KIT_NO` all work. The old header names from the master, Jaipur and Mumbai
sheets are kept as aliases in [src/lib/columns.ts](src/lib/columns.ts), so
existing exports import without being renamed first.

## Import rules

- Rows without a kit number are skipped. The master sheet has around 14,600 of
  these as empty spreadsheet padding.
- A kit number already in the database is skipped, so re-uploading a sheet does
  not create duplicates. It also does not update the existing row.
- A kit number repeated inside one file keeps the first occurrence.
- Columns the importer does not know are ignored and listed back in the upload
  summary.
- Spreadsheet error values (`#VALUE!`, `#N/A`, `-`, `NA`) are stored as empty.

## Search

The search box matches, case insensitively, against these 15 columns. Partial
matches work everywhere, so "hseed26" finds every kit starting with it.

| Column | Column |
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

Mobiles are stored as bare digits, so a number typed with its formatting is
reduced the same way before matching. `+91 98765 43210`, `098765 43210`,
`98765-43210` and `9876543210` all find the same row. See `mobileDigits` in
[src/lib/csv.ts](src/lib/csv.ts), which import and search share so the two can
never drift apart.

Results are 25 per page.

The table shows all 23 columns, with a border on every one. It scrolls sideways,
with Kit No. pinned to the left so you never lose track of which row you are
reading.

## Data fetching

Search and pagination run through TanStack Query, set up in
[src/app/providers.tsx](src/app/providers.tsx).

- Each query is keyed on `["installations", search, page]`, so a page you have
  already visited comes back from cache with no request.
- `staleTime` is 60 seconds, `gcTime` 5 minutes, and refetch on window focus is
  off. Rows only change when someone uploads a sheet.
- Paging uses `keepPreviousData`, so the current page stays on screen and dims
  while the next one loads instead of flashing empty.
- The upload is a mutation that invalidates the whole `installations` key on
  success, so every cached page picks up the new rows.

## Look and feel

Fonts and colours come from helium-production:

- Body text is Inter, loaded through `next/font`.
- Headings are Gatwick. The two woff2 files are copied into
  [public/fonts/](public/fonts/) and declared in
  [src/app/globals.css](src/app/globals.css).
- The palette is the Helium teal `#3b787b`, deep green `#033129`, gold accent
  `#f5b841`, on the warm off white `#f5f5f0`.

Light only on purpose. There is no dark block in the CSS, so the page stays
light even on a machine set to dark mode.

## Layout

| Path | What it does |
| --- | --- |
| [src/lib/columns.ts](src/lib/columns.ts) | Column names, aliases and types. The one place to edit when the sheet changes. |
| [src/lib/csv.ts](src/lib/csv.ts) | CSV parsing, header matching, date and mobile cleanup. |
| [src/lib/prisma.ts](src/lib/prisma.ts) | Prisma client. |
| [src/app/api/installations/upload/route.ts](src/app/api/installations/upload/route.ts) | `POST` the CSV. |
| [src/app/api/installations/route.ts](src/app/api/installations/route.ts) | `GET` search and pagination. |
| [src/app/page.tsx](src/app/page.tsx) | The single page. |
| [src/app/providers.tsx](src/app/providers.tsx) | TanStack Query client and cache settings. |
| [prisma/schema.prisma](prisma/schema.prisma) | Database schema. |
| [prisma/seed.ts](prisma/seed.ts) | Generates the 10 random seed rows. |

## Adding a column later

1. Add it to `COLUMNS` in `src/lib/columns.ts`.
2. Add the matching field to `model Installation` in `prisma/schema.prisma`.
3. Map it in `parseInstallationCsv` in `src/lib/csv.ts`.
4. `npm run db:migrate`
5. Add it to `TABLE_COLUMNS` or `SEARCHABLE_FIELDS` if it should show in the
   table or be searchable.

## Checking a sheet before uploading

```bash
npm run sheet:check -- "path/to/sheet.csv"
```

Prints how many rows parsed, which headers matched, and which were ignored,
without writing anything to the database.
