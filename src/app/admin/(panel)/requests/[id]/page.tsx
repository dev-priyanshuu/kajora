import Link from 'next/link';
import { notFound } from 'next/navigation';
import { get } from '@/lib/db';
import { advance } from '@/lib/worker';
import { Badge } from '../../../../components/Badge';
import { AutoRefresh } from '../../../../components/AutoRefresh';
import { usd, when, secs, roomSize } from '../../../../components/format';
import { RequestActions } from './RequestActions';

export const maxDuration = 300;

export default async function RequestDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await advance(id).catch(() => {});
  const r = await get<any>('SELECT * FROM requests WHERE id = ?', id);
  if (!r) notFound();
  const active = r.status === 'queued' || r.status === 'processing';

  return (
    <>
      <AutoRefresh active={active} />
      <header>
        <Link href="/admin/requests" className="small">← All requests</Link>
        <div className="row between" style={{ marginTop: 6 }}><h1>{r.user_name}</h1><Badge status={r.status} /></div>
        <p className="muted">{r.furniture_name} · {when(r.created_at)}</p>
      </header>
      {r.error && <div className="alert err"><strong>Error:</strong> {r.error}</div>}
      {active && <div className="alert warn">{r.stage}</div>}
      <div className="grid g2">
        <div className="card"><h3 style={{ marginBottom: 12 }}>Input video</h3><video src={r.input_url} controls playsInline preload="metadata" /></div>
        <div className="card"><h3 style={{ marginBottom: 12 }}>Output video</h3>{r.output_url ? <video src={r.output_url} controls playsInline preload="metadata" /> : <p className="muted">{r.status === 'done' ? 'File missing.' : 'Not generated yet.'}</p>}</div>
      </div>
      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card"><h3 style={{ marginBottom: 12 }}>Details</h3>
          <dl className="kv">
            <dt>Name</dt><dd>{r.user_name}</dd><dt>Phone</dt><dd>{r.phone}</dd>
            <dt>Furniture</dt><dd>{r.furniture_name}</dd><dt>Room size</dt><dd>{roomSize(r.room_length, r.room_width, r.room_unit)}</dd><dt>User note</dt><dd>{r.note || '—'}</dd>
            <dt>Model</dt><dd>{r.model ?? '—'}</dd><dt>Resolution</dt><dd>{r.resolution ?? '—'}</dd><dt>Duration</dt><dd>{r.duration ? `${r.duration}s` : '—'}</dd>
            <dt>Actual cost</dt><dd><strong>{usd(r.cost)}</strong></dd>
            <dt>Estimate</dt><dd>{r.est_low == null ? '—' : r.est_low === r.est_high ? usd(r.est_low) : `${usd(r.est_low)} – ${usd(r.est_high)}`}</dd>
            <dt>Time taken</dt><dd>{secs(r.started_at, r.completed_at)}</dd>
            <dt>Job id</dt><dd className="mono">{r.job_id ?? '—'}</dd><dt>IP</dt><dd className="mono">{r.ip ?? '—'}</dd>
          </dl></div>
        <div className="card"><h3 style={{ marginBottom: 12 }}>Prompt sent to the model</h3>
          {r.prompt ? <pre className="prompt">{r.prompt}</pre> : <p className="muted">Not submitted yet.</p>}</div>
      </div>
      <RequestActions id={r.id} status={r.status} />
    </>
  );
}
