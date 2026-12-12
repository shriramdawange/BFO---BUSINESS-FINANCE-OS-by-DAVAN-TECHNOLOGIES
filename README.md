# BFO---BUSINESS-FINANCE-OS-by-DAVAN-TECHNOLOGIES

---

## 🤖 AI via OpenRouter

BFO ships three AI features, all server-side through [OpenRouter](https://openrouter.ai) (one key → many models):

| Feature | Where | What it does |
|---|---|---|
| **AI Assistant** | Sidebar → AI Assistant | Ask your books anything ("How much is overdue?"). Answers grounded in a live digest of invoices, receivables, GST and stock. |
| **AI Insights** | AI Insights → *Generate with AI* | LLM writes 4–6 fresh, actionable insights from the same digest (on top of the always-on rule engine). |
| **AI Vision OCR** | Purchases → OCR → upload an image | Supplier invoice photos are read by a vision model and pre-filled for review. |

### Setup

```bash
cp .env.local.example .env.local
# put your key in .env.local:
#   OPENROUTER_API_KEY=sk-or-…
#   OPENROUTER_MODEL=openai/gpt-4o-mini   # optional, this is the default
npm run dev   # or restart the server
```

- No key? Everything still works — rule-based insights, rules-engine text OCR and demo-mode extraction stay available, and the UI shows a setup hint.
- The API key never reaches the browser; all calls go through Next.js route handlers.
- AI usage (`ai.assistant.ask`, `ai.insights.generate`) is written to the audit trail.

---

## 🧭 Module map (spec coverage)

| Spec module | Where |
|---|---|
| POS & fast sales billing (barcode, gallery, tenders, hold, receipt, Z-report) | **`/pos`** |
| Product catalogue + barcode field | Products (form has Barcode/EAN) |
| Purchases + supplier invoices + duplicate detection | Purchases (409 on dup, `force` to override) |
| OCR purchase-bill capture (rules engine + AI vision) | Purchases → OCR |
| Inventory & stock (warehouses, adjustments, movements, low-stock alerts) | Inventory |
| Customers / suppliers | Parties |
| Payments & **expenses** (double-entry, reverse-with-history) | **`/expenses`** |
| GST records (GSTR-1, GSTR-3B, ITC recon, filings) | GST & Compliance |
| Reports (P&L, trial balance, balance sheet, ledger, day Z-report) | Accounting + `/api/reports/zreport` |
| AI insights / assistant / vision OCR (OpenRouter) | Insights, Assistant, OCR |
| Plans Go/Plus/Pro with **backend** entitlements (OCR quota, staff seats, warehouses) | Settings → Subscription |
| In-app notifications (payments, low stock, overdue, GST due) | 🔔 header bell |
| Onboarding checklist | Dashboard top |
| RBAC + audit trail | Team & Audit |

### Testing

```bash
npm run build && npm start &
npx tsx scripts/seed.ts --force   # clean demo data
npm run smoke                     # 65 end-to-end checks
```
