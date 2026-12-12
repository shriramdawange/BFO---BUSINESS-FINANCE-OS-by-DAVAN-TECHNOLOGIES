'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { PageHeader, Field, Card, ErrorNote } from '@/components/ui';
import { useToast } from '@/components/toast';
import { ArrowLeft, Save, Loader2, ImagePlus } from 'lucide-react';

const GST_RATES = [0, 0.25, 1.5, 3, 5, 12, 18, 28];

export default function ProductForm({
  product,
}: {
  product?: {
    id: string;
    sku: string;
    barcode?: string | null;
    name: string;
    description: string | null;
    hsn_code: string | null;
    unit: string;
    gst_rate: number;
    sale_price: number;
    purchase_price: number;
    reorder_level: number;
    image_url: string | null;
    status: string;
  } | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const editing = !!product;
  const [f, setF] = useState({
    sku: product?.sku || '',
    barcode: product?.barcode || '',
    name: product?.name || '',
    description: product?.description || '',
    hsn_code: product?.hsn_code || '',
    unit: product?.unit || 'PCS',
    gst_rate: String(product?.gst_rate ?? 18),
    sale_price: String(product?.sale_price ?? ''),
    purchase_price: String(product?.purchase_price ?? ''),
    opening_stock: '',
    reorder_level: String(product?.reorder_level ?? 0),
    status: product?.status || 'ACTIVE',
  });
  const [imageUrl, setImageUrl] = useState<string | null>(product?.image_url || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  function onImage(file: File) {
    if (file.size > 700_000) {
      setError('Image too large — keep it under ~500KB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImageUrl(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function save() {
    setError('');
    if (!f.sku.trim() || !f.name.trim()) return setError('SKU and name are required');
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        sku: f.sku.trim().toUpperCase(),
        barcode: f.barcode.trim() ? f.barcode.trim().toUpperCase() : null,
        name: f.name.trim(),
        description: f.description || null,
        hsn_code: f.hsn_code || null,
        unit: f.unit,
        gst_rate: Number(f.gst_rate) || 0,
        sale_price: Number(f.sale_price) || 0,
        purchase_price: Number(f.purchase_price) || 0,
        reorder_level: Number(f.reorder_level) || 0,
        status: f.status,
        image_url: imageUrl,
      };
      if (!editing) {
        payload.opening_stock = Number(f.opening_stock) || 0;
      }
      const res = await fetch(editing ? `/api/products/${product!.id}` : '/api/products', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save product');
      toast('success', editing ? 'Product updated' : 'Product created');
      router.push(editing ? `/products/${product!.id}` : '/products');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={editing ? `Edit ${product!.name}` : 'Add product'}
        subtitle="SKU, HSN, tax rate and pricing flow straight into invoices, purchases and reports."
        actions={
          <Link href="/products" className="btn-secondary btn-sm">
            <ArrowLeft size={14} /> Back
          </Link>
        }
      />
      {error ? <div className="mb-4"><ErrorNote>{error}</ErrorNote></div> : null}

      <Card className="p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="SKU *">
            <input className="input font-mono uppercase" value={f.sku} onChange={set('sku')} placeholder="ARD-100" />
          </Field>
          <Field label="Barcode / EAN (POS scan)">
            <input className="input font-mono" value={f.barcode} onChange={set('barcode')} placeholder="8901234567890" />
          </Field>
          <Field label="Product name *">
            <input className="input" value={f.name} onChange={set('name')} placeholder="Arduino Uno R4 WiFi" />
          </Field>
          <Field label="HSN / SAC code">
            <input className="input font-mono" value={f.hsn_code} onChange={set('hsn_code')} placeholder="8543" />
          </Field>
          <Field label="Unit">
            <select className="input" value={f.unit} onChange={set('unit')}>
              {['PCS', 'KG', 'MTR', 'LTR', 'BOX', 'SET', 'PKT', 'HRS', 'NOS'].map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </Field>
          <Field label="GST rate %">
            <select className="input" value={f.gst_rate} onChange={set('gst_rate')}>
              {GST_RATES.map((r) => (
                <option key={r} value={r}>{r}%</option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select className="input" value={f.status} onChange={set('status')}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </Field>
          <Field label="Sale price (₹)">
            <input type="number" step="0.01" min="0" className="input text-right" value={f.sale_price} onChange={set('sale_price')} />
          </Field>
          <Field label="Purchase / cost price (₹)">
            <input type="number" step="0.01" min="0" className="input text-right" value={f.purchase_price} onChange={set('purchase_price')} />
          </Field>
          {!editing ? (
            <Field label="Opening stock">
              <input type="number" step="any" min="0" className="input text-right" value={f.opening_stock} onChange={set('opening_stock')} />
            </Field>
          ) : null}
          <Field label="Reorder level" hint="Alert when stock falls to this level">
            <input type="number" step="any" min="0" className="input text-right" value={f.reorder_level} onChange={set('reorder_level')} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <textarea className="input" rows={3} value={f.description} onChange={set('description')} placeholder="Short product description…" />
          </Field>
          <Field label="Product image" className="sm:col-span-2" hint="Small image (≤500KB) — shown on product cards">
            <div className="flex items-center gap-4">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-ink-200 bg-ink-50">
                {imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imageUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <ImagePlus size={22} className="text-ink-300" />
                )}
              </div>
              <label className="btn-secondary btn-sm cursor-pointer">
                {imageUrl ? 'Replace image' : 'Upload image'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onImage(file);
                  }}
                />
              </label>
              {imageUrl ? (
                <button type="button" className="btn-ghost btn-sm text-rose-600" onClick={() => setImageUrl(null)}>
                  Remove
                </button>
              ) : null}
            </div>
          </Field>
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-ink-100 pt-5">
          <Link href="/products" className="btn-secondary">Cancel</Link>
          <button className="btn-primary" disabled={busy} onClick={save}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            {editing ? 'Save changes' : 'Create product'}
          </button>
        </div>
      </Card>
    </div>
  );
}
