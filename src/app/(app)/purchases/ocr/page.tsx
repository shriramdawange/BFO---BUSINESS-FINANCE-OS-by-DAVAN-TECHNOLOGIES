'use client';

import React, { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { PageHeader, Card, Field, ErrorNote, Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { money, todayISO, round2 } from '@/lib/format';
import {
  ScanLine, Upload, Sparkles, Loader2, CheckCircle2, ArrowLeft,
  FileText, Wand2, AlertTriangle, Camera,
} from 'lucide-react';

interface OcrLine {
  description: string;
  hsn_code: string | null;
  qty: number;
  unit: string;
  unit_price: number;
  gst_rate: number;
  confidence: number;
}
interface OcrResult {
  mode: 'parsed' | 'simulated' | 'ai';
  filename: string | null;
  confidence: number;
  fields: Record<string, { value: string | number; confidence: number }>;
  items: OcrLine[];
  raw_text: string;
  warnings: string[];
}

export default function OcrCapturePage() {
  const router = useRouter();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<'file' | 'paste' | 'sample'>('file');
  const [pasteText, setPasteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OcrResult | null>(null);
  const [error, setError] = useState('');

  // Editable extracted fields
  const [fields, setFields] = useState<Record<string, string>>({});
  const [items, setItems] = useState<OcrLine[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [saving, setSaving] = useState(false);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string; gstin: string | null }>>([]);

  async function loadSuppliers() {
    if (suppliers.length) return;
    try {
      const res = await fetch('/api/suppliers');
      const data = await res.json();
      if (res.ok) setSuppliers(data.suppliers || []);
    } catch {
      /* ignore */
    }
  }

  async function extract(payload: BodyInit, isForm = false) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/ocr', {
        method: 'POST',
        body: payload,
        ...(isForm ? {} : { headers: { 'content-type': 'application/json' } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Extraction failed');
      applyResult(data as OcrResult);
      await loadSuppliers();
      toast('success', 'Extraction complete — review before posting');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function applyResult(r: OcrResult) {
    setResult(r);
    setFields({
      supplier_name: String(r.fields.supplier_name?.value || ''),
      supplier_gstin: String(r.fields.supplier_gstin?.value || ''),
      invoice_no: String(r.fields.invoice_no?.value || ''),
      invoice_date: String(r.fields.invoice_date?.value || todayISO()),
      notes: '',
    });
    setItems(
      r.items.length
        ? r.items
        : [{ description: '', hsn_code: null, qty: 1, unit: 'PCS', unit_price: 0, gst_rate: 18, confidence: 0 }],
    );
  }

  function onFile(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    extract(fd, true);
  }

  const totals = items.reduce(
    (acc, it) => {
      const net = (Number(it.qty) || 0) * (Number(it.unit_price) || 0);
      const tax = (net * (Number(it.gst_rate) || 0)) / 100;
      return { net: round2(acc.net + net), tax: round2(acc.tax + tax) };
    },
    { net: 0, tax: 0 },
  );
  const grand = Math.round(totals.net + totals.tax);

  async function savePurchase() {
    setSaving(true);
    setError('');
    try {
      const clean = items.filter((i) => i.description.trim());
      if (!clean.length) throw new Error('Add at least one line item');
      if (!fields.supplier_name?.trim()) throw new Error('Supplier name is required');
      const res = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          supplier_id: supplierId || null,
          supplier_name: supplierId ? undefined : fields.supplier_name,
          supplier_gstin: supplierId ? undefined : fields.supplier_gstin || null,
          number: fields.invoice_no || undefined,
          invoice_date: fields.invoice_date || todayISO(),
          source: 'OCR',
          ocr_confidence: result?.confidence ?? null,
          raw_text: result?.raw_text || null,
          notes: fields.notes || null,
          items: clean.map((i) => ({
            product_id: null,
            description: i.description,
            hsn_code: i.hsn_code,
            qty: Number(i.qty),
            unit_price: Number(i.unit_price),
            gst_rate: Number(i.gst_rate) || 0,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save purchase');
      toast('success', `Purchase ${data.number} posted — stock & books updated`);
      router.push('/purchases');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      toast('error', (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const confPct = result ? Math.round(result.confidence * 100) : 0;
  const confTone = confPct >= 90 ? 'green' : confPct >= 70 ? 'amber' : 'red';

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="AI purchase invoice capture"
        subtitle="Upload a supplier bill or paste its text — GSTIN, invoice number, dates, HSN and line items are extracted for your review before anything hits the books."
        actions={
          <Link href="/purchases" className="btn-secondary btn-sm">
            <ArrowLeft size={14} /> Back to purchases
          </Link>
        }
      />

      {!result ? (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="p-6 lg:col-span-2">
            <div className="flex gap-1.5 border-b border-ink-100 -mx-6 -mt-6 px-6 pt-4 pb-0 mb-5">
              {([
                ['file', 'Upload file', Upload],
                ['paste', 'Paste text', FileText],
                ['sample', 'Try sample', Wand2],
              ] as const).map(([id, label, Icon]) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`flex items-center gap-1.5 border-b-2 px-3 pb-3 text-sm font-semibold -mb-px ${
                    tab === id ? 'border-brand-600 text-brand-700' : 'border-transparent text-ink-500 hover:text-ink-800'
                  }`}
                >
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>

            {error ? <div className="mb-4"><ErrorNote>{error}</ErrorNote></div> : null}

            {tab === 'file' ? (
              <div
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) onFile(f);
                }}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-ink-300 bg-ink-50/60 px-6 py-14 text-center hover:border-brand-400 hover:bg-brand-50/40"
              >
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                  {busy ? <Loader2 size={24} className="animate-spin" /> : <Camera size={24} />}
                </div>
                <p className="font-semibold text-ink-800">Drop a supplier invoice here</p>
                <p className="mt-1 text-sm text-ink-500">
                  .txt / .csv / .json parsed for real · images use AI vision OCR when configured · PDFs demo mode
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  className="hidden"
                  accept=".txt,.csv,.json,.md,.pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onFile(f);
                  }}
                />
                <span className="btn-primary btn-sm mt-4">Choose file</span>
              </div>
            ) : null}

            {tab === 'paste' ? (
              <div>
                <textarea
                  className="input font-mono text-xs"
                  rows={14}
                  placeholder={'TAX INVOICE\nSupplier: …\nGSTIN: 27AAECS1234M1ZQ\nInvoice No: …\nDate: 02-12-2026\nItem | HSN | qty x rate | gst%\n…'}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                />
                <button
                  className="btn-primary mt-3"
                  disabled={busy || !pasteText.trim()}
                  onClick={() => extract(JSON.stringify({ text: pasteText }))}
                >
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  Extract fields
                </button>
              </div>
            ) : null}

            {tab === 'sample' ? (
              <div className="rounded-lg border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900">
                <p className="font-semibold">No invoice handy?</p>
                <p className="mt-1 text-brand-700">
                  We&apos;ll parse a realistic sample purchase bill from a Gujarat packaging supplier —
                  perfect for seeing the extraction + review flow end-to-end.
                </p>
                <button
                  className="btn-primary mt-3"
                  disabled={busy}
                  onClick={() => extract(JSON.stringify({ sample: true }))}
                >
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  Extract sample invoice
                </button>
              </div>
            ) : null}
          </Card>

          <Card className="p-5">
            <h3 className="text-sm font-bold text-ink-800">How it works</h3>
            <ol className="mt-3 space-y-3 text-sm text-ink-600">
              {[
                ['1', 'Upload or paste the supplier bill'],
                ['2', 'AI extracts GSTIN, numbers, dates & line items with confidence scores'],
                ['3', 'You review, fix anything, link catalogue products if needed'],
                ['4', 'Save → stock increases, input tax credit posts, payable is recorded'],
              ].map(([n, t]) => (
                <li key={n} className="flex gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
                    {n}
                  </span>
                  {t}
                </li>
              ))}
            </ol>
            <div className="mt-4 rounded-lg bg-ink-50 p-3 text-[11px] leading-relaxed text-ink-500">
              <strong className="text-ink-700">Extraction modes:</strong> text formats use a real rules engine ·
              images are read by AI vision when <code className="font-mono">OPENROUTER_API_KEY</code> is set
              (otherwise demo mode) · PDFs use demo mode — export them as images for AI extraction.
            </div>
          </Card>
        </div>
      ) : (
        /* ============ REVIEW STEP ============ */
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-bold text-ink-800">
                  <CheckCircle2 size={16} className="text-emerald-600" /> Extracted fields
                </h2>
                <div className="flex items-center gap-2">
                  <Badge
                    tone={result.mode === 'simulated' ? 'violet' : result.mode === 'ai' ? 'blue' : 'indigo'}
                  >
                    {result.mode === 'simulated'
                      ? 'Demo-mode OCR'
                      : result.mode === 'ai'
                        ? 'AI vision OCR'
                        : 'Rules-engine parse'}
                  </Badge>
                  <Badge tone={confTone}>Confidence {confPct}%</Badge>
                </div>
              </div>

              {result.warnings.length ? (
                <div className="mb-4 space-y-1.5">
                  {result.warnings.map((w) => (
                    <p key={w} className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {w}
                    </p>
                  ))}
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Supplier name">
                  <input
                    className="input"
                    value={fields.supplier_name || ''}
                    onChange={(e) => setFields((f) => ({ ...f, supplier_name: e.target.value }))}
                  />
                </Field>
                <Field label="Supplier GSTIN">
                  <input
                    className="input font-mono uppercase"
                    value={fields.supplier_gstin || ''}
                    onChange={(e) => setFields((f) => ({ ...f, supplier_gstin: e.target.value }))}
                  />
                </Field>
                <Field label="Link existing supplier (optional)">
                  <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">— none —</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Invoice no.">
                    <input
                      className="input"
                      value={fields.invoice_no || ''}
                      onChange={(e) => setFields((f) => ({ ...f, invoice_no: e.target.value }))}
                    />
                  </Field>
                  <Field label="Date">
                    <input
                      type="date"
                      className="input"
                      value={fields.invoice_date || ''}
                      onChange={(e) => setFields((f) => ({ ...f, invoice_date: e.target.value }))}
                    />
                  </Field>
                </div>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
                <h2 className="text-sm font-bold text-ink-800">Line items ({items.length})</h2>
                <button
                  className="btn-secondary btn-sm"
                  onClick={() =>
                    setItems((i) => [
                      ...i,
                      { description: '', hsn_code: null, qty: 1, unit: 'PCS', unit_price: 0, gst_rate: 18, confidence: 0 },
                    ])
                  }
                >
                  Add line
                </button>
              </div>
              <div className="divide-y divide-ink-100">
                {items.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 px-5 py-3">
                    <div className="col-span-12 sm:col-span-4">
                      <input
                        className="input py-2 text-sm"
                        placeholder="Description"
                        value={it.description}
                        onChange={(e) =>
                          setItems((arr) => arr.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))
                        }
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <input
                        className="input py-2 text-xs"
                        placeholder="HSN"
                        value={it.hsn_code || ''}
                        onChange={(e) =>
                          setItems((arr) => arr.map((x, i) => (i === idx ? { ...x, hsn_code: e.target.value || null } : x)))
                        }
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-1">
                      <input
                        type="number" step="any" min="0"
                        className="input py-2 text-right text-xs"
                        value={it.qty}
                        onChange={(e) =>
                          setItems((arr) => arr.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) } : x)))
                        }
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-2">
                      <input
                        type="number" step="any" min="0"
                        className="input py-2 text-right text-xs"
                        value={it.unit_price}
                        onChange={(e) =>
                          setItems((arr) => arr.map((x, i) => (i === idx ? { ...x, unit_price: Number(e.target.value) } : x)))
                        }
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-2">
                      <select
                        className="input py-2 text-xs"
                        value={it.gst_rate}
                        onChange={(e) =>
                          setItems((arr) => arr.map((x, i) => (i === idx ? { ...x, gst_rate: Number(e.target.value) } : x)))
                        }
                      >
                        {[0, 0.25, 1.5, 3, 5, 12, 18, 28].map((r) => (
                          <option key={r} value={r}>{r}% GST</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-12 flex items-center justify-between sm:col-span-12">
                      <span className="text-[11px] text-ink-400">
                        Extraction confidence {Math.round(it.confidence * 100)}%
                      </span>
                      <button
                        className="text-ink-400 hover:text-rose-600 text-xs font-semibold"
                        onClick={() => setItems((arr) => arr.filter((_, i) => i !== idx))}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <div>
            <Card className="sticky top-20 p-5">
              <h2 className="text-sm font-bold text-ink-800">Posting summary</h2>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between"><dt className="text-ink-500">Taxable value</dt><dd className="font-semibold tabular-nums">{money(totals.net)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-500">Input GST credit</dt><dd className="font-semibold tabular-nums text-emerald-700">{money(totals.tax)}</dd></div>
                <div className="flex justify-between border-t border-ink-200 pt-2 text-base font-black">
                  <dt>Total payable</dt><dd className="tabular-nums">{money(grand)}</dd>
                </div>
              </dl>
              {error ? <div className="mt-3"><ErrorNote>{error}</ErrorNote></div> : null}
              <button className="btn-primary mt-4 w-full" disabled={saving} onClick={savePurchase}>
                {saving ? <Loader2 size={15} className="animate-spin" /> : <ScanLine size={15} />}
                Post purchase to books
              </button>
              <button
                className="btn-secondary mt-2 w-full"
                onClick={() => {
                  setResult(null);
                  setItems([]);
                  setError('');
                }}
              >
                Start over
              </button>
              <p className="mt-3 text-[11px] leading-relaxed text-ink-400">
                Posts Dr Inventory + Dr Input Tax Credit, Cr Accounts Payable — and increments stock for matching
                warehouse levels.
              </p>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
