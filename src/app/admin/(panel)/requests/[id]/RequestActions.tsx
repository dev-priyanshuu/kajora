'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function RequestActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [err, setErr] = useState('');
  async function call(method: 'POST' | 'DELETE') {
    if (method === 'DELETE' && !confirm('Delete this request and its videos? Its cost will no longer count in totals.')) return;
    const r = await fetch(`/api/admin/requests/${id}`, { method });
    if (!r.ok) return setErr((await r.json().catch(() => ({}))).error || 'Failed');
    if (method === 'DELETE') router.replace('/admin/requests'); else router.refresh();
  }
  return (
    <div className="row" style={{ marginTop: 16 }}>
      {status === 'failed' && <button className="btn" onClick={() => call('POST')}>Retry</button>}
      {status !== 'processing' && <button className="btn danger" onClick={() => call('DELETE')}>Delete</button>}
      {err && <span className="small" style={{ color: 'var(--red)' }}>{err}</span>}
    </div>
  );
}
