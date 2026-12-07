'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { PageHeader, Field, Card, ErrorNote } from '@/components/ui';
import { useToast } from '@/components/toast';
import { money, todayISO, addDays, round2 } from '@/lib/format';
import { STATE_CODES } from '@/lib/gst';
import { Plus, Trash2, Save, Loader2, ArrowLeft } from 'lucide-react';

interface Product {
  id: string;
  sku: string;
  name: string;
  hsn_code: string | null;
  unit: string;
  gst_rate: number;
  purchase_price: number;
}
interface Supplier {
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
  gst_rate: number;
}

let seq = 1;
const blank = (): Line => ({
  key: seq++,
  product_id: null,
  description: '',
  hsn_code: '',
  qty: 1,
  unit_price: 0,
  gst_rate: 18,
});

export default function PurchaseForm({
  suppliers,
  products,
  orgState,
}: {
  suppliers: Supplier[];
  products: Product[];
  orgState: { code: string; name: string };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [supplierId, setSupplierId] = useState('');
  const [spotName, setSpotName] = useState('');
  const [spotGstin, setSpotGstin] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDays(todayISO(), 30));
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const supplier = suppliers.find((s) => s.id === supplierId) || null;
  const supplierState = supplier ? supplier.state_code : orgState.code;
  const interState = supplierState !== orgState.code;

  const computed = useMemo(() => {
    let net = 0;
    let tax = 0;
    for (const l of lines) {
      const n = (Number(l.qty) || 0) * (Number(l.unit_price) || 0);
      net += n;
      tax += (n * (Number(l.gst_rate) || 0)) / 100;
    }
    const netR = round2(net);
    const taxR = round2(tax);
    const total = Math.round(netR + taxR);
    return { net: netR, tax: taxR, roundOff: round2(total - netR - taxR), total };
  }, [lines]);

  function update(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function pickProduct(key: number, id: string) {
    const p = products.find((x) => x.id === id);
    if (!p) return update(key, { product_id: null, description: '', gst_rate: 18 });
    update(key, {
      product_id: p.id,
      description: p.name,
      hsn_code: p.hsn_code || '',
      unit_price: Number(p.purchase_price),
      gst_rate: Number(p.gst_rate),
    });
  }

  async function save() {
    setError('');
    const clean = lines.filter((l) => l.description.trim());
    if (!clean.length) return setError('Add at least one line.');
    if (!supplierId && !spotName.trim()) return setError('Select a supplier or enter a supplier name.');
    setBusy(true);
    try {
      const res = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          supplier_id: supplierId || null,
          supplier_name: supplierId ? undefined : spotName.trim(),
          supplier_gstin: supplierId ? undefined : spotGstin.toUpperCase() || null,
          invoice_date: invoiceDate,
          due_date: dueDate,
          number: refNo || undefined,
          notes: notes || null,
          items: clean.map((l) => ({
            product_id: l.product_id,
            description: l.description,
            hsn_code: l.hsn_code || null,
            qty: Number(l.qty),
            unit_price: Number(l.unit_price),
            gst_rate: Number(l.gst_rate) || 0,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create purchase');
      toast('success', `Purchase ${data.number} posted`);
      router.push('/purchases');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Record purchase"
        subtitle={interState ? 'Inter-state purchase → IGST input credit' : 'Intra-state purchase → CGST + SGST input credit'}
        actions={
          <Link href="/purchases" className="btn-secondary btn-sm">
            <ArrowLeft size={14} /> Back
          </Link>
        }
      />
      {error ? <div className="mb-4"><ErrorNote>{error}</ErrorNote></div> : null}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card className="p-5">
            <h2 className="mb-4 text-sm font-bold text-ink-800">Supplier & bill details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Supplier">
                <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">— Select supplier —</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </Field>
              {!supplierId ? (
                <Field label="Supplier name (spot purchase)">
                  <input className="input" value={spotName} onChange={(e) => setSpotName(e.target.value)} placeholder="Supplier name" />
                </Field>
              ) : (
                <Field label="Supplier GSTIN">
                  <input className="input font-mono bg-ink-50" disabled value={supplier!.gstin || '—'} />
                </Field>
              )}
              {!supplierId ? (
                <Field label="Supplier GSTIN">
                  <input className="input font-mono uppercase" value={spotGstin} onChange={(e) => setSpotGstin(e.target.value)} maxLength={15} placeholder="24AAGCG8899P1Z3" />
                </Field>
              ) : (
                <Field label="State">
                  <input className="input bg-ink-50" disabled value={`${supplier!.state_name} (${supplier!.state_code})`} />
                </Field>
              )}
              <Field label="Supplier bill no. (optional)" hint="Leave blank to auto-generate">
                <input className="input" value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="e.g. SP/25-26/0421" />
              </Field>
              <Field label="Bill date">
                <input type="date" className="input" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
              </Field>
              <Field label="Payment due">
                <input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </Field>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
              <h2 className="text-sm font-bold text-ink-800">Line items</h2>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setLines((l) => [...l, blank()])}>
                <Plus size={13} /> Add line
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px]">
                <thead>
                  <tr className="border-b border-ink-200 bg-ink-50">
                    <th className="th">Product / description</th>
                    <th className="th w-20">HSN</th>
                    <th className="th w-20 text-right">Qty</th>
                    <th className="th w-28 text-right">Rate</th>
                    <th className="th w-24 text-right">GST%</th>
                    <th className="th w-28 text-right">Amount</th>
                    <th className="th w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {lines.map((l) => {
                    const gross = (Number(l.qty) || 0) * (Number(l.unit_price) || 0);
                    const tax = (gross * (Number(l.gst_rate) || 0)) / 100;
                    return (
                      <tr key={l.key} className="align-top">
                        <td className="td space-y-1.5">
                          <select className="input py-1.5 text-xs" value={l.product_id || ''} onChange={(e) => pickProduct(l.key, e.target.value)}>
                            <option value="">Custom line…</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>
                            ))}
                          </select>
                          <input
                            className="input py-1.5"
                            placeholder="Description"
                            value={l.description}
                            onChange={(e) => update(l.key, { description: e.target.value })}
                          />
                        </td>
                        <td className="td">
                          <input className="input py-1.5 text-xs" value={l.hsn_code} onChange={(e) => update(l.key, { hsn_code: e.target.value })} placeholder="HSN" />
                        </td>
                        <td className="td">
                          <input type="number" min={0} step="any" className="input py-1.5 text-right text-xs" value={l.qty} onChange={(e) => update(l.key, { qty: Number(e.target.value) })} />
                        </td>
                        <td className="td">
                          <input type="number" min={0} step="any" className="input py-1.5 text-right text-xs" value={l.unit_price} onChange={(e) => update(l.key, { unit_price: Number(e.target.value) })} />
                        </td>
                        <td className="td">
                          <select className="input py-1.5 text-right text-xs" value={l.gst_rate} onChange={(e) => update(l.key, { gst_rate: Number(e.target.value) })}>
                            {[0, 0.25, 1.5, 3, 5, 12, 18, 28].map((r) => (
                              <option key={r} value={r}>{r}%</option>
                            ))}
                          </select>
                        </td>
                        <td className="td text-right font-semibold tabular-nums">
                          {money(round2(gross + tax))}
                          <p className="text-[10px] font-normal text-ink-400">incl. {money(tax)}</p>
                        </td>
                        <td className="td">
                          {lines.length > 1 ? (
                            <button type="button" className="text-ink-400 hover:text-rose-600" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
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
              <Field label="Notes">
                <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Payment terms, delivery info…" />
              </Field>
            </div>
          </Card>
        </div>

        <div>
          <Card className="sticky top-20 p-5">
            <h2 className="text-sm font-bold text-ink-800">Summary</h2>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between"><dt className="text-ink-500">Taxable value</dt><dd className="font-semibold tabular-nums">{money(computed.net)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-500">{interState ? 'IGST credit' : 'CGST + SGST credit'}</dt><dd className="font-semibold tabular-nums text-emerald-700">{money(computed.tax)}</dd></div>
              <div className="flex justify-between text-ink-500"><dt>Round off</dt><dd className="tabular-nums">{money(computed.roundOff)}</dd></div>
              <div className="flex justify-between border-t border-ink-200 pt-2.5 text-base font-black">
                <dt>Total payable</dt><dd className="tabular-nums">{money(computed.total)}</dd>
              </div>
            </dl>
            <button className="btn-primary mt-5 w-full" disabled={busy} onClick={save}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              Post purchase
            </button>
            <p className="mt-3 text-[11px] leading-relaxed text-ink-400">
              Creates the payable, claims input tax credit and increases stock for catalogue items.
            </p>
          </Card>
        </div>
      </div>
      <p className="mt-4 text-xs text-ink-400">
        Prefer AI capture?{' '}
        <Link href="/purchases/ocr" className="font-semibold text-brand-600 hover:underline">
          Use OCR invoice capture →
        </Link>
      </p>
      <div className="mt-1 text-[11px] text-ink-400">{STATE_CODES[orgState.code]} · {STATE_CODES[supplierState] || supplierState}</div>
    </div>
  );
}
