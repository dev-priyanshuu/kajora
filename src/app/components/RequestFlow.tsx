'use client';
import { useEffect, useRef, useState } from 'react';

interface Item { id: number; name: string; description: string; images: string[] }
interface Status { status: 'queued' | 'processing' | 'done' | 'failed'; stage: string; error: string | null; outputUrl: string | null }

const KEY = 'roomstager:request';

export function RequestFlow({ furniture }: { furniture: Item[] }) {
  const [requestId, setRequestId] = useState<string | null>(null);

  // Resume tracking after a refresh.
  useEffect(() => { try { setRequestId(localStorage.getItem(KEY)); } catch { /* ignore */ } }, []);

  const start = (id: string) => { setRequestId(id); try { localStorage.setItem(KEY, id); } catch { /* ignore */ } };
  const reset = () => { setRequestId(null); try { localStorage.removeItem(KEY); } catch { /* ignore */ } };

  return requestId ? <Tracker id={requestId} onReset={reset} /> : <Form furniture={furniture} onCreated={start} />;
}

function Form({ furniture, onCreated }: { furniture: Item[]; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const [shot, setShot] = useState(0);
  const chosen = furniture.find((f) => f.id === pick);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!pick) return setError('Please select a furniture item.');
    if (!file) return setError('Please choose a video of your room.');
    const fd = new FormData();
    fd.set('name', name); fd.set('phone', phone); fd.set('note', note); fd.set('furnitureId', String(pick)); fd.set('video', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/requests');
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setPct(Math.round((ev.loaded / ev.total) * 100));
    xhr.onerror = () => { setPct(null); setError('Network error. Please try again.'); };
    xhr.onload = () => {
      let body: any = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status === 200 && body.id) onCreated(body.id);
      else { setPct(null); setError(body.error || 'Something went wrong. Please try again.'); }
    };
    xhr.send(fd);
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
        <label>Video of your room</label>
        <div className={`drop${file ? ' has' : ''}`} onClick={() => inputRef.current?.click()} role="button" tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}>
          {file ? <><strong>{file.name}</strong><div className="small muted">{(file.size / 1048576).toFixed(1)} MB · click to change</div></>
            : <><strong>Click to choose a video</strong><div className="small muted">MP4, MOV or WebM · up to 100 MB · 15 seconds max works best</div></>}
        </div>
        <input ref={inputRef} type="file" accept="video/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>

      <div className="field"><label htmlFor="note">Where should it go? <span className="muted">(optional)</span></label>
        <textarea id="note" maxLength={500} placeholder="e.g. Against the back wall, facing the window" value={note} onChange={(e) => setNote(e.target.value)} /></div>

      {error && <div className="alert err" role="alert">{error}</div>}
      {busy && <div className="pbar" aria-label="Upload progress"><i style={{ width: `${pct}%` }} /></div>}
      <button className="btn block" disabled={busy || furniture.length === 0} style={{ marginTop: busy ? 12 : 0 }}>
        {busy ? (pct === 100 ? 'Starting…' : `Uploading ${pct}%`) : 'Create my video'}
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
