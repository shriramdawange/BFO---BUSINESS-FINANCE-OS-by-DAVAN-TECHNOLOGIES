'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader, Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { money, todayISO } from '@/lib/format';
import { computeLine } from '@/lib/gst';
import {
  ScanLine,
  Plus,
  Minus,
  Trash2,
  Loader2,
  Printer,
  Receipt as ReceiptIcon,
  PauseCircle,
  X,
  Zap,
  PackageSearch,
} from 'lucide-react';

interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  sale_price: number;
  gst_rate: number;
  hsn_code: string | null;
  unit: string;
  stock: number;
  image_url?: string | null;
  is_active?: number;
}
interface Customer {
  id: string;
  name: string;
  gstin: string | null;
  state_code: string;
}
interface CartLine {
  product_id: string;
  description: string;
  unit_price: number;
  qty: number;
  gst_rate: number;
  hsn_code: string | null;
  unit: string;
  stock: number;
}
interface ReceiptData {
  invoice: Record<string, any>;
  items: Array<Record<string, any>>;
  org: Record<string, any>;
}
interface ZReport {
  date: string;
  sales: { count: number; total: number; tax: number; byMode: Array<{ mode: string; c: number; total: number }> };
  receipts: Array<{ mode: string; c: number; total: number }>;
  payouts: Array<{ mode: string; c: number; total: number }>;
  expenses: { count: number; total: number };
  purchases: { count: number; total: number };
}

const PAY_MODES = ['CASH', 'UPI', 'CARD', 'BANK', 'CREDIT'] as const;

export default function PosPage() {
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [paymentMode, setPaymentMode] = useState<(typeof PAY_MODES)[number]>('CASH');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [z, setZ] = useState<ZReport | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  const loadAll = useCallback(async () => {
    try {
      const [pr, cu, zr] = await Promise.all([
        fetch('/api/products').then((r) => r.json()),
        fetch('/api/customers').then((r) => r.json()),
        fetch(`/api/reports/zreport?date=${todayISO()}`).then((r) => r.json()),
      ]);
      setProducts((pr.products || []) as Product[]);
      setCustomers((cu.customers || []) as Customer[]);
      setZ(zr as ZReport);
    } catch {
      toast('error', 'Could not load POS data');
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
    scanRef.current?.focus();
  }, [loadAll]);

  // ---------- cart ----------
  function addProduct(p: Product) {
    if (p.is_active === 0) {
      toast('error', `${p.name} is inactive`);
      return;
    }
    setCart((xs) => {
      const found = xs.find((l) => l.product_id === p.id);
      if (found) {
        return xs.map((l) => (l.product_id === p.id ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...xs,
        {
          product_id: p.id,
          description: p.name,
          unit_price: Number(p.sale_price) || 0,
          qty: 1,
          gst_rate: Number(p.gst_rate) || 0,
          hsn_code: p.hsn_code,
          unit: p.unit || 'PCS',
          stock: Number(p.stock) || 0,
        },
      ];
    });
  }

  function setQty(id: string, qty: number) {
    setCart((xs) => (qty <= 0 ? xs.filter((l) => l.product_id !== id) : xs.map((l) => (l.product_id === id ? { ...l, qty } : l))));
  }
  function setPrice(id: string, unit_price: number) {
    setCart((xs) => xs.map((l) => (l.product_id === id ? { ...l, unit_price: Math.max(0, unit_price) } : l)));
  }

  // ---------- scan / search (Enter = barcode gun commit) ----------
  function onScanKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = query.trim();
    if (!raw) return;
    const lower = raw.toLowerCase();
    const hit =
      products.find((p) => p.barcode && p.barcode === raw) ||
      products.find((p) => p.sku.toLowerCase() === lower) ||
      products.find((p) => p.name.toLowerCase() === lower);
    if (hit) {
      addProduct(hit);
      setQuery('');
      toast('success', `${hit.name} added`);
    } else {
      // keep the query as a filter — the grid below shows matches
      const matches = filtered.length;
      toast('error', matches ? `${matches} match${matches > 1 ? 'es' : ''} — tap one to add` : `No product for "${raw}"`);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.filter((p) => p.is_active !== 0);
    return products.filter(
      (p) =>
        p.is_active !== 0 &&
        (p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q)),
    );
  }, [products, query]);

  // ---------- totals (mirrors server: tax split doesn't change the total) ----------
  const totals = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    for (const l of cart) {
      const r = computeLine({ qty: l.qty, unit_price: l.unit_price, discount_pct: 0, gst_rate: l.gst_rate }, false);
      subtotal += r.taxable;
      tax += r.tax;
    }
    const gross = subtotal + tax;
    const total = Math.round(gross);
    return {
      subtotal: Math.round(subtotal * 100) / 100,
      tax: Math.round(tax * 100) / 100,
      total,
      roundOff: Math.round((total - gross) * 100) / 100,
    };
  }, [cart]);

  const customer = customers.find((c) => c.id === customerId);

  // ---------- checkout ----------
  async function charge() {
    if (!cart.length || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((l) => ({
            product_id: l.product_id,
            description: l.description,
            qty: l.qty,
            unit_price: l.unit_price,
            gst_rate: l.gst_rate,
            hsn_code: l.hsn_code,
            unit: l.unit,
          })),
          customer_id: customerId || null,
          customer_name: customer?.name || 'Walk-in Customer',
          status: 'SENT',
          payment_mode: paymentMode,
          pay_now: paymentMode !== 'CREDIT',
          issue_date: todayISO(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checkout failed');
      // Server confirmed — now fetch the committed invoice for the receipt.
      const full = await fetch(`/api/invoices/${data.id}`).then((r) => r.json());
      setReceipt(full as ReceiptData);
      setCart([]);
      setCustomerId('');
      setQuery('');
      loadAll(); // refresh stock + day summary
      toast('success', `Bill ${data.number} confirmed by server`);
    } catch (e) {
      toast('error', (e as Error).message); // bill NOT shown as saved
    } finally {
      setBusy(false);
      scanRef.current?.focus();
    }
  }

  async function holdBill() {
    if (!cart.length || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((l) => ({
            product_id: l.product_id,
            description: l.description,
            qty: l.qty,
            unit_price: l.unit_price,
            gst_rate: l.gst_rate,
            hsn_code: l.hsn_code,
            unit: l.unit,
          })),
          customer_id: customerId || null,
          customer_name: customer?.name || 'Walk-in Customer',
          status: 'DRAFT',
          issue_date: todayISO(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not hold bill');
      toast('success', `Held as draft ${data.number} — resume from Invoices`);
      setCart([]);
      setCustomerId('');
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
      scanRef.current?.focus();
    }
  }

  const receiptInv = receipt?.invoice;

  return (
    <div className="flex h-[calc(100vh-7.5rem)] min-h-[560px] flex-col">
      <div className="no-print shrink-0">
        <PageHeader
          title="POS Billing"
          subtitle="Scan a barcode or search — add items, pick a tender, charge. Every bill is confirmed by the server before it shows as saved."
          actions={
            <Badge tone="indigo">
              <Zap size={11} /> {z ? `${z.sales.count} bills · ${money(z.sales.total)} today` : 'Loading day…'}
            </Badge>
          }
        />
      </div>

      <div className="no-print grid min-h-0 flex-1 gap-4 lg:grid-cols-3">
        {/* ===== Left: scan + gallery ===== */}
        <div className="flex min-h-0 flex-col lg:col-span-2">
          <div className="relative shrink-0">
            <ScanLine size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-600" />
            <input
              ref={scanRef}
              className="input py-3 pl-11 text-base"
              placeholder="Scan barcode / type SKU or product name, press Enter…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onScanKey}
              autoComplete="off"
            />
            {query ? (
              <button
                onClick={() => setQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-ink-400 hover:bg-ink-100"
              >
                <X size={15} />
              </button>
            ) : null}
          </div>

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {filtered.slice(0, 60).map((p) => (
                <button
                  key={p.id}
                  onClick={() => addProduct(p)}
                  className="group flex flex-col rounded-xl border border-ink-200 bg-white p-3 text-left transition-all hover:border-brand-400 hover:shadow-card active:scale-[0.98]"
                >
                  <div className="mb-2 flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg bg-ink-100">
                    {p.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image_url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <PackageSearch size={20} className="text-ink-400" />
                    )}
                  </div>
                  <p className="line-clamp-2 text-[13px] font-semibold leading-tight text-ink-900">{p.name}</p>
                  <div className="mt-1 flex items-center justify-between">
                    <span className="text-sm font-extrabold tabular-nums text-brand-700">{money(p.sale_price)}</span>
                    <span
                      className={`text-[10px] font-bold ${Number(p.stock) <= 0 ? 'text-rose-600' : 'text-ink-400'}`}
                    >
                      {Number(p.stock) <= 0 ? 'OUT' : `${p.stock} left`}
                    </span>
                  </div>
                </button>
              ))}
              {!filtered.length ? (
                <p className="col-span-full py-10 text-center text-sm text-ink-400">
                  No product matches “{query}”. Try the SKU, name or barcode.
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {/* ===== Right: cart ===== */}
        <div className="flex min-h-0 flex-col rounded-2xl border border-ink-200 bg-white">
          <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
            <h2 className="text-sm font-bold text-ink-900">Current bill</h2>
            {cart.length ? (
              <button onClick={() => setCart([])} className="text-xs font-semibold text-ink-400 hover:text-rose-600">
                Clear
              </button>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
            {!cart.length ? (
              <p className="px-2 py-8 text-center text-xs leading-relaxed text-ink-400">
                Scan or tap products to start a bill.
                <br />
                The bill stays visible while you add items.
              </p>
            ) : (
              <ul className="space-y-2">
                {cart.map((l) => (
                  <li key={l.product_id} className="rounded-xl border border-ink-200 p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 text-[13px] font-semibold leading-tight text-ink-900">{l.description}</p>
                      <button
                        onClick={() => setQty(l.product_id, 0)}
                        className="rounded p-1 text-ink-300 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex items-center rounded-lg border border-ink-200">
                        <button onClick={() => setQty(l.product_id, l.qty - 1)} className="px-2 py-1.5 text-ink-500 hover:text-brand-700">
                          <Minus size={13} />
                        </button>
                        <input
                          className="w-10 border-x border-ink-200 py-1.5 text-center text-xs font-bold tabular-nums outline-none"
                          value={l.qty}
                          onChange={(e) => setQty(l.product_id, Math.max(0, Number(e.target.value) || 0))}
                        />
                        <button onClick={() => setQty(l.product_id, l.qty + 1)} className="px-2 py-1.5 text-ink-500 hover:text-brand-700">
                          <Plus size={13} />
                        </button>
                      </div>
                      <span className="text-[11px] text-ink-400">×₹</span>
                      <input
                        type="number"
                        min="0"
                        className="w-20 rounded-lg border border-ink-200 px-2 py-1.5 text-xs font-bold tabular-nums outline-none focus:border-brand-400"
                        value={l.unit_price}
                        onChange={(e) => setPrice(l.product_id, Number(e.target.value) || 0)}
                      />
                      <span className="ml-auto text-sm font-extrabold tabular-nums text-ink-900">
                        {money(l.qty * l.unit_price)}
                      </span>
                    </div>
                    {l.stock > 0 && l.qty > l.stock ? (
                      <p className="mt-1 text-[10px] font-semibold text-rose-600">Only {l.stock} in stock</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Cart footer */}
          <div className="shrink-0 border-t border-ink-100 p-4">
            <label className="block">
              <span className="label">Customer</span>
              <select className="input py-2" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Walk-in Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="mt-3">
              <span className="label">Tender</span>
              <div className="flex flex-wrap gap-1.5">
                {PAY_MODES.map((m) => (
                  <button
                    key={m}
                    onClick={() => setPaymentMode(m)}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                      paymentMode === m
                        ? 'bg-brand-600 text-ink-900'
                        : 'border border-ink-200 bg-white text-ink-600 hover:bg-ink-50'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <dl className="mt-3 space-y-1 text-xs">
              <div className="flex justify-between text-ink-500">
                <dt>Subtotal (taxable)</dt>
                <dd className="tabular-nums">{money(totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-ink-500">
                <dt>GST (CGST+SGST / IGST)</dt>
                <dd className="tabular-nums">{money(totals.tax)}</dd>
              </div>
              {totals.roundOff !== 0 ? (
                <div className="flex justify-between text-ink-500">
                  <dt>Round-off</dt>
                  <dd className="tabular-nums">{money(totals.roundOff)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-dashed border-ink-200 pt-1.5 text-sm font-extrabold text-ink-900">
                <dt>Total</dt>
                <dd className="tabular-nums">{money(totals.total)}</dd>
              </div>
            </dl>

            <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
              <button className="btn-primary py-3 text-base" disabled={busy || !cart.length} onClick={charge}>
                {busy ? <Loader2 size={18} className="animate-spin" /> : <ReceiptIcon size={18} />}
                Charge {money(totals.total)}
              </button>
              <button
                className="btn-secondary"
                disabled={busy || !cart.length}
                onClick={holdBill}
                title="Save as server-side draft"
              >
                <PauseCircle size={16} />
              </button>
            </div>
            <p className="mt-2 text-center text-[10px] text-ink-400">
              {paymentMode === 'CREDIT' ? 'Credit sale — payment recorded later' : `Pay now via ${paymentMode} · server-confirmed`}
            </p>
          </div>
        </div>
      </div>

      {/* ===== Day summary (Z-report) — printable when no receipt is open ===== */}
      {!receipt ? (
        <div className={`mt-4 shrink-0 ${z ? 'print-area' : 'no-print'}`}>
          <div className="rounded-2xl border border-ink-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-ink-900">Day summary · {z?.date || todayISO()}</h2>
              <button className="btn-secondary btn-sm" onClick={() => window.print()}>
                <Printer size={13} /> Print Z-report
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                ['Sales', `${z?.sales.count || 0} bills`, money(z?.sales.total || 0)],
                ['Receipts in', `${(z?.receipts || []).length} modes`, money((z?.receipts || []).reduce((s, r) => s + r.total, 0))],
                ['Expenses', `${z?.expenses.count || 0} entries`, money(z?.expenses.total || 0)],
                ['Purchases', `${z?.purchases.count || 0} bills`, money(z?.purchases.total || 0)],
                ['GST collected', 'output tax', money(z?.sales.tax || 0)],
              ].map(([label, sub, val]) => (
                <div key={label} className="rounded-xl bg-ink-50 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-ink-400">{label}</p>
                  <p className="mt-0.5 text-sm font-extrabold tabular-nums text-ink-900">{val}</p>
                  <p className="text-[10px] text-ink-400">{sub}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* ===== Receipt overlay (server-confirmed bill) ===== */}
      {receipt && receiptInv ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-950/50 p-4 backdrop-blur-sm print:static print:overflow-visible print:bg-transparent print:p-0 print:backdrop-blur-none">
          <div className="mt-8 w-full max-w-md">
            <div className="print-area overflow-hidden rounded-2xl bg-white shadow-pop">
              <div className="border-b border-ink-100 bg-brand-50 px-6 py-4 text-center">
                <p className="text-sm font-extrabold text-ink-900">{receipt.org?.name}</p>
                <p className="text-[11px] text-ink-500">
                  {receipt.org?.gstin ? `GSTIN ${receipt.org.gstin}` : receipt.org?.address || ''}
                </p>
                <p className="mt-1 text-[11px] font-bold uppercase tracking-widest text-brand-700">Tax Invoice</p>
              </div>
              <div className="px-6 py-4">
                <div className="flex justify-between text-xs text-ink-600">
                  <span>
                    <strong className="text-ink-900">{receiptInv.number}</strong>
                    <br />
                    {receiptInv.issue_date}
                  </span>
                  <span className="text-right">
                    {receiptInv.customer_name}
                    <br />
                    <Badge tone={receiptInv.amount_paid >= receiptInv.total ? 'green' : 'amber'}>
                      {receiptInv.amount_paid >= receiptInv.total ? 'PAID' : paymentMode}
                    </Badge>
                  </span>
                </div>
                <table className="mt-3 w-full text-xs">
                  <thead>
                    <tr className="border-b border-ink-200 text-[10px] uppercase tracking-wide text-ink-400">
                      <th className="py-1 text-left">Item</th>
                      <th className="py-1 text-right">Qty</th>
                      <th className="py-1 text-right">Rate</th>
                      <th className="py-1 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(receipt.items || []).map((it) => (
                      <tr key={it.id} className="border-b border-ink-100 last:border-0">
                        <td className="py-1.5 pr-2 text-ink-800">{it.description}</td>
                        <td className="py-1.5 text-right tabular-nums text-ink-600">
                          {it.qty} {it.unit}
                        </td>
                        <td className="py-1.5 text-right tabular-nums text-ink-600">{money(it.unit_price)}</td>
                        <td className="py-1.5 text-right font-semibold tabular-nums text-ink-900">{money(it.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <dl className="mt-3 space-y-1 text-xs">
                  <div className="flex justify-between text-ink-500">
                    <dt>Taxable value</dt>
                    <dd className="tabular-nums">{money(receiptInv.subtotal)}</dd>
                  </div>
                  <div className="flex justify-between text-ink-500">
                    <dt>GST</dt>
                    <dd className="tabular-nums">{money(receiptInv.tax_total)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-dashed border-ink-300 pt-1.5 text-sm font-extrabold text-ink-900">
                    <dt>Total</dt>
                    <dd className="tabular-nums">{money(receiptInv.total)}</dd>
                  </div>
                  <div className="flex justify-between text-ink-500">
                    <dt>Paid ({receiptInv.payment_mode || paymentMode})</dt>
                    <dd className="tabular-nums">{money(receiptInv.amount_paid)}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-center text-[10px] text-ink-400">
                  Thank you · BFO Business Finance OS
                </p>
              </div>
            </div>
            <div className="mt-3 flex gap-2 no-print">
              <button className="btn-primary flex-1" onClick={() => window.print()}>
                <Printer size={16} /> Print receipt
              </button>
              <button
                className="btn-secondary flex-1"
                onClick={() => {
                  setReceipt(null);
                  scanRef.current?.focus();
                }}
              >
                New bill
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
