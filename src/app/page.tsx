import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/auth';
import {
  ReceiptText, ScanLine, Landmark, Calculator, Sparkles, Briefcase,
  ArrowRight, ShieldCheck, Boxes, CheckCircle2,
} from 'lucide-react';

export default async function LandingPage() {
  const auth = await getAuth();
  if (auth) redirect('/dashboard');

  const features = [
    { icon: ReceiptText, title: 'Smart billing & GST invoicing', body: 'CGST/SGST/IGST computed automatically from place of supply. Draft, send, collect — with print-ready tax invoices.' },
    { icon: ScanLine, title: 'AI purchase invoice OCR', body: 'Upload or paste a supplier invoice — line items, GSTIN, HSN and tax extracted for review before posting.' },
    { icon: Boxes, title: 'Inventory across warehouses', body: 'Live stock levels, reorder alerts, supplier management and stock movement audit trail.' },
    { icon: Calculator, title: 'True double-entry accounting', body: 'Every invoice, payment and purchase posts a balanced journal. Trial balance, P&L and balance sheet always reconcile.' },
    { icon: Landmark, title: 'GST returns & ITC reconciliation', body: 'GSTR-1 and GSTR-3B summaries with input-credit matching against GSTR-2B — mismatches flagged before filing.' },
    { icon: Sparkles, title: 'AI financial insights', body: 'Explainable alerts on overdue AR, cash runway, margin erosion, stock-outs and tax position — computed from your live books.' },
    { icon: Briefcase, title: 'Professional services console', body: 'A separate secure workspace where your accountant manages clients, GST filings, bookkeeping tasks and compliance.' },
    { icon: ShieldCheck, title: 'Roles, permissions & audit trails', body: 'Owner, manager, staff and external accountant roles with full action history on every change.' },
  ];

  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-40 border-b border-ink-200 bg-white/85 backdrop-blur no-print">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-600 font-black text-white">
              B
            </div>
            <div>
              <p className="text-sm font-bold leading-tight text-ink-900">Business Finance OS</p>
              <p className="text-[9px] uppercase tracking-widest text-brand-600">DAVAN TECHNOLOGIES</p>
            </div>
          </div>
          <nav className="flex items-center gap-2 sm:gap-3">
            <Link href="/login" className="btn-ghost text-sm">Sign in</Link>
            <Link href="/register" className="btn-primary btn-sm sm:px-4 sm:py-2.5">Start free</Link>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-brand-50 via-white to-white" />
        <div className="absolute -left-32 top-10 h-80 w-80 rounded-full bg-brand-200/40 blur-3xl" />
        <div className="absolute -right-24 top-40 h-80 w-80 rounded-full bg-violet-200/40 blur-3xl" />
        <div className="relative mx-auto max-w-6xl px-4 pb-16 pt-16 text-center sm:px-6 sm:pt-24">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-white px-3 py-1 text-xs font-semibold text-brand-700 shadow-sm">
            <Sparkles size={13} /> Hackathon build · FinTech / AI / Enterprise Software
          </span>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-black tracking-tight text-ink-900 sm:text-5xl sm:leading-[1.1]">
            The operating system for{' '}
            <span className="bg-gradient-to-r from-brand-600 to-violet-600 bg-clip-text text-transparent">
              SME finances
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base text-ink-600 sm:text-lg">
            Billing, purchases, inventory and GST compliance in one workspace — connected to a professional
            console where your accountant does the rest. Simple for business. Powerful for professionals.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/register" className="btn-primary px-6 py-3 text-base">
              Create your workspace <ArrowRight size={17} />
            </Link>
            <Link href="/login" className="btn-secondary px-6 py-3 text-base">
              Explore live demo
            </Link>
          </div>
          <p className="mt-3 text-xs text-ink-400">
            Demo login: <span className="font-mono font-semibold text-ink-600">owner@demo.com</span> · password{' '}
            <span className="font-mono font-semibold text-ink-600">demo123</span>
          </p>

          {/* KPI strip */}
          <div className="mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['40+', 'Invoices seeded'], ['160', 'Journal entries'], ['3', 'GST report types'], ['4', 'User roles'],
            ].map(([v, l]) => (
              <div key={l} className="card px-4 py-3.5 text-left">
                <p className="text-xl font-black text-ink-900">{v}</p>
                <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">{l}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <h2 className="text-center text-3xl font-bold text-ink-900">
          Everything finance. Two connected workspaces.
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-ink-600">
          The Business Application runs the day-to-day. The Professional Services Console gives authorised
          accountants a secure window into client books — GST prep, ITC reconciliation and compliance.
        </p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f) => (
            <div key={f.title} className="card p-5 transition-shadow hover:shadow-pop">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                <f.icon size={19} />
              </div>
              <h3 className="mt-3.5 text-sm font-bold text-ink-900">{f.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-500">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-ink-200 bg-ink-950 py-16 text-white">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
          <h2 className="text-3xl font-bold">Built for retailers, wholesalers, distributors & GST professionals</h2>
          <ul className="mx-auto mt-6 grid max-w-3xl gap-2.5 text-left text-sm text-ink-300 sm:grid-cols-2">
            {[
              'Reduce repetitive data entry and manual errors',
              'Streamline GST reporting and ITC reconciliation',
              'Improve purchase, inventory and record management',
              'Connect everyday transactions to professional workflows',
              'Clear financial insights for better decisions',
              'Secure multi-user access with full audit history',
            ].map((x) => (
              <li key={x} className="flex items-start gap-2">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-brand-400" />
                {x}
              </li>
            ))}
          </ul>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link href="/register" className="btn-primary px-6 py-3">
              Get started free <ArrowRight size={16} />
            </Link>
            <Link href="/login" className="btn-secondary border-ink-700 bg-white/10 px-6 py-3 text-white hover:bg-white/20">
              Sign in to demo
            </Link>
          </div>
        </div>
      </section>

      <footer className="py-8 text-center text-xs text-ink-400">
        © {new Date().getFullYear()} DAVAN TECHNOLOGIES · Business Finance OS · Next.js · Node · PostgreSQL-ready
      </footer>
    </div>
  );
}
