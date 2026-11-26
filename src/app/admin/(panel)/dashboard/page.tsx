import Link from 'next/link';
import { all, get } from '@/lib/db';
import { Badge } from '../../../components/Badge';
import { AutoRefresh } from '../../../components/AutoRefresh';
import { usd, when } from '../../../components/format';

export default function Dashboard() {
  const t = get<any>(`SELECT COUNT(*) total,
    SUM(status='done') done, SUM(status='failed') failed, SUM(status IN ('queued','processing')) active,
    COALESCE(SUM(cost),0) spend, COUNT(DISTINCT phone) users FROM requests`)!;
  const settled = (t.done ?? 0) + (t.failed ?? 0);
  const rate = settled ? Math.round(((t.done ?? 0) / settled) * 100) : null;
  const avg = t.done ? t.spend / t.done : null;

  const days = all<{ d: string; n: number; c: number }>(`SELECT date(created_at) d, COUNT(*) n, COALESCE(SUM(cost),0) c
    FROM requests WHERE created_at >= date('now','-13 days') GROUP BY d`);
  const series = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10);
    const row = days.find((x) => x.d === d);
    return { d, n: row?.n ?? 0, c: row?.c ?? 0 };
  });
  const maxN = Math.max(1, ...series.map((s) => s.n));
  const maxC = Math.max(0.0001, ...series.map((s) => s.c));
  const recent = all<any>('SELECT id, user_name, furniture_name, status, cost, created_at FROM requests ORDER BY created_at DESC LIMIT 6');

  return (
    <>
      <AutoRefresh active={(t.active ?? 0) > 0} />
      <header><h1>Dashboard</h1><p className="muted">Activity across all user requests.</p></header>
      <div className="grid g4">
        <div className="card stat"><div className="k">Requests</div><div className="v">{t.total}</div><div className="s">{t.active ?? 0} in progress · {t.users} unique users</div></div>
        <div className="card stat"><div className="k">Success rate</div><div className="v">{rate === null ? '—' : `${rate}%`}</div><div className="s">{t.done ?? 0} done · {t.failed ?? 0} failed</div></div>
        <div className="card stat"><div className="k">Total spend</div><div className="v">{usd(t.spend)}</div><div className="s">Actual cost reported by OpenRouter</div></div>
        <div className="card stat"><div className="k">Avg cost / video</div><div className="v">{usd(avg)}</div><div className="s">Completed videos only</div></div>
      </div>
      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card"><h3>Requests · last 14 days</h3>
          <div className="chart" role="img" aria-label="Requests per day">{series.map((s) => (
            <div className="col" key={s.d} title={`${s.d}: ${s.n} requests`}><div className="bar" style={{ height: `${(s.n / maxN) * 100}%` }} /><div className="lbl">{s.d.slice(8)}</div></div>))}</div></div>
        <div className="card"><h3>Spend · last 14 days</h3>
          <div className="chart" role="img" aria-label="Spend per day">{series.map((s) => (
            <div className="col" key={s.d} title={`${s.d}: ${usd(s.c)}`}><div className="bar" style={{ height: `${(s.c / maxC) * 100}%`, background: 'var(--green)' }} /><div className="lbl">{s.d.slice(8)}</div></div>))}</div></div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <div className="row between"><h3>Recent requests</h3><Link href="/admin/requests" className="small">View all →</Link></div>
        {recent.length === 0 ? <div className="empty">No requests yet.</div> : (
          <div className="table-wrap"><table><thead><tr><th>User</th><th>Furniture</th><th>Status</th><th className="num">Cost</th><th>When</th></tr></thead><tbody>
            {recent.map((r) => (<tr key={r.id}><td><Link href={`/admin/requests/${r.id}`}>{r.user_name}</Link></td><td>{r.furniture_name}</td>
              <td><Badge status={r.status} /></td><td className="num">{usd(r.cost)}</td><td className="muted">{when(r.created_at)}</td></tr>))}
          </tbody></table></div>)}
      </div>
    </>
  );
}
