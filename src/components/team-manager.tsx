'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal, Field, ErrorNote, Badge } from './ui';
import { useToast } from './toast';
import { UserPlus, Loader2, Shield, Trash2, Copy, Check } from 'lucide-react';
import { initials } from '@/lib/format';

interface Member {
  id: string;
  user_id: string;
  name: string;
  email: string;
  title: string | null;
  role: string;
  type: string;
}

const ROLES = ['OWNER', 'MANAGER', 'STAFF', 'ACCOUNTANT'];
const ROLE_DESC: Record<string, string> = {
  OWNER: 'Full control incl. team & settings',
  MANAGER: 'Operations, reports & compliance',
  STAFF: 'Billing, catalogue & purchases',
  ACCOUNTANT: 'External professional — full books',
};

export function TeamManager({ members: initial, currentUserId }: { members: Member[]; currentUserId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [members, setMembers] = useState(initial);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'STAFF' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [invite, setInvite] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  async function addMember() {
    setError('');
    if (!f.name.trim() || !f.email.trim()) return setError('Name and email are required');
    setBusy(true);
    try {
      const res = await fetch('/api/team', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(f),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invite failed');
      toast('success', 'Member added');
      setOpen(false);
      if (data.tempPassword) {
        setInvite({ email: data.email, password: data.tempPassword });
      } else {
        setF({ name: '', email: '', password: '', role: 'STAFF' });
      }
      router.refresh();
      setMembers((ms) => [
        ...ms,
        {
          id: data.id,
          user_id: '',
          name: f.name,
          email: f.email,
          title: null,
          role: f.role,
          type: f.role === 'ACCOUNTANT' ? 'PROFESSIONAL' : 'BUSINESS',
        },
      ]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(m: Member, role: string) {
    const prev = m.role;
    setMembers((ms) => ms.map((x) => (x.id === m.id ? { ...x, role } : x)));
    try {
      const res = await fetch(`/api/team/${m.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      toast('success', `${m.name} is now ${role}`);
      router.refresh();
    } catch (e) {
      setMembers((ms) => ms.map((x) => (x.id === m.id ? { ...x, role: prev } : x)));
      toast('error', (e as Error).message);
    }
  }

  async function remove(m: Member) {
    if (!confirm(`Remove ${m.name} from this workspace?`)) return;
    try {
      const res = await fetch(`/api/team/${m.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setMembers((ms) => ms.filter((x) => x.id !== m.id));
      toast('success', 'Member removed');
      router.refresh();
    } catch (e) {
      toast('error', (e as Error).message);
    }
  }

  return (
    <div>
      <div className="border-b border-ink-100 px-5 py-3 flex items-center justify-between">
        <span className="text-xs text-ink-500">{members.length} active</span>
        <button className="btn-primary btn-sm" onClick={() => setOpen(true)}>
          <UserPlus size={14} /> Invite member
        </button>
      </div>

      {invite ? (
        <div className="mx-5 mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5">
          <p className="text-sm font-bold text-emerald-800">Invitation ready — share these credentials:</p>
          <p className="mt-1.5 font-mono text-xs text-emerald-900">
            {invite.email} · {invite.password}
          </p>
          <button
            className="mt-2 btn-secondary btn-sm"
            onClick={() => {
              navigator.clipboard?.writeText(`${invite.email} / ${invite.password}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
          </button>
          <button className="mt-2 ml-2 btn-ghost btn-sm" onClick={() => setInvite(null)}>Dismiss</button>
        </div>
      ) : null}

      <ul className="divide-y divide-ink-100">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-violet-600 text-xs font-bold text-white">
              {initials(m.name)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink-900">
                {m.name}
                {m.user_id === currentUserId ? <span className="ml-1.5 text-[10px] text-ink-400">(you)</span> : null}
              </p>
              <p className="truncate text-xs text-ink-500">
                {m.email} {m.title ? `· ${m.title}` : ''}
              </p>
            </div>
            <Badge tone={m.role === 'OWNER' ? 'indigo' : m.role === 'ACCOUNTANT' ? 'violet' : m.role === 'MANAGER' ? 'blue' : 'gray'}>
              {m.role}
            </Badge>
            <select
              className="input w-44 py-1.5 text-xs"
              value={m.role}
              onChange={(e) => changeRole(m, e.target.value)}
              title={ROLE_DESC[m.role]}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <button
              className="text-ink-400 hover:text-rose-600 disabled:opacity-30"
              disabled={m.role === 'OWNER' && members.filter((x) => x.role === 'OWNER').length <= 1}
              onClick={() => remove(m)}
              aria-label="Remove member"
            >
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ul>

      <div className="border-t border-ink-100 px-5 py-3 text-[11px] leading-relaxed text-ink-400">
        <Shield size={11} className="inline mr-1" />
        Accountants get a separate Professional Console view across every client workspace they&apos;re invited to.
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Invite team member">
        <div className="space-y-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Field label="Full name *">
            <input className="input" value={f.name} onChange={(e) => setF((s) => ({ ...s, name: e.target.value }))} />
          </Field>
          <Field label="Email *">
            <input type="email" className="input" value={f.email} onChange={(e) => setF((s) => ({ ...s, email: e.target.value }))} />
          </Field>
          <Field label="Temporary password" hint="Leave blank to auto-generate">
            <input className="input" value={f.password} onChange={(e) => setF((s) => ({ ...s, password: e.target.value }))} minLength={6} />
          </Field>
          <Field label="Role">
            <select className="input" value={f.role} onChange={(e) => setF((s) => ({ ...s, role: e.target.value }))}>
              {ROLES.map((r) => (
                <option key={r} value={r}>{r} — {ROLE_DESC[r]}</option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy} onClick={addMember}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <UserPlus size={15} />}
              Add member
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
