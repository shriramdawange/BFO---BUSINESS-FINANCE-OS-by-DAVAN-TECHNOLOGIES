import { db, tx } from '@/lib/db';
import { guard, json, err, readJson } from '@/lib/api';
import { listJournal } from '@/lib/reports';
import { round2, todayISO } from '@/lib/format';
import { writeAudit } from '@/lib/audit';

export async function GET(req: Request) {
  const ctx = await guard(req, 'accounting:view');
  if (ctx instanceof Response) return ctx;
  const from = ctx.url.searchParams.get('from') || undefined;
  const to = ctx.url.searchParams.get('to') || undefined;
  return json({ entries: listJournal(ctx.orgId, { from, to, limit: 300 }) });
}

/** Manual balanced journal entry. */
export async function POST(req: Request) {
  const ctx = await guard(req, 'journal:create');
  if (ctx instanceof Response) return ctx;
  const b = await readJson(req);
  const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
  if (lines.length < 2) return err('A journal entry needs at least two lines', 422);
  if (!b.memo) return err('Memo is required', 422);

  let totalD = 0;
  let totalC = 0;
  for (const l of lines) {
    const acct = db
      .prepare('SELECT id FROM accounts WHERE id = ? AND org_id = ?')
      .get(l.account_id, ctx.orgId);
    if (!acct) return err('Unknown account in entry', 422);
    totalD += Number(l.debit) || 0;
    totalC += Number(l.credit) || 0;
  }
  if (Math.abs(round2(totalD) - round2(totalC)) > 0.01 || totalD <= 0) {
    return err(`Entry must balance and have a positive amount (Dr ${round2(totalD)} vs Cr ${round2(totalC)})`, 422);
  }

  const date = String(b.date || todayISO());
  const entryId = `je_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  try {
    tx(() => {
      db.prepare(
        `INSERT INTO journal_entries (id, org_id, entry_date, memo, ref_type, ref_id, posted_by)
         VALUES (?, ?, ?, ?, 'MANUAL', NULL, ?)`,
      ).run(entryId, ctx.orgId, date, String(b.memo).slice(0, 300), ctx.auth.user.id);
      for (const l of lines) {
        db.prepare(
          `INSERT INTO journal_lines (id, entry_id, account_id, debit, credit)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(
          `jl_${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 8)}`,
          entryId,
          l.account_id,
          round2(Number(l.debit) || 0),
          round2(Number(l.credit) || 0),
        );
      }
    });
  } catch (e) {
    return err(`Could not post entry: ${(e as Error).message}`, 500);
  }
  writeAudit({ orgId: ctx.orgId, userId: ctx.auth.user.id, userName: ctx.auth.user.name, action: 'JOURNAL_POSTED', entity: 'journal_entry', entityId: entryId, details: { memo: b.memo, amount: totalD } });
  return json({ ok: true, id: entryId }, 201);
}
