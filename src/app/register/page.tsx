'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Loader2 } from 'lucide-react';

const STATES: Array<[string, string]> = [
  ['27', 'Maharashtra'], ['24', 'Gujarat'], ['29', 'Karnataka'], ['33', 'Tamil Nadu'],
  ['07', 'Delhi'], ['09', 'Uttar Pradesh'], ['19', 'West Bengal'], ['21', 'Odisha'],
  ['23', 'Madhya Pradesh'], ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['08', 'Rajasthan'],
  ['03', 'Punjab'], ['06', 'Haryana'], ['18', 'Assam'], ['32', 'Kerala'],
];

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    name: '', email: '', password: '', orgName: '', gstin: '', stateCode: '27', address: '', phone: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink-50 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg">
        <div className="mb-5 text-center">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-600 text-lg font-black text-white">
              B
            </div>
            <div className="text-left">
              <p className="font-bold text-ink-900">Business Finance OS</p>
              <p className="text-[10px] uppercase tracking-widest text-brand-600">DAVAN TECHNOLOGIES</p>
            </div>
          </Link>
        </div>

        <div className="card p-6 sm:p-8">
          <h1 className="text-xl font-bold text-ink-900">Create your workspace</h1>
          <p className="mt-1 text-sm text-ink-500">
            Billing, purchases, inventory, accounting and GST — connected from day one.
          </p>

          <form onSubmit={submit} className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Your name</label>
              <input className="input" value={form.name} onChange={set('name')} required placeholder="Priya Sharma" />
            </div>
            <div>
              <label className="label">Work email</label>
              <input className="input" type="email" value={form.email} onChange={set('email')} required placeholder="you@company.com" />
            </div>
            <div>
              <label className="label">Password</label>
              <input className="input" type="password" value={form.password} onChange={set('password')} required minLength={6} placeholder="min 6 characters" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Business name</label>
              <input className="input" value={form.orgName} onChange={set('orgName')} required placeholder="Aurora Traders Pvt Ltd" />
            </div>
            <div>
              <label className="label">GSTIN (optional)</label>
              <input className="input font-mono uppercase" value={form.gstin} onChange={set('gstin')} placeholder="27AAACA1234A1Z5" maxLength={15} />
            </div>
            <div>
              <label className="label">Home state</label>
              <select className="input" value={form.stateCode} onChange={set('stateCode')}>
                {STATES.map(([c, n]) => (
                  <option key={c} value={c}>{n} ({c})</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label">Address</label>
              <input className="input" value={form.address} onChange={set('address')} placeholder="Street, city, PIN" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Phone</label>
              <input className="input" value={form.phone} onChange={set('phone')} placeholder="+91 …" />
            </div>
            {error ? (
              <p className="sm:col-span-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
            ) : null}
            <button type="submit" disabled={busy} className="btn-primary sm:col-span-2">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
              {busy ? 'Creating workspace…' : 'Create workspace & sign in'}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-ink-500">
            Already have an account?{' '}
            <Link href="/login" className="font-semibold text-brand-600 hover:underline">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
