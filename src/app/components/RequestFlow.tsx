'use client';
import { useEffect, useRef, useState } from 'react';
import { upload } from '@vercel/blob/client';
import { MIN_PIXELS, isHevc, toH264, upscaleTarget } from './convertVideo';

interface Item { id: number; name: string; description: string; images: string[] }
interface Status { status: 'queued' | 'processing' | 'done' | 'failed'; stage: string; error: string | null; outputUrl: string | null; room: { length: number; width: number; unit: 'ft' | 'm' } | null }

const KEY = 'roomstager:request';

export function RequestFlow({ furniture, maxSeconds }: { furniture: Item[]; maxSeconds: number }) {
  const [requestId, setRequestId] = useState<string | null>(null);

  // Resume tracking after a refresh.
  useEffect(() => { try { setRequestId(localStorage.getItem(KEY)); } catch { /* ignore */ } }, []);

  const start = (id: string) => { setRequestId(id); try { localStorage.setItem(KEY, id); } catch { /* ignore */ } };
  const reset = () => { setRequestId(null); try { localStorage.removeItem(KEY); } catch { /* ignore */ } };

  return requestId ? <Tracker id={requestId} onReset={reset} /> : <Form furniture={furniture} maxSeconds={maxSeconds} onCreated={start} />;
}

type Meta = { duration: number; width: number; height: number };
const TYPES: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm' };

/** Reads duration and size in the browser (the server has no ffmpeg). */
function readMeta(file: File): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const done = (fn: () => void) => { URL.revokeObjectURL(url); fn(); };
    const timer = setTimeout(() => done(() => reject(new Error('Could not read this video. Please try an MP4 file.'))), 15000);
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => { clearTimeout(timer); done(() => resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight })); };
    v.onerror = () => { clearTimeout(timer); done(() => reject(new Error('Could not read this video. Please try an MP4 (H.264) file.'))); };
    v.src = url;
  });
}

function Form({ furniture, maxSeconds, onCreated }: { furniture: Item[]; maxSeconds: number; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [roomLength, setRoomLength] = useState('');
  const [roomWidth, setRoomWidth] = useState('');
  const [roomUnit, setRoomUnit] = useState<'ft' | 'm'>('ft');
  const [pick, setPick] = useState<number | null>(null);
  const [shot, setShot] = useState(0);
  const chosen = furniture.find((f) => f.id === pick);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  const [phase, setPhase] = useState<'idle' | 'checking' | 'converting' | 'upscaling' | 'uploading'>('idle');
  const inputRef = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!pick) return setError('Please select a furniture item.');
    if (!file) return setError('Please choose a video of your room.');
    setPct(0); setPhase('checking');
    try {
      let work = file;
      let meta: Meta | null = await readMeta(file).catch(() => null);
      if (meta && meta.duration > maxSeconds + 0.5) throw new Error(`Please upload a video of ${maxSeconds} seconds or less (yours is ${Math.round(meta.duration)}s).`);

      // iPhone (HEVC) videos, or any file this browser cannot read, are converted to a universal H.264 MP4 first.
      if (!meta || (await isHevc(file))) {
        setPhase('converting');
        work = await toH264(file, (p) => setPct(Math.round(p * 100)));
        meta = await readMeta(work).catch(() => null);
        if (!meta) throw new Error('Could not read this video after converting it. Please try another file.');
        setPct(0);
      }
      if (!(meta.duration > 0)) throw new Error('Could not read the video length. Please try another file.');
      if (meta.duration > maxSeconds + 0.5) throw new Error(`Please upload a video of ${maxSeconds} seconds or less (yours is ${Math.round(meta.duration)}s).`);
      // Low-resolution videos are enlarged first: the video model needs at least about 640×640 pixels.
      if (meta.width * meta.height < MIN_PIXELS) {
        const target = upscaleTarget(meta.width, meta.height);
        if (!target) throw new Error(`Your video is only ${meta.width}×${meta.height} pixels, which is too small to use even after enlarging. Please record a larger video and try again.`);
        setPhase('upscaling'); setPct(0);
        work = await toH264(work, (p) => setPct(Math.round(p * 100)), target);
        meta = await readMeta(work).catch(() => null);
        if (!meta) throw new Error('Could not read this video after enlarging it. Please try another file.');
        if (meta.width * meta.height < MIN_PIXELS) throw new Error('Could not enlarge this video enough. Please record a larger video and try again.');
        setPct(0);
      }

      setPhase('uploading');
      const ext = (work.name.split('.').pop() || 'mp4').toLowerCase();
      const blob = await upload(`videos/room.${TYPES[ext] ? ext : 'mp4'}`, work, {
        access: 'public', handleUploadUrl: '/api/upload', clientPayload: JSON.stringify({ kind: 'video' }),
        contentType: TYPES[ext] ?? (work.type || 'video/mp4'), onUploadProgress: (p) => setPct(Math.round(p.percentage)),
      });
      const r = await fetch('/api/requests', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, note, furnitureId: pick, roomLength: Number(roomLength), roomWidth: Number(roomWidth), roomUnit, videoUrl: blob.url, ...meta }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) throw new Error(j.error || 'Something went wrong. Please try again.');
      onCreated(j.id);
    } catch (err: any) {
      setPct(null); setPhase('idle');
      setError(err?.message || (typeof err === "string" ? err : "Something went wrong. Please try again."));
    }
  }

  const busy = pct !== null;
  return (
    <div className="split">
    <form className="card" onSubmit={submit}>
      <div className="grid g2">
        <div className="field"><label htmlFor="name">Your name</label>
          <input id="name" type="text" required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="phone">Phone number</label>
          <input id="phone" type="tel" required autoComplete="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
      </div>

      <div className="field">
        <label htmlFor="furniture">Choose furniture</label>
        {furniture.length === 0 ? <p className="muted small">No furniture is available yet. Please check back soon.</p> : (
          <select id="furniture" required value={pick ?? ''} onChange={(e) => { setPick(e.target.value ? Number(e.target.value) : null); setShot(0); }}>
            <option value="">Select a piece of furniture…</option>
            {furniture.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
      </div>

      <div className="field">
        <label htmlFor="roomLength">Room size</label>
        <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <input id="roomLength" type="number" required min="0.1" max="1000" step="any" inputMode="decimal" placeholder="Length" aria-label="Room length" value={roomLength} onChange={(e) => setRoomLength(e.target.value)} />
          <span className="muted">×</span>
          <input id="roomWidth" type="number" required min="0.1" max="1000" step="any" inputMode="decimal" placeholder="Width" aria-label="Room width" value={roomWidth} onChange={(e) => setRoomWidth(e.target.value)} />
          <select aria-label="Unit" value={roomUnit} onChange={(e) => setRoomUnit(e.target.value as 'ft' | 'm')} style={{ maxWidth: 90 }}>
            <option value="ft">ft</option><option value="m">m</option>
          </select>
        </div>
      </div>

      <div className="field">
        <label>Video of your room</label>
        <div className={`drop${file ? ' has' : ''}`} onClick={() => inputRef.current?.click()} role="button" tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}>
          {file ? <><strong>{file.name}</strong><div className="small muted">{(file.size / 1048576).toFixed(1)} MB · click to change</div></>
            : <><strong>Click to choose a video</strong><div className="small muted">MP4, MOV or WebM · up to 100 MB · {maxSeconds} seconds max</div></>}
        </div>
        <input ref={inputRef} type="file" accept="video/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>

      <div className="field"><label htmlFor="note">Where should it go? <span className="muted">(optional)</span></label>
        <textarea id="note" maxLength={500} placeholder="e.g. Against the back wall, facing the window" value={note} onChange={(e) => setNote(e.target.value)} /></div>

      {error && <div className="alert err" role="alert">{error}</div>}
      {busy && phase === 'upscaling' && <p className="muted small" style={{ marginBottom: 8 }}>Your video is low resolution, so we are enlarging it first. This can take up to a minute — please keep this page open. Enlarging cannot add detail, so the result may look softer than one made from a higher-quality recording.</p>}
      {busy && phase === 'converting' && <p className="muted small" style={{ marginBottom: 8 }}>Your phone saved this video in a format that needs converting first. This can take up to a minute — please keep this page open.</p>}
      {busy && <div className="pbar" aria-label="Progress"><i style={{ width: `${pct}%` }} /></div>}
      <button className="btn block" disabled={busy || furniture.length === 0} style={{ marginTop: busy ? 12 : 0 }}>
        {!busy ? 'Create my video'
          : phase === 'converting' ? `Converting your video… ${pct}%`
          : phase === 'upscaling' ? `Enlarging your video… ${pct}%`
          : phase === 'checking' ? 'Checking your video…'
          : pct === 100 ? 'Starting…' : `Uploading ${pct}%`}
      </button>
    </form>
      <aside className="card preview" aria-live="polite">
        {chosen ? (
          <>
            <h3 style={{ marginBottom: 10 }}>{chosen.name}</h3>
          <div className="gallery">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="main" src={chosen.images[Math.min(shot, chosen.images.length - 1)]} alt={`${chosen.name}, view ${shot + 1}`} />
            {chosen.images.length > 1 && (
              <div className="thumbs" role="tablist" aria-label="Furniture views">
                {chosen.images.map((u, i) => (
                  <button type="button" key={u} role="tab" aria-selected={i === shot} className={i === shot ? 'on' : ''} onClick={() => setShot(i)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={u} alt={`View ${i + 1}`} />
                  </button>
                ))}
              </div>
            )}
            {chosen.description && <p className="muted small" style={{ marginTop: 8 }}>{chosen.description}</p>}
            <p className="muted small">{chosen.images.length} photo{chosen.images.length === 1 ? '' : 's'} of this item will be used to place it in your room.</p>
          </div>
          </>
        ) : (
          <div className="empty" style={{ padding: '60px 0' }}>Choose a piece of furniture to preview all its photos here.</div>
        )}
      </aside>
    </div>
  );
}

function Tracker({ id, onReset }: { id: string; onReset: () => void }) {
  const [s, setS] = useState<Status | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await fetch(`/api/requests/${id}`, { cache: 'no-store' });
        if (r.status === 404) { setMissing(true); return; }
        const j: Status = await r.json();
        if (stop) return;
        setS(j);
        if (j.status === 'done' || j.status === 'failed') return;
      } catch { /* transient: keep polling */ }
      timer = setTimeout(tick, 4000);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [id]);

  if (missing) return <div className="card narrow"><p>We couldn't find that request.</p><button className="btn" style={{ marginTop: 14 }} onClick={onReset}>Start a new one</button></div>;
  if (!s) return <div className="card narrow"><p className="muted">Loading…</p></div>;

  if (s.status === 'done' && s.outputUrl) return (
    <div className="card narrow">
      <h2>Your video is ready</h2>
      <p className="muted small" style={{ margin: '4px 0 14px' }}>AI-generated previews can differ from the real product in size and detail.</p>
      <video src={s.outputUrl} controls playsInline autoPlay muted loop />
      {s.room && <p className="small" style={{ marginTop: 12 }}><strong>Room size:</strong> {s.room.length} × {s.room.width} {s.room.unit} ({+(s.room.length * s.room.width).toFixed(1)} {s.room.unit}²)</p>}
      <div className="row" style={{ marginTop: 16 }}>
        <a className="btn" href={s.outputUrl} download="my-room.mp4">Download video</a>
        <button className="btn secondary" onClick={onReset}>Try another</button>
      </div>
    </div>
  );

  if (s.status === 'failed') return (
    <div className="card narrow">
      <div className="alert err">{s.error}</div>
      <button className="btn" onClick={onReset}>Try again</button>
    </div>
  );

  return (
    <div className="card narrow" aria-live="polite">
      <h2>Creating your video…</h2>
      <div className="progress"><i /></div>
      <p><strong>{s.stage}</strong></p>
      <p className="muted small" style={{ marginTop: 8 }}>This usually takes a few minutes. You can keep this page open — if you close it, come back on this device and your result will still be here.</p>
    </div>
  );
}
