'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal, Field, ErrorNote } from './ui';
import { useToast } from './toast';
import { SlidersHorizontal, Loader2 } from 'lucide-react';

export default function InventoryAdjuster({
  levels,
  warehouses,
}: {
  levels: Array<{ id: string; name: string; sku: string; stock: number }>;
  warehouses: Array<{ warehouse: string }>;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [delta, setDelta] = useState('0');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setError('');
    if (!productId) return setError('Choose a product');
    if (!Number(delta)) return setError('Enter a non-zero quantity change');
    setBusy(true);
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ product_id: productId, delta: Number(delta), note: note || 'Manual adjustment' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Adjustment failed');
      toast('success', 'Stock adjusted');
      setOpen(false);
      setDelta('0');
      setNote('');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="btn-secondary btn-sm" onClick={() => setOpen(true)}>
        <SlidersHorizontal size={14} /> Adjust stock
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Stock adjustment">
        <div className="space-y-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Field label="Product">
            <select className="input" value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">— Select —</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.sku}) · on hand {l.stock}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity change" hint="Use negative for write-off / damage">
              <input
                type="number"
                step="any"
                className="input text-right"
                value={delta}
                onChange={(e) => setDelta(e.target.value)}
              />
            </Field>
            <Field label="Reason / note">
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Stock count correction" />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy} onClick={submit}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <SlidersHorizontal size={15} />}
              Apply adjustment
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
