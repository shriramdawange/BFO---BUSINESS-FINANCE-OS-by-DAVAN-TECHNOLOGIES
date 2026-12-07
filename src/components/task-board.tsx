'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal, Field, ErrorNote, Badge, StatusBadge } from './ui';
import { useToast } from './toast';
import { fmtDate } from '@/lib/format';
import { Plus, Loader2, Pencil, Trash2, GripVertical } from 'lucide-react';

interface Task {
  id: string;
  org_id: string;
  org_name?: string;
  title: string;
  description: string | null;
  kind: string;
  priority: string;
  status: string;
  due_date: string | null;
}

const COLUMNS: Array<{ id: string; label: string }> = [
  { id: 'OPEN', label: 'Open' },
  { id: 'IN_PROGRESS', label: 'In progress' },
  { id: 'BLOCKED', label: 'Blocked' },
  { id: 'DONE', label: 'Done' },
];

const KINDS = ['GST_FILING', 'ITC_RECON', 'BOOKKEEPING', 'COMPLIANCE', 'ADVISORY', 'OTHER'];

export function TaskBoard({ tasks: initial, canManage }: { tasks: Task[]; canManage: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [tasks, setTasks] = useState(initial);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [f, setF] = useState({ title: '', description: '', kind: 'GST_FILING', priority: 'MEDIUM', due_date: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function openCreate() {
    setEditing(null);
    setF({ title: '', description: '', kind: 'GST_FILING', priority: 'MEDIUM', due_date: '' });
    setError('');
    setOpen(true);
  }

  function openEdit(t: Task) {
    setEditing(t);
    setF({
      title: t.title,
      description: t.description || '',
      kind: t.kind,
      priority: t.priority,
      due_date: t.due_date || '',
    });
    setError('');
    setOpen(true);
  }

  async function save() {
    if (!f.title.trim()) return setError('Title is required');
    setBusy(true);
    setError('');
    try {
      const res = await fetch(editing ? `/api/tasks/${editing.id}` : '/api/tasks', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(f),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      toast('success', editing ? 'Task updated' : 'Task created');
      setOpen(false);
      router.refresh();
      // refresh local state
      if (editing) {
        setTasks((ts) => ts.map((t) => (t.id === editing.id ? { ...t, ...f, due_date: f.due_date || null } : t)));
      } else {
        setTasks((ts) => [
          { id: data.id, org_id: '', title: f.title, description: f.description || null, kind: f.kind, priority: f.priority, status: 'OPEN', due_date: f.due_date || null },
          ...ts,
        ]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function move(t: Task, status: string) {
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, status } : x)));
    try {
      const res = await fetch(`/api/tasks/${t.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error();
      toast('success', `Moved to ${status.replace('_', ' ').toLowerCase()}`);
      router.refresh();
    } catch {
      setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, status: t.status } : x)));
      toast('error', 'Could not move task');
    }
  }

  async function remove(t: Task) {
    if (!confirm(`Delete task “${t.title}”?`)) return;
    try {
      const res = await fetch(`/api/tasks/${t.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setTasks((ts) => ts.filter((x) => x.id !== t.id));
      toast('success', 'Task deleted');
      router.refresh();
    } catch {
      toast('error', 'Could not delete task');
    }
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-ink-500">
          {tasks.filter((t) => t.status !== 'DONE').length} open · {tasks.filter((t) => t.status === 'DONE').length} completed
        </p>
        {canManage ? (
          <button className="btn-primary btn-sm" onClick={openCreate}>
            <Plus size={14} /> New task
          </button>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => {
          const items = tasks.filter((t) => t.status === col.id);
          return (
            <div key={col.id} className="rounded-xl bg-ink-100/70 p-3">
              <div className="mb-2.5 flex items-center justify-between px-1">
                <p className="text-xs font-bold uppercase tracking-wide text-ink-600">{col.label}</p>
                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-ink-500">{items.length}</span>
              </div>
              <div className="space-y-2.5 min-h-[80px]">
                {items.map((t) => (
                  <div key={t.id} className="card p-3.5 group">
                    <div className="flex items-start justify-between gap-2">
                      <Badge tone={t.priority === 'URGENT' ? 'red' : t.priority === 'HIGH' ? 'amber' : t.priority === 'LOW' ? 'gray' : 'blue'}>
                        {t.priority}
                      </Badge>
                      <span className="text-[10px] font-bold uppercase text-ink-300">
                        {String(t.kind).replace('_', ' ')}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold leading-snug text-ink-900">{t.title}</p>
                    {t.description ? (
                      <p className="mt-1 line-clamp-2 text-xs text-ink-500">{t.description}</p>
                    ) : null}
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-ink-400">
                        {t.org_name ? <span className="font-medium text-ink-600">{t.org_name}</span> : null}
                        {t.org_name ? ' · ' : ''}
                        {t.due_date ? `Due ${fmtDate(t.due_date)}` : 'No due date'}
                      </span>
                    </div>
                    {canManage ? (
                      <div className="mt-2.5 flex flex-wrap gap-1 border-t border-ink-100 pt-2.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        {COLUMNS.filter((c) => c.id !== t.status).map((c) => (
                          <button
                            key={c.id}
                            onClick={() => move(t, c.id)}
                            className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600 hover:bg-brand-100 hover:text-brand-700"
                          >
                            → {c.label}
                          </button>
                        ))}
                        <button onClick={() => openEdit(t)} className="ml-auto text-ink-400 hover:text-brand-600" aria-label="Edit">
                          <Pencil size={12} />
                        </button>
                        <button onClick={() => remove(t)} className="text-ink-400 hover:text-rose-600" aria-label="Delete">
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
                {!items.length ? (
                  <div className="rounded-lg border border-dashed border-ink-300 px-3 py-5 text-center text-[11px] text-ink-400">
                    Empty
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'Edit task' : 'New task'} wide>
        <div className="space-y-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Field label="Title *">
            <input className="input" value={f.title} onChange={(e) => setF((s) => ({ ...s, title: e.target.value }))} placeholder="File GSTR-3B for client" />
          </Field>
          <Field label="Description">
            <textarea className="input" rows={3} value={f.description} onChange={(e) => setF((s) => ({ ...s, description: e.target.value }))} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Type">
              <select className="input" value={f.kind} onChange={(e) => setF((s) => ({ ...s, kind: e.target.value }))}>
                {KINDS.map((k) => (
                  <option key={k} value={k}>{k.replace('_', ' ')}</option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select className="input" value={f.priority} onChange={(e) => setF((s) => ({ ...s, priority: e.target.value }))}>
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="Due date">
              <input type="date" className="input" value={f.due_date} onChange={(e) => setF((s) => ({ ...s, due_date: e.target.value }))} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy} onClick={save}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              {editing ? 'Save' : 'Create task'}
            </button>
          </div>
        </div>
      </Modal>
      <div className="hidden"><GripVertical size={1} /><StatusBadge status="OPEN" /></div>
    </div>
  );
}
