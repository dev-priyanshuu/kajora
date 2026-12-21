import Link from 'next/link';
import { all } from '@/lib/db';
import { advanceActive } from '@/lib/worker';
import { Badge } from '../../../components/Badge';
import { AutoRefresh } from '../../../components/AutoRefresh';
import { usd, when, secs, roomSize } from '../../../components/format';

export const maxDuration = 300;

export default async function Requests({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const { status = '', q = '' } = await searchParams;
  await advanceActive(3);
  const where: string[] = []; const args: any[] = [];
  if (['queued', 'processing', 'done', 'failed'].includes(status)) { where.push('status = ?'); args.push(status); }
  if (q.trim()) { where.push('(user_name ILIKE ? OR phone ILIKE ? OR furniture_name ILIKE ?)'); const l = `%${q.trim()}%`; args.push(l, l, l); }
  const rows = await all<any>(`SELECT id, user_name, phone, furniture_name, room_length, room_width, room_unit, status, stage, cost, created_at, started_at, completed_at
    FROM requests ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT 200`, ...args);

  return (
    <>
      <AutoRefresh active={rows.some((r) => r.status === 'queued' || r.status === 'processing')} />
      <header><h1>Requests</h1><p className="muted">Every user request with its input, output and cost.</p></header>
      <form className="row" style={{ marginBottom: 16 }}>
        <input type="text" name="q" defaultValue={q} placeholder="Search name, phone, furniture" style={{ maxWidth: 280 }} />
        <select name="status" defaultValue={status} style={{ maxWidth: 160 }}>
          <option value="">All statuses</option><option value="queued">Queued</option><option value="processing">Processing</option>
          <option value="done">Done</option><option value="failed">Failed</option>
        </select>
        <button className="btn secondary">Filter</button>
      </form>
      <div className="card">
        {rows.length === 0 ? <div className="empty">No requests match.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>User</th><th>Phone</th><th>Furniture</th><th>Room size</th><th>Status</th><th>Took</th><th className="num">Cost</th><th>Submitted</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/admin/requests/${r.id}`}>{r.user_name}</Link></td><td>{r.phone}</td><td>{r.furniture_name}</td><td>{roomSize(r.room_length, r.room_width, r.room_unit)}</td>
                <td><Badge status={r.status} />{r.status === 'processing' && <div className="small muted">{r.stage}</div>}</td>
                <td>{secs(r.started_at, r.completed_at)}</td><td className="num">{usd(r.cost)}</td><td className="muted">{when(r.created_at)}</td>
              </tr>))}</tbody>
          </table></div>)}
      </div>
    </>
  );
}
