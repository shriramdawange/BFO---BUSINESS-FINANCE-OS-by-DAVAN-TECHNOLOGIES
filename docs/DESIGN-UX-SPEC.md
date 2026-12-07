# DAVAN Business Finance OS — UI/UX Design System & Screen Specs

> Figma source of truth: `DAVAN Technologies — Business Finance OS` (file key `YwbT1arXh9zZDNU8H2Oq5Z`)
> Status: foundations + component library started; all 16 screen frames are empty shells — this document specifies exactly what goes in them.

---

## 1. Competitive research & what we take from each

| Competitor | What we take | Where it lands |
|---|---|---|
| **Xero** (clean UX winner) | Dashboard that answers 4 questions at a glance: *How much cash? Who owes me? What do I owe? What needs attention?* | Business Dashboard zones A–D |
| **QuickBooks** (depth) | Progressive disclosure — dense tables + `⋯` row menus + tabs instead of deep menus; 44px rows with tabular numerals | All register screens |
| **Zoho Books** (best GST/AI depth) | GST-first IA: CGST/SGST/IGST auto-split shown inline; explainable AI insight cards (Zia-style "why"); signposted sidebar with section labels | Invoice form, Insights, sidebar |
| **Vyapar** (mobile GST billing) | **GST-validity badge** (green ✓ / red ✗) the moment a customer is picked; share-via-WhatsApp action; <60s create-invoice flow; familiar mobile patterns | Invoice form, mobile screens |
| **ClearTax / Clear** (compliance) | **Traffic-light system** (green filed · amber pending · red mismatch) + ITC match score meter | GST/ITC screen, Console health |
| **FreshBooks** (friendly) | Plain language, illustrated empty states, one obvious CTA per screen | Empty states everywhere |

**Our edge vs all of them:** one platform for *both* the SME and the accountant (two connected workspaces), warm distinctive brand instead of fintech-blue/green.

## 2. Brand direction (canonical — resolves Figma ⇄ code conflict)

The Figma file already commits to a stronger direction than the code's default indigo. **Figma wins; code re-skins to match.**

| Token | Value | Notes |
|---|---|---|
| Primary / brand | `#F36F21` (orange) | Distinctive vs Xero-blue / QB-green / Vyapar-green |
| Primary hover | `#D95F16` | |
| **Primary button text** | **`#111827` (ink)** | ⚠ White on `#F36F21` is only ~3.0:1 — fails WCAG AA at 14px. Dark ink on orange = 5.5:1 ✓ and matches modern brand style (Figma, Gumroad) |
| Ink (text/sidebar) | `#111827` | Dark sidebar = modern pro-tool (Linear/Vercel pattern) |
| Surface / page bg | `#F5F6F8` | |
| Card | `#FFFFFF` | |
| Border | `#E6E9EF` | |
| Text secondary | `#667085` | |
| On-dark text | `#D2D7E0`, muted `#98A2B3` | |
| Nav active tint | `#FFF1E8` + orange label + 7px orange dot | |
| Success | `#16835D` / bg `#E9F6F0` | |
| Warning/amber | `#F5A524` / bg `#FFF6E5` | |
| Danger/red | `#E5484D` / bg `#FEECEC` | |
| Info/blue | `#3E7BFA` / bg `#EAF2FF` | |
| Radius | 8 (controls) · 12 (rows/inputs) · 16 (cards) · 999 (pills) | already variables `4:20`, `4:22` |
| Elevation | card: `0 1px 3px rgba(15,23,42,.06)` · pop: `0 10px 38px -10px rgba(15,23,42,.25)` | |
| Font | **Manrope** (400/500/600/700/800) — self-host via `@fontsource`, no CDN | already text styles `DAVAN / Display … Label` |
| Type scale | Display 32/40 · H1 24/32 · H2 18/26 · Body 14/20 · Small 12/18 · Label 11 uppercase · KPI value 26/34 Bold, tabular-nums | |
| Spacing | 4-pt grid: 4 · 8 · 12 · 16 · 20 · 24 · 30 (page pad) · 40 | sidebar 252, topbar 68, content max 1188 |
| Data-viz palette | `#F36F21` primary · `#7C5CFC` secondary · `#16835D` · `#E5484D` · `#F5A524` · `#3E7BFA` · grid `#E6E9EF` | |

**Code mapping (tailwind.config.ts):** `brand-500..700 → #F36F21/#D95F16/#C2410C`, `ink → #111827 scale`, `font-sans → Manrope`.

## 3. Global UX rules

1. **Traffic-light status everywhere** (ClearTax): green = done/matched · amber = pending/needs review · red = mismatch/overdue. Never color-only — always pair with a text pill.
2. **GST-validity badge** (Vyapar): the instant a customer/supplier is selected show `✓ GSTIN valid` (green) or `✗ …` (red) with state code + place-of-supply hint (Intra-state CGST+SGST vs Inter-state IGST).
3. **One primary CTA per screen**, top-right; secondary actions ghost/outline.
4. **Numbers**: right-aligned, `tabular-nums`, ₹ Indian grouping (`₹8,42,500`), negative in red parentheses.
5. **Tables**: 44px rows, sticky header, uppercase 11px column labels, hover `#F8FAFC`, `⋯` overflow menu, empty state = illustration + CTA.
6. **AI/OCR confidence**: pill `98.6%` — green ≥90 · amber 70–89 · red <70; low-confidence extracted fields get amber outline + "check this" hint.
7. **Destructive actions**: confirm modal, danger button, consequence spelled out ("reverses the journal entry and returns stock").
8. **Toasts**: bottom-right, success/error, auto-dismiss 4s.
9. **Accessibility**: ≥44×44 targets, focus ring `2px #F36F21` offset 2, contrast ≥4.5:1 (see §2 button note), labels always visible (no placeholder-only).
10. **Empty states**: one friendly line + primary CTA + secondary doc link.

## 4. Component inventory (build in `00 — Foundations`)

- **Buttons** — Primary (orange + ink label) / Secondary (white + border) / Ghost / Danger × states: default, hover, pressed, disabled, loading. Heights 44 (default) / 32 (sm). Icon+label gap 8.
- **Inputs** — text, select (chevron), search (leading icon), textarea; states default/focus/error/disabled; helper or error text below (12px); label above (11px uppercase).
- **Status pills** — Paid ✓ green · Sent blue · Draft gray · Partial amber · Overdue red · Cancelled gray; GST valid/invalid; filing FILED green / PENDING amber / MISMATCH red.
- **Tabs** — underline style, active = orange underline + ink label; filter chips (pill, active = `#FFF1E8` + orange text).
- **KPI card** — label 12 secondary · value 26 bold · delta 12 with ▲/▼ (green/red).
- **Table shell**, **Card** (r16), **Modal** (r16, pop shadow, header/body/footer), **Toast**, **Empty state**, **Traffic-light dot** (8px + label), **Score meter** (donut 75% style), **Confidence tag**, **Drawer** (right slide-over 420px for contact preview).
- **Charts** — bar (grouped revenue/expense), donut (mix), line/area (momentum), horizontal bar (aging). Max 6 series, direct labels over legends where possible.

## 5. Screen specs (fill the empty frames)

### 01 · Business Dashboard — `6:15` (1440×1000)
Shell: sidebar 252 (dark, existing) + topbar 68 (workspace switcher left, search + bell + avatar right) + content pad 30.
- **Header**: "Overview" H1 + date-range chip (This month ▾) · right: `+ New invoice` primary.
- **Zone A — 4 KPI cards** (252w × 124): Revenue (30d) ▲12.8% · Receivables · Payables · Overdue (red delta + count).
- **Zone B** (2/3 + 1/3): grouped bar *Revenue vs Expense — last 6 months* | donut *Revenue mix*.
- **Zone C** (1/2 + 1/2): *Top outstanding* table (Transaction Row ×5, "View all →") | **Attention list**: overdue invoice, low stock, GST filing due, ITC mismatch — each a row with traffic-light dot + one-tap action.
- **Zone D**: AI insight cards strip (2 cards): icon + headline + one-sentence *why* + `Act` ghost button.

### 02 · Sales & Invoices
- **Register `9:73`**: header + `+ New invoice`; filter chips All/Draft/Sent/Partial/Paid/Overdue (counts) + search; summary strip (Sales MTD · Outstanding · Overdue); table = Invoice Register Row ×8 (Invoice, Customer, Date, Due, Amount, Status, ⋯); footer pagination.
- **Create `9:210`** (8/4 split): left card — customer picker (on select show GST badge + state-code hint), line-items table (Line Item component, add-row ghost), notes; right **sticky summary card** — subtotal, CGST+SGST *or* IGST rows (auto by supply type), round-off, **Total 26 bold**; actions `Save draft` (secondary) + `Send invoice` (primary). Above form: invoice number preview + date/due fields. Zoho-style inline tax breakdown, Vyapar-style validity badge.

### 03 · Purchases & OCR — `10:63`
Split 5/7: **left** = dropzone (drag-drop image/PDF, "or use sample bill", progress states Uploading → Reading → Done) + source history list; **right** = review panel — extracted fields grid (supplier, GSTIN, bill no, date, totals) each with confidence tag, low-confidence amber outline; editable line items; `Create purchase` primary + `Discard` ghost. Footer note: "Stock and journal entry post on save."

### 04 · GST & ITC — `12:63`
Header + period stepper `◀ 2026-11 ▶` + `File return` primary; tabs GSTR-1 · GSTR-3B · **ITC recon** · Filings.
- **ITC recon**: score donut (75, color by band ≥90 green / 70–89 amber / <70 red) + 4 stat chips (Matched 50 · Mismatch 0 · Only books 0 · Only 2B 1); status filter chips; recon table = Reconciliation Row (Supplier, GSTIN, Invoice, Books, 2B, Difference red/green, Status pill, Action `Review →`).
- **GSTR-1/3B**: summary cards + HSN/state breakdown tables + Export.
- **Filings**: timeline list, traffic-light per period.

### 05 · Professional Console
- **Firm overview `13:63`**: firm sidebar (existing); header `+ Add client`; KPI strip (Clients · At risk (red) · Open tasks · GST due this month); portfolio table = Client Portfolio Row (health pill AT_RISK red / ATTENTION amber / HEALTHY green); right rail = *Upcoming deadlines* list (date block + label).
- **Client workspace `13:246`**: client header (name, GSTIN mono, health pill, `Back to portfolio`); tabs Overview · GST · Tasks; Overview = 3 KPIs + activity feed; GST = filing cards per period; Tasks = 3-column board (Open / In progress / Done).

### 06 · Mobile (390×844)
- **Home `17:161`**: status bar; header (workspace + avatar); **balance card** (orange gradient, white ink — large text passes AA); quick-action row 4× (New invoice · Scan bill · Collect · Pay); *Recent* list (avatar-free compact rows); **bottom tab bar** (Home · Invoices · Scan · Reports · More), active = orange.
- **New invoice `17:269`**: top bar (✕ · "New invoice"); customer field w/ GST badge; line-item cards (stacked, not table); **sticky bottom bar**: total + `Send` primary. Rules: every tap target ≥44, no horizontal scroll, tables become cards.

### 07 · Products & Inventory
- **Catalogue `18:63`**: header `+ Add product`; search + category chips + *Low stock only* toggle; table = Product Catalog Row (48px thumb, name+SKU, price, GST%, stock, status pill, ⋯); low-stock rows get amber left border.
- **Add product `18:240`**: single card form — image uploader (dropzone 96×96), basics (name, SKU, category), pricing (sale/purchase), GST (HSN input + rate chips 0/5/12/18/28), stock (qty, reorder level, warehouse select); sticky footer `Save product`.

### 08 · Accounting & Reports
- **Overview `20:63`**: tabs Trial balance · P&L · Balance sheet · Ledger · Journal.
  - Trial balance: Dr/Cr two-column table, totals footer, **"Books balanced ✓" green pill** (or red warning).
  - Journal: entries list + `+ New entry` → modal with account picker rows, live `Dr ₹X = Cr ₹Y` indicator (turns green when balanced, red otherwise).
- **Reports centre `20:254`**: grid of report cards (icon, name, "Last generated 2 days ago", ⋯ Export/Print) — P&L, Balance sheet, Trial balance, Ledger, GSTR-1, GSTR-3B, ITC report; below: preview pane of selected report with print CSS notes.

### 09 · Contacts & Governance
- **Directory `22:117`**: toggle Customers/Suppliers; search; table = Contact Register Row (name+GSTIN, city, receivable, payable, last activity, status); row click → **right drawer** (profile, GST badge, balance, `Open ledger`).
- **Team & audit `22:251`**: 2-col — members table (avatar, name, email, role pill, `⋯` change role/remove) + `+ Invite member` | audit timeline (date group, actor, action verb, entity chip); below: permission matrix (rows Owner/Manager/Staff/Accountant × capabilities, ✓ green / ✗ gray).

### 10 · Payments & Expenses
- **Record payment `24:201`** (modal spec): invoice picker showing outstanding (prefilled amount), mode chips (UPI · Bank · Cash · Cheque), date + reference; confirm primary → toast; right side = payment history for context. Also spec a **Payments register** frame (clone of register shell): date, party, mode, amount, invoice link, ⋯.

## 6. Page organization cleanup
Keep 11 pages but make scope explicit (avoid overlap):
- `03` = Purchases + OCR only · `07` = Products/stock only
- `04` = GST compliance only · `08` = COA/journal/statements only
- Add `11 — Design QA checklist` page later: contrast audit, focus states, empty/loading/error states per screen.

## 7. Definition of done (per screen)
- [ ] Built from existing components/variables (no raw hex)
- [ ] All states designed: default, hover, empty, loading, error, permission-denied (STAFF role)
- [ ] Responsive note (desktop frame + mobile treatment for the same screen)
- [ ] Data realistic (₹ Indian formatting, GSTINs, HSN codes)
- [ ] Contrast ≥4.5:1 verified on text pairs
