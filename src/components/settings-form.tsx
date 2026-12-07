'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Field, ErrorNote } from './ui';
import { useToast } from './toast';
import { Save, Loader2 } from 'lucide-react';
import { STATE_CODES } from '@/lib/gst';

export function SettingsForm({ org }: { org: Record<string, any> }) {
  const router = useRouter();
  const { toast } = useToast();
  const [f, setF] = useState({
    name: org.name || '',
    legal_name: org.legal_name || '',
    gstin: org.gstin || '',
    pan: org.pan || '',
    address: org.address || '',
    state_code: org.state_code || '27',
    email: org.email || '',
    phone: org.phone || '',
    website: org.website || '',
    bank_name: org.bank_name || '',
    bank_account: org.bank_account || '',
    bank_ifsc: org.bank_ifsc || '',
    invoice_prefix: org.invoice_prefix || 'INV',
    fy_start_month: String(org.fy_start_month || 4),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  async function save() {
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...f, fy_start_month: Number(f.fy_start_month) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save settings');
      toast('success', 'Settings saved');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-ink-800">
        Business profile
      </h2>
      {error ? <div className="mb-4"><ErrorNote>{error}</ErrorNote></div> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Trading name *">
          <input className="input" value={f.name} onChange={set('name')} />
        </Field>
        <Field label="Legal name">
          <input className="input" value={f.legal_name} onChange={set('legal_name')} />
        </Field>
        <Field label="GSTIN">
          <input className="input font-mono uppercase" value={f.gstin} onChange={set('gstin')} maxLength={15} />
        </Field>
        <Field label="PAN">
          <input className="input font-mono uppercase" value={f.pan} onChange={set('pan')} maxLength={10} />
        </Field>
        <Field label="State (home state for GST)" className="sm:col-span-2">
          <select className="input" value={f.state_code} onChange={set('state_code')}>
            {Object.entries(STATE_CODES).map(([code, name]) => (
              <option key={code} value={code}>{name} ({code})</option>
            ))}
          </select>
        </Field>
        <Field label="Address" className="sm:col-span-2">
          <textarea className="input" rows={2} value={f.address} onChange={set('address')} />
        </Field>
        <Field label="Email">
          <input type="email" className="input" value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Phone">
          <input className="input" value={f.phone} onChange={set('phone')} />
        </Field>
        <Field label="Website" className="sm:col-span-2">
          <input className="input" value={f.website} onChange={set('website')} placeholder="https://…" />
        </Field>
      </div>

      <h2 className="mb-4 mt-7 flex items-center gap-2 text-sm font-bold text-ink-800">Invoicing defaults</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Invoice prefix" hint="Numbering: PREFIX-YY-YY-0001">
          <input className="input font-mono uppercase" value={f.invoice_prefix} onChange={set('invoice_prefix')} maxLength={10} />
        </Field>
        <Field label="Financial year starts">
          <select className="input" value={f.fy_start_month} onChange={set('fy_start_month')}>
            {[
              ['4', 'April (India)'], ['1', 'January'], ['7', 'July'], ['10', 'October'],
            ].map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </Field>
        <div className="hidden sm:block" />
      </div>

      <h2 className="mb-4 mt-7 text-sm font-bold text-ink-800">Bank details (printed on invoices)</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Bank name">
          <input className="input" value={f.bank_name} onChange={set('bank_name')} />
        </Field>
        <Field label="Account number">
          <input className="input font-mono" value={f.bank_account} onChange={set('bank_account')} />
        </Field>
        <Field label="IFSC">
          <input className="input font-mono uppercase" value={f.bank_ifsc} onChange={set('bank_ifsc')} />
        </Field>
      </div>

      <div className="mt-6 flex justify-end border-t border-ink-100 pt-5">
        <button className="btn-primary" disabled={busy} onClick={save}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
          Save settings
        </button>
      </div>
    </Card>
  );
}
