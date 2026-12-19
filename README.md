# expense-tracker-backend

NestJS + TypeScript + PostgreSQL backend for a multi-user personal expense
management system.

## Setup

```bash
pnpm install
cp .env.example .env # then fill in DATABASE_URL and JWT_SECRET
pnpm prisma migrate deploy
pnpm build
pnpm start:prod
```

## Scripts

| Command           | Description                                              |
| ----------------- | -------------------------------------------------------- |
| `pnpm build`      | Compile the application to `dist/`                       |
| `pnpm start:dev`  | Start in watch mode                                      |
| `pnpm start:prod` | Run the compiled build                                   |
| `pnpm lint`       | Lint `src/` and `test/`                                  |
| `pnpm test`       | Run unit tests                                           |
| `pnpm test:e2e`   | Run end-to-end tests against PostgreSQL                  |
| `pnpm db:seed`    | Build and backfill default categories for existing users |

## Default categories

Newly registered users receive their own copy of the predefined categories
inside the registration transaction (if creating the defaults fails, the account
is not created):

- **INCOME**: Salary, Freelancing, Business, Investments, Other Income
- **EXPENSE**: Food, Transport, Housing, Healthcare, Education, Shopping,
  Entertainment, Utilities, Other Expenses

Default categories are owned per user (never shared). Optionally, the same
reusable service can backfill existing accounts:

```bash
pnpm db:seed                          # all existing users
pnpm db:seed -- --user=<user-id>      # a single user
# or: pnpm prisma db seed [-- --user=<user-id>]
```

Seeding is idempotent: it only inserts missing `(userId, name, type)` rows,
never overwrites or deletes user-created categories, and never modifies users
or transactions. Re-running it adds zero duplicates.

## Authentication, preferences and onboarding

All endpoints are under `/api/v1` and use the `{ success, message, data }`
response envelope. The access token is stored in an HttpOnly `access_token`
cookie, so browser clients must send requests with credentials enabled and
their origin must be listed in `FRONTEND_URL`.

| Method & path                   | Auth | Purpose                                                        |
| ------------------------------- | ---- | -------------------------------------------------------------- |
| `POST /auth/register`           | –    | Create an account and seed default categories (no session)     |
| `POST /auth/login`              | –    | Set the `access_token` cookie and return the user              |
| `POST /auth/logout`             | –    | Clear the cookie (origin-checked)                              |
| `GET /auth/me`                  | Yes  | Current user incl. `currency`, `countryCode`, `dateFormat`, `onboardingCompleted` |
| `PATCH /users/me/preferences`   | Yes  | Partially update `currency` (ISO 4217), `countryCode` (ISO 3166-1 alpha-2 or `null`), `dateFormat` |
| `POST /onboarding/complete`     | Yes  | Atomically save preferences, delete `removeCategoryIds` owned by the user, and set `onboardingCompleted = true` |

Date format values are `DD_MM_YYYY`, `MM_DD_YYYY` and `YYYY_MM_DD`. Onboarding
completion only removes categories the user explicitly deselects; it never
creates or duplicates categories. Apply the migration with
`pnpm prisma migrate deploy` (development: `pnpm prisma migrate dev`).

### Environment

`FRONTEND_URL` is the comma-separated allow-list of frontend origins used for
CORS and the Origin/Referer check on unsafe cookie-authenticated requests.
When the Next.js frontend runs on port 3001 (the backend's default is 3000),
include `http://localhost:3001`, for example
`FRONTEND_URL=http://localhost:5173,http://localhost:3001`.

Additional optional report settings:

| Variable | Default | Purpose |
| --- | --- | --- |
| `BULK_TRANSACTIONS_MAX` | `50` | Maximum rows accepted by `POST /api/v1/transactions/bulk` |
| `REPORT_DEFAULT_CURRENCY` | `USD` | ISO 4217 currency used when `currency` is omitted |
| `REPORT_PDF_MAX_TRANSACTIONS` | `5000` | Maximum transactions in a PDF that includes transactions |
| `REPORT_CSV_MAX_TRANSACTIONS` | `100000` | Maximum transactions in a CSV transactions export |

## Transactions

`POST /api/v1/transactions` creates one transaction and is unchanged.
`POST /api/v1/transactions/bulk` adds **bulk create transactions (up to 50 per
request, atomic)**: it creates 1 to `BULK_TRANSACTIONS_MAX` (default `50`)
transactions for the authenticated user in a single database transaction. Every
row uses the same field names, formats and validation rules as single create
(`description`, `amount`, `type`, `transactionDate`, optional `categoryId`), and
an invalid row prevents any row from being saved.

Request (top-level unknown properties are rejected):

```json
{
  "transactions": [
    {
      "type": "EXPENSE",
      "amount": 12.5,
      "description": "Lunch",
      "categoryId": "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f",
      "transactionDate": "2026-12-18"
    },
    {
      "type": "INCOME",
      "amount": 2500,
      "description": "Salary",
      "categoryId": null,
      "transactionDate": "2026-12-01"
    }
  ]
}
```

Response (`201 Created`; the `transactions` array preserves submitted order and
each item has the same shape as single create):

```json
{
  "success": true,
  "message": "2 transactions created",
  "data": {
    "count": 2,
    "transactions": [
      {
        "id": "8b2d4c6e-1f3a-4b5c-9d7e-2a4c6e8f0b1d",
        "description": "Lunch",
        "amount": "12.50",
        "type": "EXPENSE",
        "transactionDate": "2026-12-18",
        "categoryId": "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f",
        "category": {
          "id": "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f",
          "name": "Food",
          "type": "EXPENSE"
        },
        "createdAt": "2026-12-18T12:00:00.000Z",
        "updatedAt": "2026-12-18T12:00:00.000Z"
      }
    ]
  }
}
```

Errors use the standard failure envelope `{ success: false, message, ... }`
with `400` for request validation:

- `400 BULK_VALIDATION_FAILED` — `Some transactions are invalid`. All row errors
  are collected in `errors` (up to 100 items) as
  `{ "index": <zero-based row>, "field": "...", "message": "..." }`, using the
  same messages as single create. Rows are validated before anything is
  written; category errors are reported per row and missing, another user's, and
  mismatched categories never leak whether a foreign category exists.
- `400 BULK_EMPTY` — `Add at least one transaction.` when `transactions` is `[]`.
- `400 BULK_LIMIT_EXCEEDED` — `You can add up to <max> transactions at a time.`
  when the array exceeds `BULK_TRANSACTIONS_MAX`.
- A non-array `transactions` value or an unknown top-level property returns the
  standard `400 Validation failed` error shape.
- `401` when unauthenticated; unexpected failures return `500 Internal server
  error` without internal details.

The JSON request body limit stays at the framework default of `100 KB`, which is
sufficient for the maximum number of rows. Bulk creation logs only the
authenticated user ID, row count, outcome and duration; descriptions and amounts
are never logged.

## Report exports

`GET /api/v1/reports/export` streams a monthly or yearly report for the
authenticated user as a file attachment. The response is binary
(`application/pdf` or `text/csv; charset=utf-8`) rather than the JSON envelope.
Successful responses include `Content-Disposition: attachment; filename="..."`,
`Cache-Control: no-store` and `X-Content-Type-Options: nosniff`; CORS exposes
`Content-Disposition` so browser clients can read the filename.

### Query parameters

| Parameter | Required | Values | Notes |
| --- | --- | --- | --- |
| `type` | Yes | `monthly`, `yearly` | Report period type |
| `year` | Yes | `1970`–`2100` | Calendar year |
| `month` | Monthly only | `1`–`12` | Required for `monthly`; rejected for `yearly` |
| `format` | Yes | `pdf`, `csv` | Output format |
| `kind` | CSV only | `transactions` (default), `summary`, `categories` | `summary` only for yearly reports; rejected for PDF |
| `includeTransactions` | PDF only | `true`, `false` | Defaults to `true` for monthly and `false` for yearly |
| `currency` | No | ISO 4217 code | Defaults to `REPORT_DEFAULT_CURRENCY` (`USD`) |
| `tz` | No | IANA time zone | Defaults to `UTC`; used to determine today and format `generatedAt` |

Unknown or invalid parameters and future periods return `400` with the standard
`{ success: false, message, errors }` validation shape listing the field.

### Period rules

- Monthly reports cover the first through last day of the month (leap years
  included). Yearly reports cover January 1 through December 31.
- A period containing today in `tz` ends at today and is marked partial
  (`Month to date` or `Year to date`); a partial year includes only started
  months.
- Totals use the same exact decimal aggregation as `/dashboard/monthly` and
  `/dashboard/categories`. Transaction dates are date-only values and are not
  shifted by `tz`.

### Filenames

| Export | Filename |
| --- | --- |
| PDF monthly / yearly | `my-finance-report-YYYY-MM.pdf` / `my-finance-report-YYYY.pdf` |
| CSV transactions monthly / yearly | `my-finance-transactions-YYYY-MM.csv` / `my-finance-transactions-YYYY.csv` |
| CSV summary yearly | `my-finance-summary-YYYY.csv` |
| CSV categories monthly / yearly | `my-finance-categories-YYYY-MM.csv` / `my-finance-categories-YYYY.csv` |

### Output formats

- **CSV**: UTF-8 with BOM, CRLF line endings, comma separators and RFC 4180
  quoting. User text fields are protected against spreadsheet formula injection
  by prefixing a single quote when a value starts with `=`, `+`, `-`, `@`, tab or
  carriage return; numeric and date fields are never altered. Transaction
  amounts are signed (`Income` positive, `Expense` negative) and the transaction
  CSV is streamed using keyset pagination. Headers:
  - Transactions: `Date,Description,Type,Category,Amount,Currency`
  - Yearly summary: `Month,Income,Expenses,Net` with `YYYY-MM` rows and a final `Total`
  - Categories: `Category,Amount,Share` with a final `Total` row and empty share; share is a percentage to one decimal, or `<0.1%` for tiny positive shares
- **PDF**: A4 portrait, 16 mm margins, dark slate text with green `#16A34A` and
  red `#DC2626` accents and signed values using the real minus (`−`) and `+`.
  Contains a branded header, summary cards, yearly monthly table, category table
  with bars and optional transaction table. Headers repeat across pages and rows
  never split. The embedded Unicode font is DejaVu Sans (see
  `assets/fonts/dejavu-sans/LICENSE`). PDF metadata sets the title to the period
  label and the author to `My Finance`.

### Limits and errors

- `422 NO_DATA` — `No transactions in this period.`
- `422 TOO_MANY_TRANSACTIONS` — applies when a PDF includes transactions or a
  CSV transactions export exceeds its configured row cap. The message includes
  the limit and a suggestion (narrow the period, disable transactions or use CSV).
  PDFs without transactions, yearly summary CSV and categories CSV are not capped.
- `429 TOO_MANY_CONCURRENT_EXPORTS` — at most 2 exports may run concurrently per
  user (in-memory, process-local).
- `401` when unauthenticated; `500` returns a generic message without internals.
- Validation, counting and cap checks happen before the first byte is written.
  Exports stream with a 120-second timeout and abort when the client disconnects.
- Export logs contain only the user ID, query parameters, row counts, duration
  and outcome, never transaction descriptions or amounts.
