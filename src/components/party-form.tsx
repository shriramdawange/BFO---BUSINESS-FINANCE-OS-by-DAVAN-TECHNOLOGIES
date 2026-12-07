'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal, Field, ErrorNote } from './ui';
import { useToast } from './toast';
import { Plus, Loader2, UserPlus } from 'lucide-react';
import { STATE_CODES } from '@/lib/gst';

export default function PartyForm({
  kind,
  existing,
}: {
  kind: 'customer' | 'supplier';
  existing?: {
    id: string;
    name: string;
    gstin: string | null;
    state_code: string;
    address: string | null;
    email: string | null;
    phone: string | null;
    credit_days: number;
    notes: string | null;
  };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const editing = !!existing;
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    name: existing?.name || '',
    gstin: existing?.gstin || '',
    state_code: existing?.state_code || '27',
    address: existing?.address || '',
    email: existing?.email || '',
    phone: existing?.phone || '',
    credit_days: String(existing?.credit_days ?? 30),
    notes: existing?.notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  const base = kind === 'customer' ? 'customer' : 'supplier';

  async function save() {
    setError('');
    if (!f.name.trim()) return setError('Name is required');
    setBusy(true);
    try {
      const res = await fetch(editing ? `/api/${base}s/${existing!.id}` : `/api/${base}s`, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: f.name.trim(),
          gstin: f.gstin.toUpperCase().trim() || null,
          state_code: f.state_code,
          address: f.address || null,
          email: f.email || null,
          phone: f.phone || null,
          credit_days: Number(f.credit_days) || 30,
          notes: f.notes || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Could not save ${base}`);
      toast('success', editing ? `${kind} updated` : `${kind} added`);
      setOpen(false);
      if (!editing) setF({ name: '', gstin: '', state_code: '27', address: '', email: '', phone: '', credit_days: '30', notes: '' });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="btn-primary btn-sm" onClick={() => setOpen(true)}>
        {editing ? <UserPlus size={14} /> : <Plus size={14} />}
        {editing ? `Edit ${kind}` : `Add ${kind}`}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? `Edit ${kind}` : `New ${kind}`}
      >
        <div className="space-y-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Field label="Name *">
            <input className="input" value={f.name} onChange={set('name')} placeholder={`${kind} name`} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="GSTIN" hint="Enables B2B / ITC">
              <input
                className="input font-mono uppercase"
                value={f.gstin}
                onChange={set('gstin')}
                maxLength={15}
                placeholder="27AAACC1234A1Z5"
              />
            </Field>
            <Field label="State">
              <select className="input" value={f.state_code} onChange={set('state_code')}>
                {Object.entries(STATE_CODES).map(([code, name]) => (
                  <option key={code} value={code}>{name} ({code})</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Address">
            <input className="input" value={f.address} onChange={set('address')} placeholder="Street, city, PIN" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email">
              <input type="email" className="input" value={f.email} onChange={set('email')} />
            </Field>
            <Field label="Phone">
              <input className="input" value={f.phone} onChange={set('phone')} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Credit days">
              <input type="number" min="0" className="input text-right" value={f.credit_days} onChange={set('credit_days')} />
            </Field>
            <Field label="Notes">
              <input className="input" value={f.notes} onChange={set('notes')} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy} onClick={save}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              {editing ? 'Save' : `Add ${kind}`}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
