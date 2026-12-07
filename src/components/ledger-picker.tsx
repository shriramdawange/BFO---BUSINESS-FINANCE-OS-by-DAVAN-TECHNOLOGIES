'use client';

import React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export function LedgerPicker({
  accounts,
  selectedId,
}: {
  accounts: Array<{ id: string; code: string; name: string; type: string }>;
  selectedId: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return (
    <select
      className="input max-w-md"
      defaultValue={selectedId}
      onChange={(e) => {
        const params = new URLSearchParams(searchParams.toString());
        params.set('tab', 'ledger');
        params.set('account', e.target.value);
        router.push(`${pathname}?${params.toString()}`);
      }}
    >
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.code} · {a.name} ({a.type})
        </option>
      ))}
    </select>
  );
}
