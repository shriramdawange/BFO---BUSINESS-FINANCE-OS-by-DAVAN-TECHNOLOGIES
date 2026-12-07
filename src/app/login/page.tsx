'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Sparkles, ArrowRight, Loader2 } from 'lucide-react';

const DEMO = [
  { email: 'owner@demo.com', label: 'Business Owner', desc: 'Aurora Traders — full access' },
  { email: 'manager@demo.com', label: 'Manager', desc: 'Operations & reports' },
  { email: 'staff@demo.com', label: 'Staff', desc: 'Billing & catalogue' },
  { email: 'ca@demo.com', label: 'Chartered Accountant', desc: 'Professional console — 3 clients' },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('owner@demo.com');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e?: React.FormEvent, creds?: { email: string; password: string }) {
    e?.preventDefault?.();
    setBusy(true);
    setError('');
    const payload = creds ?? { email, password };
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Brand panel */}
      <div className="relative hidden lg:flex flex-col justify-between bg-ink-950 p-10 overflow-hidden">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-600/20 blur-3xl" />
        <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-violet-600/20 blur-3xl" />
        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-600 text-lg font-black text-white">
              B
            </div>
            <div>
              <p className="font-bold text-white">Business Finance OS</p>
              <p className="text-xs uppercase tracking-widest text-brand-300">DAVAN TECHNOLOGIES</p>
            </div>
          </div>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-bold leading-tight text-white">
            Run billing, GST and books <span className="text-brand-400">in one intelligent workspace</span>.
          </h1>
          <ul className="mt-6 space-y-3 text-sm text-ink-300">
            {[
              'Smart GST invoicing with automatic tax splits',
              'AI invoice OCR for purchases — post in seconds',
              'Double-entry accounting with live P&L and balance sheet',
              'GSTR-1, GSTR-3B and ITC reconciliation built in',
              'Professional console for accountants & GST practitioners',
            ].map((f) => (
              <li key={f} className="flex items-start gap-2">
                <Sparkles size={15} className="mt-0.5 shrink-0 text-brand-400" />
                {f}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-ink-500">© {new Date().getFullYear()} DAVAN TECHNOLOGIES · FinTech / AI / Enterprise</p>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center bg-white px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-6 flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-600 font-black text-white">
              B
            </div>
            <div>
              <p className="font-bold text-ink-900">Business Finance OS</p>
              <p className="text-[10px] uppercase tracking-widest text-brand-600">DAVAN TECHNOLOGIES</p>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-ink-900">Welcome back</h2>
          <p className="mt-1 text-sm text-ink-500">Sign in to your finance workspace.</p>

          <form
            className="mt-7 space-y-4"
            onSubmit={(e) => submit(e)}
          >
            <div>
              <label className="label">Email</label>
              <input
                className="input"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                required
              />
            </div>
            <div>
              <label className="label">Password</label>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>
            {error ? (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
            ) : null}
            <button type="submit" disabled={busy} className="btn-primary w-full">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="mt-6 rounded-xl border border-ink-200 bg-ink-50 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Demo accounts · password demo123</p>
            <div className="mt-2.5 grid gap-1.5">
              {DEMO.map((d) => (
                <button
                  key={d.email}
                  type="button"
                  disabled={busy}
                  onClick={() => submit(undefined, { email: d.email, password: 'demo123' })}
                  className="flex items-center justify-between gap-2 rounded-lg border border-ink-200 bg-white px-3 py-2 text-left hover:border-brand-400 hover:shadow-sm disabled:opacity-60"
                >
                  <span>
                    <span className="block text-sm font-semibold text-ink-800">{d.label}</span>
                    <span className="block text-[11px] text-ink-500">{d.email} · {d.desc}</span>
                  </span>
                  <ArrowRight size={14} className="text-ink-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>

          <p className="mt-6 text-center text-sm text-ink-500">
            New business?{' '}
            <Link href="/register" className="font-semibold text-brand-600 hover:underline">
              Create your workspace
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
