# DAVAN Technologies — Business Finance OS (BFO)

BFO is a business-finance application for small businesses and their accountants. It brings billing, purchases, inventory, payments, double-entry bookkeeping, GST workpapers and professional collaboration into one workspace.

> **Development status:** active engineering work. This repository is not yet certified for production accounting or statutory GST filing. Review the limitations below before using it with live business records.

## Technology

- Next.js 15, React 19 and TypeScript
- Tailwind CSS and Lucide icons
- Node.js built-in `node:sqlite` database driver
- SQLite database (default: `data/bfo.sqlite`)
- Custom session authentication, organisation memberships and role-based access control
- Double-entry journal and financial reporting modules
- Local heuristic parser for text invoices
- Configurable external OCR adapter for PDF/image documents

Use Node.js **22.13.0 or later in the 22.x line** for the current built-in SQLite implementation.

## Local setup

```bash
npm ci
```

Copy `.env.example` to `.env.local`, then run:

```bash
npm run dev
```

Open `http://localhost:3000`.

In development, an empty database is automatically seeded with demo workspaces. Demo users (all use password `demo123`):

| Role | Email |
|---|---|
| Business owner | `owner@demo.com` |
| Manager | `manager@demo.com` |
| Staff | `staff@demo.com` |
| Professional accountant | `ca@demo.com` |

These are development-only credentials. Do not expose demo accounts or demo data to customers.

## Commands

```bash
npm run dev          # local development server
npm run typecheck    # TypeScript check
npm test             # core unit tests
npm run build        # production build
npm run db:seed      # seed an empty local database
npm run db:reset     # destructive local demo reset
```

GitHub Actions runs dependency installation, TypeScript checking, core tests and a production build on pushes and pull requests.

## Accounting behaviour and remaining limitations

The journal engine now validates that every posting:
- Has at least two lines.
- Uses finite, non-negative amounts with one debit or credit per line.
- Uses an active account belonging to the same organisation.
- Balances debits and credits.
- Reuses the existing journal entry when the same source event is retried.

Product-linked sales post COGS and reduce inventory using the product's current moving weighted-average purchase cost. Product-linked purchase lines are debited to inventory; unlinked purchase lines currently post to the miscellaneous expense account until a more explicit classification is available. Purchases update the weighted-average cost for linked products.

This is an improved initial accounting model, not a complete inventory sub-ledger. Before relying on it for live financial statements, the product still needs:
- Correct cost revaluation/reversal for purchase cancellations, returns, credit notes and historical edits.
- Explicit purchase line classification (inventory, expense, fixed asset, services and tax handling).
- A formally specified stock valuation method, negative-stock policy, landed-cost support and stock adjustment accounting.
- Period close/lock dates, robust immutable correction workflows and accountant-reviewed test cases.
- Reconciliation tests on realistic datasets, opening balances and migrated customer data.

A balanced journal proves arithmetic balance, not that the account mapping or tax treatment is appropriate.

## OCR and document extraction

Pasted text and supported text files (`.txt`, `.csv`, `.md`, `.json`) use the local regex/heuristic parser.

PDF and image uploads are sent to a separately operated OCR service. Configure:

```dotenv
BFO_OCR_ENDPOINT=https://your-approved-ocr-service.example/extract
BFO_OCR_API_KEY=replace-with-a-secret
```

The application sends a `multipart/form-data` POST with the document in a `file` field. If configured, the API key is sent as a Bearer token. The endpoint must use HTTPS in production. The service should return JSON with:
- `confidence`
- `fields`: supplier name/GSTIN, invoice number/date, subtotal, tax total and total (each value may include a confidence)
- `items`: description, HSN, quantity, unit, unit price, GST rate and confidence
- `raw_text` and optional `warnings`

The adapter validates the response shape and basic line-item values and adds reconciliation warnings. The OCR engine/provider is **not included in this repository**; it must be deployed, secured and configured separately. If it is not configured, PDF/image extraction returns a clear configuration error; it does not return a fabricated sample extraction. Users must review extracted fields and line items before posting.

Keep document-provider credentials in the deployment secret store, not source control. Use only a provider approved for the organisation's document privacy, retention and processing requirements.

## GST and ITC limitations

The GSTR-1/GSTR-3B screens are currently workpaper estimates, not validated statutory returns.

The application records purchase tax from books; that amount is not automatically eligible input tax credit. Blocked credits, reversals, supplier-compliance conditions, amendments and statutory set-off/utilisation rules are not fully modelled. Books-to-GSTR-2B reconciliation checks invoice identity, taxable value and tax value, but a match does not establish legal ITC eligibility.

The filing action records a **manual filing confirmation only** after the user confirms that they already submitted via the GST portal or an authorised GSP. BFO does not currently submit a return to the GST portal/GSP. Do not rely on the indicative net amount as a challan instruction without qualified GST review.

## Production deployment constraints

The current database adapter is SQLite and is intended for local development or an explicitly approved **single application instance** with persistent mounted storage. It is not a multi-replica or serverless database architecture.

For a single-instance production deployment, configure:

```dotenv
DATABASE_PATH=/var/lib/bfo/bfo.sqlite
BFO_ALLOW_SQLITE_PRODUCTION=true
BFO_ENABLE_DEMO_SEED=false
BFO_ALLOW_DESTRUCTIVE_SEED=false
```

Production startup requires an explicit persistent `DATABASE_PATH` and opt-in to SQLite. Use a compatible persistent local volume for the database and WAL files, and establish tested backups and recovery. Do not run multiple instances with separate local SQLite files and assume they share one ledger. Before horizontal scaling, serverless deployment or a multi-worker rollout, migrate to a production database such as PostgreSQL and implement managed migrations, backup/restore drills, monitoring and concurrency tests.

Other production requirements include a real OCR provider, an authorised GST/GSP integration if electronic filing is required, payment/bank integrations with reconciliation and webhook verification, independent security review, login rate limiting, session revocation, and accountant-reviewed tax/accounting fixtures.

Demo seeding is disabled by default in production. The demo reset API is disabled in production. Destructive seed/reseed on a non-empty production database is blocked unless `BFO_ALLOW_DESTRUCTIVE_SEED=true` is explicitly set; do not set this flag on a live business database.

## Security notes

- Session cookies are HTTP-only, SameSite=Lax and Secure in production.
- Browser write requests are checked against request origin / Fetch Metadata.
- Protected APIs resolve organisation membership and verify action permissions.
- External accountants no longer inherit owner-level team/settings management permissions.
- Never commit `.env.local`, database files, OCR keys or deployment secrets.

Report security issues privately to the repository maintainer.
