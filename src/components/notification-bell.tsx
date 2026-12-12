'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, Wallet, TrendingDown, Landmark, AlertTriangle } from 'lucide-react';

interface Ntf {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

const TYPE_META: Record<string, { icon: React.ElementType; cls: string }> = {
  PAYMENT_RECEIVED: { icon: Wallet, cls: 'bg-emerald-100 text-emerald-700' },
  LOW_STOCK: { icon: TrendingDown, cls: 'bg-amber-100 text-amber-700' },
  OVERDUE: { icon: AlertTriangle, cls: 'bg-rose-100 text-rose-700' },
  GST_DUE: { icon: Landmark, cls: 'bg-brand-100 text-brand-700' },
  SYSTEM: { icon: Bell, cls: 'bg-ink-100 text-ink-600' },
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

/** Header bell: unread badge, recent notifications, mark-read. */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Ntf[]>([]);
  const [unread, setUnread] = useState(0);
  const seq = useRef(0);

  const load = useCallback(async () => {
    try {
      const my = ++seq.current;
      const res = await fetch('/api/notifications');
      if (!res.ok) return;
      const data = await res.json();
      if (my !== seq.current) return;
      setItems(data.notifications || []);
      setUnread(data.unread || 0);
    } catch {
      /* offline / transient */
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function markRead(id: string) {
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, read_at: new Date().toISOString() } : x)));
    setUnread((u) => Math.max(0, u - 1));
    await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    }).catch(() => {});
  }

  async function markAll() {
    setItems((xs) => xs.map((x) => ({ ...x, read_at: x.read_at || new Date().toISOString() })));
    setUnread(0);
    await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ all: true }),
    }).catch(() => {});
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="relative rounded-lg p-2 text-ink-500 hover:bg-ink-100 hover:text-ink-800"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
      >
        <Bell size={18} />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[9px] font-bold text-ink-900">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full z-20 mt-1 w-80 overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-pop">
            <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
              <p className="text-sm font-bold text-ink-900">Notifications</p>
              {unread > 0 ? (
                <button onClick={markAll} className="flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
                  <CheckCheck size={13} /> Mark all read
                </button>
              ) : null}
            </div>
            <div className="max-h-80 overflow-y-auto">
              {!items.length ? (
                <p className="px-4 py-8 text-center text-xs text-ink-400">You&apos;re all caught up.</p>
              ) : (
                items.map((n) => {
                  const meta = TYPE_META[n.type] || TYPE_META.SYSTEM;
                  const Icon = meta.icon;
                  const inner = (
                    <div className={`flex gap-3 px-4 py-3 ${n.read_at ? 'opacity-60' : 'bg-brand-50/40'}`}>
                      <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${meta.cls}`}>
                        <Icon size={14} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-ink-900">{n.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-ink-500">{n.body}</p>
                        <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-ink-400">
                          {timeAgo(n.created_at)} ago
                        </p>
                      </div>
                      {!n.read_at ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" /> : null}
                    </div>
                  );
                  return n.link ? (
                    <Link
                      key={n.id}
                      href={n.link}
                      onClick={() => {
                        setOpen(false);
                        markRead(n.id);
                      }}
                      className="block hover:bg-ink-50"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <button key={n.id} onClick={() => markRead(n.id)} className="block w-full text-left hover:bg-ink-50">
                      {inner}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
