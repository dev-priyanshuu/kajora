import { all, get } from '@/lib/db';
import { usd } from '../../../components/format';

function Table({ title, rows, first }: { title: string; rows: any[]; first: string }) {
  return (
    <div className="card"><h3 style={{ marginBottom: 12 }}>{title}</h3>
      {rows.length === 0 ? <div className="empty">No data yet.</div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>{first}</th><th className="num">Requests</th><th className="num">Completed</th><th className="num">Spend</th><th className="num">Avg / video</th></tr></thead>
          <tbody>{rows.map((r, i) => (<tr key={i}><td>{r.label}{r.sub && <div className="small muted">{r.sub}</div>}</td><td className="num">{r.n}</td><td className="num">{r.done}</td>
            <td className="num"><strong>{usd(r.spend)}</strong></td><td className="num">{usd(r.done ? r.spend / r.done : null)}</td></tr>))}</tbody>
        </table></div>)}
    </div>
  );
}

export default async function Costing() {
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const t = (await get<any>(`SELECT COALESCE(SUM(cost),0)::float8 spend,
    COALESCE(SUM(cost) FILTER (WHERE created_at >= ?),0)::float8 AS month,
    COALESCE(SUM(cost) FILTER (WHERE created_at >= ?),0)::float8 AS today FROM requests`, month, today))!;
  const col = `COUNT(*)::int n, COUNT(*) FILTER (WHERE status = 'done')::int done, COALESCE(SUM(cost),0)::float8 spend`;
  const byUser = await all(`SELECT user_name label, phone sub, ${col} FROM requests GROUP BY phone, user_name ORDER BY spend DESC, n DESC LIMIT 100`);
  const byFurn = await all(`SELECT furniture_name label, NULL::text sub, ${col} FROM requests GROUP BY furniture_name ORDER BY spend DESC, n DESC`);
  const byDay = await all(`SELECT left(created_at, 10) label, NULL::text sub, ${col} FROM requests GROUP BY left(created_at, 10) ORDER BY label DESC LIMIT 30`);
  const noCost = (await get<{ n: number }>(`SELECT COUNT(*)::int n FROM requests WHERE status = 'done' AND cost IS NULL`))!.n;

  return (
    <>
      <header><h1>Costing</h1><p className="muted">Actual charges reported by OpenRouter, grouped by user, furniture and day.</p></header>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card stat"><div className="k">Total spend</div><div className="v">{usd(t.spend)}</div></div>
        <div className="card stat"><div className="k">This month</div><div className="v">{usd(t.month)}</div></div>
        <div className="card stat"><div className="k">Today (UTC)</div><div className="v">{usd(t.today)}</div></div>
      </div>
      {noCost > 0 && <div className="alert warn">{noCost} completed request(s) have no cost reported by OpenRouter, so they are counted as $0 here. Check your OpenRouter activity page.</div>}
      <div className="grid" style={{ gap: 16 }}>
        <Table title="Cost per user" first="User" rows={byUser} />
        <Table title="Cost per furniture" first="Furniture" rows={byFurn} />
        <Table title="Cost per day" first="Date (UTC)" rows={byDay} />
      </div>
    </>
  );
}
