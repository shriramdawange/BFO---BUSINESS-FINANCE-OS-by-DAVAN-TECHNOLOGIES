'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { PageHeader, Field, Card, ErrorNote } from '@/components/ui';
import { useToast } from '@/components/toast';
import { money, todayISO, addDays, round2 } from '@/lib/format';
import { STATE_CODES, isValidGstin } from '@/lib/gst';
import { Plus, Trash2, Save, Send, Loader2, ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';

interface Product {
  id: string;
  sku: string;
  name: string;
  hsn_code: string | null;
  unit: string;
  gst_rate: number;
  sale_price: number;
  stock?: number;
}
interface Customer {
  id: string;
  name: string;
  gstin: string | null;
  state_code: string;
  state_name: string;
}
interface Line {
  key: number;
  product_id: string | null;
  description: string;
  hsn_code: string;
  qty: number;
  unit_price: number;
  discount_pct: number;
  gst_rate: number;
}

let keySeq = 1;
const blankLine = (): Line => ({
  key: keySeq++,
  product_id: null,
  description: '',
  hsn_code: '',
  qty: 1,
  unit_price: 0,
  discount_pct: 0,
  gst_rate: 18,
});

export interface InvoiceFormProps {
  customers: Customer[];
  products: Product[];
  orgState: { code: string; name: string };
}

export default function InvoiceForm({
  customers: initialCustomers,
  products: initialProducts,
  orgState,
}: InvoiceFormProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [customers] = useState(initialCustomers);
  const [products] = useState(initialProducts);
  const [customerId, setCustomerId] = useState('');
  const [walkIn, setWalkIn] = useState('');
  const [posCode, setPosCode] = useState(orgState.code);
  const [issueDate, setIssueDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDays(todayISO(), 30));
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const [error, setError] = useState('');

  const customer = customers.find((c) => c.id === customerId) || null;
  const effectivePos = customerId ? customer!.state_code : posCode;
  const interState = effectivePos !== orgState.code;

  const computed = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    let discount = 0;
    const perLine = lines.map((l) => {
      const gross = (Number(l.qty) || 0) * (Number(l.unit_price) || 0);
      const disc = gross * ((Number(l.discount_pct) || 0) / 100);
      const net = round2(gross - disc);
      const t = round2(net * ((Number(l.gst_rate) || 0) / 100));
      subtotal += net;
      tax += t;
      discount += disc;
      return { net, tax: t, total: round2(net + t) };
    });
    const grossTotal = round2(subtotal + tax);
    const total = Math.round(grossTotal);
    return {
      perLine,
      subtotal: round2(subtotal),
      tax: round2(tax),
      discount: round2(discount),
      roundOff: round2(total - grossTotal),
      total,
    };
  }, [lines]);

  function updateLine(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function pickProduct(key: number, productId: string) {
    const p = products.find((x) => x.id === productId);
    if (!p) return updateLine(key, { product_id: null, description: '', gst_rate: 18 });
    updateLine(key, {
      product_id: p.id,
      description: p.name,
      hsn_code: p.hsn_code || '',
      unit_price: Number(p.sale_price),
      gst_rate: Number(p.gst_rate),
    });
  }

  async function save(mode: 'draft' | 'send') {
    setError('');
    const trimmed = lines.filter((l) => l.description.trim());
    if (!trimmed.length) return setError('Add at least one line item.');
    if (!customerId && !walkIn.trim()) return setError('Select a customer or enter a walk-in name.');
    if (trimmed.some((l) => !(Number(l.qty) > 0))) return setError('Every line needs a quantity above zero.');
    setBusy(mode);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          customer_id: customerId || null,
          customer_name: customerId ? undefined : walkIn.trim(),
          pos_state_code: effectivePos,
          issue_date: issueDate,
          due_date: dueDate,
          notes: notes || null,
          status: mode === 'draft' ? 'DRAFT' : 'SENT',
          items: trimmed.map((l) => ({
            product_id: l.product_id,
            description: l.description,
            hsn_code: l.hsn_code || null,
            qty: Number(l.qty),
            unit_price: Number(l.unit_price),
            discount_pct: Number(l.discount_pct) || 0,
            gst_rate: Number(l.gst_rate) || 0,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create invoice');
      toast('success', `Invoice ${data.number} created`);
      router.push(`/invoices/${data.id}`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const stateOptions = Object.entries(STATE_CODES);

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="New invoice"
        subtitle={interState ? 'Inter-state supply → IGST will apply' : 'Intra-state supply → CGST + SGST split'}
        actions={
          <Link href="/invoices" className="btn-secondary btn-sm">
            <ArrowLeft size={14} /> Back
          </Link>
        }
      />

      {error ? <div className="mb-4"><ErrorNote>{error}</ErrorNote></div> : null}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card className="p-5">
            <h2 className="mb-4 text-sm font-bold text-ink-800">Bill to</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Customer">
                <select
                  className="input"
                  value={customerId}
                  onChange={(e) => {
                    setCustomerId(e.target.value);
                    if (e.target.value) setWalkIn('');
                  }}
                >
                  <option value="">— Select registered customer —</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.gstin ? `· ${c.gstin}` : '· Unregistered'}
                    </option>
                  ))}
                </select>
              </Field>
              {!customerId ? (
                <Field label="Walk-in / new customer name">
                  <input
                    className="input"
                    value={walkIn}
                    onChange={(e) => setWalkIn(e.target.value)}
                    placeholder="Customer name"
                  />
                </Field>
              ) : (
                <Field label="Place of supply">
                  <input
                    className="input bg-ink-50"
                    disabled
                    value={`${STATE_CODES[customer!.state_code] || customer!.state_code} (${customer!.state_code})`}
                  />
                </Field>
              )}
              {customerId ? (
                <Field label="GSTIN" className="sm:col-span-2">
                  <input className="input font-mono bg-ink-50" disabled value={customer!.gstin || 'Unregistered (B2C)'} />
                </Field>
              ) : (
                <Field label="Place of supply" hint="State where goods are delivered">
                  <select className="input" value={posCode} onChange={(e) => setPosCode(e.target.value)}>
                    {stateOptions.map(([code, name]) => (
                      <option key={code} value={code}>
                        {name} ({code})
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            {customerId && customer ? (
              <div
                className={`mt-4 flex flex-wrap items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
                  customer.gstin && isValidGstin(customer.gstin)
                    ? 'border-[#cce9dc] bg-[#e9f6f0] text-[#16835d]'
                    : 'border-[#fecdcd] bg-[#feecec] text-[#d92d20]'
                }`}
              >
                {customer.gstin && isValidGstin(customer.gstin) ? (
                  <>
                    <CheckCircle2 size={14} className="shrink-0" />
                    GSTIN valid · {STATE_CODES[customer.state_code] || customer.state_code}
                    <span className="font-normal text-[#16835d]/80">
                      · {interState ? 'Inter-state supply → IGST applies' : 'Intra-state supply → CGST + SGST split'}
                    </span>
                  </>
                ) : (
                  <>
                    <XCircle size={14} className="shrink-0" />
                    <span className="font-normal">
                      Unregistered or invalid GSTIN → B2C invoice, no input tax credit
                    </span>
                  </>
                )}
              </div>
            ) : null}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Issue date">
                <input type="date" className="input" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
              </Field>
              <Field label="Due date">
                <input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </Field>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
              <h2 className="text-sm font-bold text-ink-800">Line items</h2>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, blankLine()])}>
                <Plus size={13} /> Add line
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="border-b border-ink-200 bg-ink-50">
                    <th className="th">Product / description</th>
                    <th className="th w-20">HSN</th>
                    <th className="th w-20 text-right">Qty</th>
                    <th className="th w-28 text-right">Rate</th>
                    <th className="th w-20 text-right">Disc%</th>
                    <th className="th w-20 text-right">GST%</th>
                    <th className="th w-28 text-right">Amount</th>
                    <th className="th w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {lines.map((l) => {
                    const row = computed.perLine[lines.indexOf(l)];
                    return (
                      <tr key={l.key} className="align-top">
                        <td className="td space-y-1.5">
                          <select
                            className="input py-1.5 text-xs"
                            value={l.product_id || ''}
                            onChange={(e) => pickProduct(l.key, e.target.value)}
                          >
                            <option value="">Custom line…</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.sku} · {p.name}
                              </option>
                            ))}
                          </select>
                          <input
                            className="input py-1.5"
                            placeholder="Description"
                            value={l.description}
                            onChange={(e) => updateLine(l.key, { description: e.target.value })}
                          />
                        </td>
                        <td className="td">
                          <input
                            className="input py-1.5 text-xs"
                            value={l.hsn_code}
                            onChange={(e) => updateLine(l.key, { hsn_code: e.target.value })}
                            placeholder="HSN"
                          />
                        </td>
                        <td className="td">
                          <input
                            type="number" min={0} step="any"
                            className="input py-1.5 text-right text-xs"
                            value={l.qty}
                            onChange={(e) => updateLine(l.key, { qty: Number(e.target.value) })}
                          />
                        </td>
                        <td className="td">
                          <input
                            type="number" min={0} step="any"
                            className="input py-1.5 text-right text-xs"
                            value={l.unit_price}
                            onChange={(e) => updateLine(l.key, { unit_price: Number(e.target.value) })}
                          />
                        </td>
                        <td className="td">
                          <input
                            type="number" min={0} max={100} step="any"
                            className="input py-1.5 text-right text-xs"
                            value={l.discount_pct}
                            onChange={(e) => updateLine(l.key, { discount_pct: Number(e.target.value) })}
                          />
                        </td>
                        <td className="td">
                          <select
                            className="input py-1.5 text-right text-xs"
                            value={l.gst_rate}
                            onChange={(e) => updateLine(l.key, { gst_rate: Number(e.target.value) })}
                          >
                            {[0, 0.25, 1.5, 3, 5, 12, 18, 28].map((r) => (
                              <option key={r} value={r}>{r}%</option>
                            ))}
                          </select>
                        </td>
                        <td className="td text-right font-semibold tabular-nums">
                          {money(row?.total || 0)}
                          <p className="text-[10px] font-normal text-ink-400">+{money(row?.tax || 0)} tax</p>
                        </td>
                        <td className="td">
                          {lines.length > 1 ? (
                            <button
                              type="button"
                              className="text-ink-400 hover:text-rose-600"
                              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                              aria-label="Remove line"
                            >
                              <Trash2 size={15} />
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-ink-100 px-5 py-3">
              <Field label="Notes on invoice">
                <textarea
                  className="input"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Thank you for your business!"
                />
              </Field>
            </div>
          </Card>
        </div>

        {/* Summary */}
        <div className="lg:col-span-1">
          <Card className="sticky top-20 p-5">
            <h2 className="text-sm font-bold text-ink-800">Summary</h2>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between"><dt className="text-ink-500">Taxable value</dt><dd className="font-semibold tabular-nums">{money(computed.subtotal)}</dd></div>
              {computed.discount > 0 ? (
                <div className="flex justify-between text-emerald-600"><dt>Discount</dt><dd className="tabular-nums">−{money(computed.discount)}</dd></div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-ink-500">{interState ? 'IGST' : 'CGST + SGST'}</dt>
                <dd className="font-semibold tabular-nums">{money(computed.tax)}</dd>
              </div>
              <div className="flex justify-between text-ink-500"><dt>Round off</dt><dd className="tabular-nums">{money(computed.roundOff)}</dd></div>
              <div className="border-t border-ink-200 pt-2.5 flex justify-between text-base">
                <dt className="font-bold text-ink-900">Total</dt>
                <dd className="font-black tabular-nums text-ink-900">{money(computed.total)}</dd>
              </div>
            </dl>

            <div className="mt-5 space-y-2">
              <button className="btn-primary w-full" disabled={!!busy} onClick={() => save('send')}>
                {busy === 'send' ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                Save & send invoice
              </button>
              <button className="btn-secondary w-full" disabled={!!busy} onClick={() => save('draft')}>
                {busy === 'draft' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                Save as draft
              </button>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-ink-400">
              Sending posts the double-entry journal (Dr receivables, Cr sales & GST payable) and reduces stock
              for catalogue items.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
