# expense-tracker-backend

NestJS + TypeScript + PostgreSQL backend for a multi-user personal expense
management system.

## Application architecture

The backend is a single NestJS process with a layered HTTP pipeline. Requests
enter through Express, pass global middleware and validation, and are handled by
feature controllers that delegate to domain services. Prisma is the only
database access layer, and transactional email goes through a swappable
`EmailTransport` provider.

```mermaid
flowchart LR
  Client["Browser client<br/>Next.js frontend"] -->|"HTTPS<br/>credentials: include"| HTTP["Express HTTP adapter"]

  subgraph App["NestJS application (single process)"]
    HTTP --> Middleware["Global middleware<br/>Helmet · CORS · trust proxy<br/>/api prefix · URI v1"]
    Middleware --> Pipeline["Global request pipeline<br/>ValidationPipe · response envelope<br/>all-exceptions filter"]
    Pipeline --> Controllers["Controllers<br/>Auth · Users · Onboarding<br/>Categories · Transactions<br/>Dashboard · Reports"]
    Controllers --> Services["Domain services<br/>AuthService · feature services"]
    Services --> Prisma["PrismaService"]
    Services --> Email["EmailService"]
    Services --> Limiter["AuthRateLimiter<br/>in-memory sliding window"]
    Services --> Cleanup["AuthCleanupService<br/>startup + hourly cleanup"]
    Email --> Transport["EmailTransport"]
  end

  Prisma --> DB[("PostgreSQL")]
  Transport --> SMTP["SMTP / Nodemailer"]
  Transport --> Console["Console transport<br/>non-production only"]

  Services -.->|"background email retries"| Email
```

Key runtime characteristics:

- **Stateless auth, stateful refresh tokens.** Access tokens are signed JWTs
  stored in an HttpOnly cookie. Refresh tokens are random opaque values whose
  SHA-256 hashes live in PostgreSQL, grouped into rotation families.
- **Auth codes are hashed.** Login and password-reset codes are stored as
  HMAC-SHA256 hashes bound to the purpose and user ID; plaintext codes exist only
  in the outgoing email and in memory during the request.
- **In-process background work.** Welcome, password-reset and password-changed
  emails use bounded in-process retries. Auth cleanup runs at startup and hourly
  with an unref'd timer. Both are per instance; a multi-instance deployment
  needs a shared queue/scheduler if exactly-once execution matters.
- **Rate limiting is process-local.** `AuthRateLimiter` uses an in-memory
  sliding window, so limits apply per instance. Replace it with a shared store
  (for example Redis) before scaling horizontally.
- **Single source of errors and envelopes.** Successful responses are wrapped as
  `{ success, message, data }`; failures use
  `{ success: false, message, code?, errors?, data? }`.

## Database schema

PostgreSQL is managed with Prisma migrations in `prisma/migrations/`. All
primary keys are UUIDs. User-owned rows cascade when the user is deleted.

```mermaid
erDiagram
  users {
    uuid id PK
    varchar name
    varchar email UK
    varchar password
    varchar currency
    varchar countryCode
    enum dateFormat
    boolean onboardingCompleted
    timestamp emailVerifiedAt
    timestamp passwordChangedAt
    timestamp createdAt
    timestamp updatedAt
  }

  refresh_tokens {
    uuid id PK
    varchar tokenHash UK
    uuid familyId
    uuid userId FK
    timestamp expiresAt
    timestamp revokedAt
    timestamp createdAt
  }

  auth_codes {
    uuid id PK
    uuid userId FK
    enum purpose
    varchar codeHash
    varchar challengeHash UK
    timestamp expiresAt
    int attempts
    int maxAttempts
    int resendCount
    timestamp lastSentAt
    timestamp consumedAt
    timestamp createdAt
    varchar ipAddress
    varchar userAgent
  }

  trusted_devices {
    uuid id PK
    uuid userId FK
    varchar tokenHash UK
    varchar label
    timestamp createdAt
    timestamp lastUsedAt
    timestamp expiresAt
  }

  categories {
    uuid id PK
    varchar name
    text description
    enum type
    uuid userId FK
    timestamp createdAt
    timestamp updatedAt
  }

  transactions {
    uuid id PK
    varchar description
    decimal amount
    enum type
    date transactionDate
    uuid userId FK
    uuid categoryId FK
    timestamp createdAt
    timestamp updatedAt
  }

  users ||--o{ refresh_tokens : "owns"
  users ||--o{ auth_codes : "owns"
  users ||--o{ trusted_devices : "owns"
  users ||--o{ categories : "owns"
  users ||--o{ transactions : "owns"
  categories ||--o{ transactions : "categorizes (id, userId, type)"
```

Relationship and constraint notes:

| Relationship | Rule |
| --- | --- |
| `users` -> `refresh_tokens`, `auth_codes`, `trusted_devices`, `categories`, `transactions` | `ON DELETE CASCADE`; deleting a user removes all owned rows. |
| `categories` unique keys | `(userId, name, type)` prevents duplicate category names per user/type; `(id, userId, type)` supports the composite transaction FK. |
| `transactions` -> `categories` | Composite FK on `(categoryId, userId, type)` guarantees a transaction can only use a category owned by the same user with the same type. Deleting the category sets only `categoryId` to `NULL`; `userId` and `type` remain. |
| `refresh_tokens` indexes | Indexed by `userId` and `familyId`; `tokenHash` is unique and stores only a SHA-256 hash. |
| `auth_codes` indexes | Indexed by `(userId, purpose)` and `expiresAt`; `challengeHash` is unique for login challenges. |
| `trusted_devices` indexes | Indexed by `userId` and `expiresAt`; `tokenHash` is unique and stores only a SHA-256 hash. |

`TransactionType` is `INCOME | EXPENSE`, `DateFormat` is
`DD_MM_YYYY | MM_DD_YYYY | YYYY_MM_DD`, and `AuthCodePurpose` is
`LOGIN_OTP | PASSWORD_RESET`. Expired and consumed auth codes plus expired
trusted devices are removed by `AuthCleanupService`.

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
| `pnpm email:preview` | Render all email templates to `.email-preview/` (no network) |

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

## Email service

`EmailService` (`src/email/email.service.ts`) sends transactional email through
a small `EmailTransport` provider boundary. Two transports are included:

- **`smtp`** — backed by `nodemailer` (the only email dependency). The provider
  can be swapped by implementing `EmailTransport` and adding a factory branch.
- **`console`** — development/test transport that prints the complete message,
  including verification codes, to the application log. It **refuses to run when
  `NODE_ENV=production`**.

Every message is multipart/alternative (HTML + plain text), sets
`Auto-Submitted: auto-generated`, and adds no tracking pixels or link tracking.
The shared 600px table layout uses inline CSS, explicit light color values and
`bgcolor` attributes, has no images, and HTML-escapes every dynamic value.
Recipients, subjects and custom headers are validated; CR/LF or NUL injection is
rejected with a typed `EmailSendError` (`retryable` distinguishes permanent
failures such as invalid recipients/authentication from transient network,
timeout and SMTP failures). Each send is bounded by `EMAIL_SEND_TIMEOUT_MS`.

Four templates live in `src/email/templates/`, each exposing
`render(params) -> { subject, html, text }`:

| Template | Params | Used by |
| --- | --- | --- |
| `welcome` | `name`, `loginUrl` | Sent once after a committed registration |
| `loginCode` | `name`, `code`, `expiresInMinutes` | Available for a later sign-in-code task |
| `passwordResetCode` | `name`, `code`, `expiresInMinutes` | Available for a later password-reset task |
| `passwordChanged` | `name`, `changedAt`, `resetUrl` | Available for a later password-change task |

`POST /auth/register` sends the `welcome` email with `sendEmailInBackground`
after the account transaction commits. Its response and status are unchanged
whether email works, fails or is slow, and no email is attempted for a failed
registration. Background delivery retries retryable failures up to three times
with backoff (1s, 4s, 15s). It is **in-process only** (no queue infrastructure):
pending background emails are lost if the process restarts. `sendEmail(...)` is
the awaited variant for interactive messages such as codes.

Logs contain only the masked recipient (for example `j***@gmail.com`), template
name, outcome, provider message id and duration — never bodies, codes or error
messages. In production, SMTP connectivity is verified at startup; a failed
verification logs a warning but does not stop the server from starting.

### Email environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `EMAIL_TRANSPORT` | `console` outside production; required in production | `smtp` or `console`. Production refuses `console`. |
| `SMTP_HOST` | required when `EMAIL_TRANSPORT=smtp` | SMTP server hostname |
| `SMTP_PORT` | required when `EMAIL_TRANSPORT=smtp` | SMTP port (1–65535) |
| `SMTP_USER` | required when `EMAIL_TRANSPORT=smtp` | SMTP username |
| `SMTP_PASS` | required when `EMAIL_TRANSPORT=smtp` | SMTP password / app password |
| `SMTP_PASSWORD` | — | Alias for `SMTP_PASS` (supported for Google app-password setups) |
| `SMTP_SECURE` | `false` | `true` for implicit TLS (for example port 465) |
| `EMAIL_FROM` | required when `EMAIL_TRANSPORT=smtp` | Sender, for example `My Finance <no-reply@example.com>` |
| `EMAIL_REPLY_TO` | none | Optional reply-to address |
| `APP_URL` | first `FRONTEND_URL` origin, then `http://localhost:3001`; required in production | Frontend base URL for email links (no trailing slash) |
| `APP_NAME` | `My Finance` | Display name in emails |
| `EMAIL_SEND_TIMEOUT_MS` | `10000` | Per-send timeout in milliseconds |

Startup validation fails with a clear message naming the offending variables
(never their values) when production email configuration is missing or invalid.
In development, omitting the email variables falls back to the console
transport.

#### Local development (console transport)

With no `EMAIL_TRANSPORT` set outside production, registering an account prints
the rendered welcome email to the backend log so you can read it without any
network access. `pnpm email:preview` renders all four templates with sample data
to the gitignored `.email-preview/` folder (`*.html` and `*.txt` plus an
`index.html`); it installs no dependencies, uses no network and sends nothing.

#### Testing with a real SMTP account

For Google Workspace/Gmail, enable 2-step verification, create an app password
and configure:

```env
EMAIL_TRANSPORT=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=you@gmail.com
SMTP_PASSWORD="your-16-character-app-password" # or SMTP_PASS
EMAIL_FROM="My Finance <you@gmail.com>"
EMAIL_REPLY_TO=you@gmail.com
APP_URL=http://localhost:3001
```

For realistic testing without a real inbox, run a local SMTP catcher such as
Mailpit and point the backend at it:

```env
EMAIL_TRANSPORT=smtp
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_USER=mailpit
SMTP_PASSWORD=mailpit
EMAIL_FROM="My Finance <no-reply@example.com>"
```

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
