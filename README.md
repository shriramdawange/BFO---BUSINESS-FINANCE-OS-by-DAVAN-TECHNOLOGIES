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
