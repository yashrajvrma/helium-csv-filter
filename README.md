# Helium Installation Search

Register a Google Sheets link once, then search it. Refresh pulls the latest
from the sheet.

Stack: Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + TanStack Query +
Prisma + PostgreSQL (Neon).

## Running it

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:3000, open the sheet picker, and paste a link.

`DATABASE_URL` lives in `.env`. Reading a public sheet needs no Google
credentials at all.

**Sync all needs Inngest.** Locally, add `INNGEST_DEV=1` to `.env` and run the
Inngest Dev Server next to the app:

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

In production, install the Inngest integration on the Vercel project. It sets
`INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`.

| Command | What it does |
| --- | --- |
| `npm run db:migrate` | Applies the schema in development (`prisma migrate dev`). |
| `npm run db:deploy` | Applies pending migrations without prompting (`prisma migrate deploy`). Use this for production. |
| `npm run db:seed` | Seeds the 24 built-in columns and their header spellings. Safe to rerun: existing columns are never touched. |
| `npm run sheet:template` | Regenerates the template CSV after a column change. |
| `npm run sheet:check -- "sheet.csv"` | Dry-runs a local CSV, reports what would map, writes nothing. |
| `npm run sync:test -- "sheet.csv"` | Loads a local CSV through the real sync write path, for throughput checks. |
| `npm run tabs:backfill` | Lists the tabs every registered spreadsheet is missing, writes nothing. Add `-- --apply` to add them, the same as pasting each link again. |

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

### Adding a link pulls every tab

A pasted link brings in every tab of the spreadsheet, whichever tab was open
when the link was copied. Each tab becomes its own entry in the picker, named
`{Spreadsheet} - {Tab}`.

The CSV export only returns one tab, so the tab list comes from the
spreadsheet's public `htmlview` page (`listTabs` in
[src/lib/sheets.ts](src/lib/sheets.ts)). It is about 50KB with no cell data,
however big the sheet is. Then each new tab is pulled, three at a time:

- **Already added tabs are left alone.** Pasting the same link again, or
  running Sync all, picks up tabs added in Google since.
- **Tabs with no Kit No. column, or empty tabs, are skipped** (Summary, Pivot,
  lookup tabs). The toast names them.
- **A tab that fails for any other reason** (a timeout, say) is not kept, and
  the toast says to add the link again.

Google does not document `htmlview`. If its markup changes, no tabs are found
and adding falls back to the one tab in the pasted link, which is how adding
worked before. Refresh never touches `htmlview`. Sync all reads it only to look
for new tabs; if it cannot, it finds none and syncs the existing tabs from the
CSV export with their stored tab ids, so a change there cannot break syncing.

All of this runs inside the request (`maxDuration` 300 seconds). A spreadsheet
with several very large tabs could outgrow that, at which point adding moves to
Inngest like Sync all.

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

Two syncs of the same sheet never overlap. The transaction takes a Postgres
advisory lock on the sheet id first, so a second sync waits for the first to
commit instead of running alongside it. This holds across server instances,
which matters on Vercel: a Sync all step and a Refresh click can land on
different ones. Without it, two overlapping replaces both insert and the sheet
ends up with its rows twice. That was reproduced, a 50 row sheet came out with
100 rows, and the lock brings it back to 50.

Rows and the sheet's bookkeeping (row count, last synced time, name) commit in
the same transaction, so a sheet either updates completely or not at all.

### Sync all

One button beside the page title syncs every registered sheet in the background
on [Inngest](https://www.inngest.com), because 30 plus sheets back to back would
exceed a single Vercel function's time limit. Each sheet is its own Inngest
step, and so its own request with its own time budget.

- **New tabs first.** Each registered spreadsheet's tab list is read and any
  tab added in Google since is added, exactly as pasting the link again would,
  skipping tabs with no Kit No. column. Those tabs are pulled while being added,
  so they count as done and are not downloaded a second time.
- **Three sheets at a time.** Google export is the slow part and parallelises
  well.
- **One run at a time, for everyone.** State lives in a single `sync_state` row.
  Starting a run is one conditional `UPDATE`, so ten simultaneous clicks start
  exactly one run and the other nine are told a sync is already running.
- **Ten sheets per Inngest step.** Inngest bills every step, so batching keeps a
  run of 273 sheets to about 28 sync steps instead of 273. A sheet that fails
  for a transient reason is retried inside its batch, so the other nine are
  not synced twice.
- **Ten minute cooldown**, counted from when the last run ended, success or
  failure. Clicking inside it shows how long is left. It exists to keep
  Inngest usage inside the free tier; a single sheet's Refresh has none.
- **A failing sheet does not fail the run.** Sharing problems and missing
  columns are recorded straight away. Anything else is retried twice first. The
  run still ends as a success, with the failure count in the closing toast and a
  warning icon on the sheet in the picker.
- **Progress for every visitor.** The button polls every 2 seconds during a run
  and shows "Syncing 12 of 33". Other visitors pick up a new run within 15
  seconds.
- **No permanent lockout.** If the event never reaches Inngest the claim is
  released at once. If the run itself breaks, Inngest's failure handler ends it.
  A run still pending after 15 minutes is treated as dead.
- **Individual Refresh buttons keep working** during a Sync all. The per sheet
  lock makes that safe.
- **Tabs still being added are left out.** Only tabs that have synced at least
  once are picked up, so a run cannot mark a tab failed while adding is still
  deciding whether to keep it.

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

The importer reads the **24 built-in columns** below, plus any column added from the Columns drawer. Only **Kit No.** is required. Every other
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
`KIT_NO` all work. Which header fills which column is data, not code: see
[Columns and equivalent headers](#columns-and-equivalent-headers).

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

Exports whatever the current search, sheet selection and filters produce, not
just the visible page. The Export button asks for one of two formats:

- **Single file (.csv).** Every row in one sheet, with a Sheet column. Dates
  come out as `DD-MM-YYYY`.
- **Tab per sheet (.xlsx).** One workbook per Google spreadsheet, one tab per
  sheet, named after the Google tab (D2C, REPAIR). One spreadsheet downloads as
  its .xlsx, two or more as a .zip of them. Tabs with no rows after filtering
  are left out. Cells keep their types: text stays text, so leading zeros
  survive and nothing runs as a formula, and dates are real dates.

Both stream in batches of 2000 straight to the browser, so memory stays flat
and the download starts at once. Nothing is stored on the server. Writing
50k rows of workbook takes a couple of seconds, far inside the 300 second
limit, so neither needs a background job.

The spreadsheet title and tab name are split out of the sheet name,
`{Spreadsheet} - {Tab}`, by finding the prefix every tab of that spreadsheet
shares. Excel caps tab names at 31 characters and rejects `[]:*?/\`, so longer
names are cut and those characters replaced.

## Layout

| Path | What it does |
| --- | --- |
| [src/lib/columns.ts](src/lib/columns.ts) | The 24 built-in columns, their types and the searchable ones. No header spellings: those live in the database. |
| [src/lib/column-schema.ts](src/lib/column-schema.ts) | Loads the column list and header mapping, once per sync. |
| [src/lib/column-admin.ts](src/lib/column-admin.ts) | Adding and renaming columns, and adding, editing, moving and deleting headers. |
| [src/components/columns-drawer.tsx](src/components/columns-drawer.tsx) | The Columns drawer. |
| [src/lib/csv.ts](src/lib/csv.ts) | CSV parsing, header matching, date and mobile cleanup. |
| [src/lib/sheets.ts](src/lib/sheets.ts) | Google Sheets URL parsing, tab listing and CSV fetching. |
| [src/lib/sync.ts](src/lib/sync.ts) | The refresh: fetch, parse, replace, bookkeeping. |
| [src/lib/search.ts](src/lib/search.ts) | Shared search, sheet scoping, and the city, status and date filter clauses. |
| [src/lib/sync-all.ts](src/lib/sync-all.ts) | Sync all lock, cooldown and progress, on the single `sync_state` row. |
| [src/inngest/client.ts](src/inngest/client.ts) | Inngest client and event name. |
| [src/inngest/sync-all.ts](src/inngest/sync-all.ts) | The background job: one step per sheet, three at a time. |
| [src/lib/prisma.ts](src/lib/prisma.ts) | Prisma client. |
| [src/app/api/sheets/route.ts](src/app/api/sheets/route.ts) | List sheets, and add a link with every tab in it. |
| [src/app/api/sheets/[id]/route.ts](src/app/api/sheets/%5Bid%5D/route.ts) | Remove a sheet and its rows. |
| [src/app/api/sheets/[id]/sync/route.ts](src/app/api/sheets/%5Bid%5D/sync/route.ts) | The refresh button. |
| [src/app/api/rows/route.ts](src/app/api/rows/route.ts) | Search and pagination. |
| [src/app/api/filter-options/route.ts](src/app/api/filter-options/route.ts) | Cities and statuses in the selected sheets, case variants merged, for the filters. |
| [src/app/api/rows/export/route.ts](src/app/api/rows/export/route.ts) | Streaming CSV export. |
| [src/app/api/rows/export/xlsx/route.ts](src/app/api/rows/export/xlsx/route.ts) | Tab per sheet export, an .xlsx or a .zip of them, streamed. |
| [src/lib/export-xlsx.ts](src/lib/export-xlsx.ts) | Groups sheets into one workbook per spreadsheet, names tabs and files, writes rows. |
| [src/app/api/sync-all/route.ts](src/app/api/sync-all/route.ts) | Start a Sync all, or read its progress. |
| [src/app/api/inngest/route.ts](src/app/api/inngest/route.ts) | The endpoint Inngest calls to run each step. |
| [src/components/sync-all-button.tsx](src/components/sync-all-button.tsx) | The Sync all button, polling and toasts. |
| [src/components/sheet-manager.tsx](src/components/sheet-manager.tsx) | Sheet picker, add dialog, refresh and remove. |
| [src/components/value-filter.tsx](src/components/value-filter.tsx) | City and status filters, a searchable single pick. |
| [src/components/date-range-filter.tsx](src/components/date-range-filter.tsx) | Delivery and install date filters, shadcn's range date picker. |
| [src/components/export-dialog.tsx](src/components/export-dialog.tsx) | Export button and the CSV or tab per sheet choice. |
| [src/app/page.tsx](src/app/page.tsx) | The single page. |
| [prisma/schema.prisma](prisma/schema.prisma) | Database schema. |

## Look and feel

Fonts and colours come from helium-production. Inter for body text, Gatwick for
headings (woff2 files in [public/fonts/](public/fonts/)), on the Helium teal
`#3b787b`, deep green `#033129`, gold `#f5b841` and warm off white `#f5f5f0`.

Light only on purpose. There is no dark block in the CSS.

## Columns and equivalent headers

The **Columns** button beside Sync all opens a drawer with one card per
column. Opening a card lists its equivalent headers. From there, with no
deploy:

- **Add a column**: a name, a type (Text, Number or Date) and optional
  equivalent headers. Its values are stored in `rows.extra` (JSONB), shown in
  the table after the built-ins, exported, and searched through
  `rows.extra_search`.
- **Search** filters the cards by column name.
- **Add, edit or delete equivalent headers**: "Add equivalent" on the card,
  Edit and Delete on each header, each behind a confirm dialog. A header maps
  to one column only. Typing one that belongs elsewhere offers to move it.

Columns are never deleted, so nothing cascades into rows.

**When a change shows in the table.** A change only saves the mapping, in the
`columns` and `column_headers` tables. Stored rows are what each sheet held at
its last sync, and a header that mapped to nothing was never stored, so a
change appears once a sheet is next synced: press **Refresh** on it, or **Sync
all**. Every sync reads the current mapping, so nothing needs a deploy, and
nothing is re-synced automatically.

Each sync records the sheet's headers in `sheets.headers`, which the drawer
uses to say how many sheets a header is found in before you delete it.

| Change | Route |
| --- | --- |
| Add a column | `POST /api/columns` |
| Rename a column, or change an added column's type | `PATCH /api/columns/:id` |
| Add an equivalent header | `POST /api/columns/:id/headers` |
| Edit or move an equivalent header | `PATCH /api/headers/:id` |
| Delete an equivalent header | `DELETE /api/headers/:id` |

## Adding a built-in column

Only needed for a column that must be a typed field with its own filter. For
anything else, add it from the Columns drawer.

1. Add it to `BUILT_IN_COLUMNS` and `FieldKey` in `src/lib/columns.ts`.
2. Add the field to `model Row` in `prisma/schema.prisma`, and write a
   migration that also inserts its `columns` and `column_headers` rows.
3. Map it in `parseInstallationCsv` in `src/lib/csv.ts` and in `toRowCreate` in
   `src/lib/sync.ts`.
4. `npm run db:migrate`
5. Add it to `SEARCHABLE_FIELDS` if it should be searchable.
