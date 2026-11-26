'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

interface ModelOption {
  id: string; name: string; resolutions: string[] | null; durations: string | null;
  perSecond: Record<string, { low: number; high: number }>;
}

const money = (n: number) => `$${n.toFixed(2)}`;
function range(m: ModelOption | undefined, res: string, secs = 1): string {
  const p = m?.perSecond[res];
  if (!p) return '';
  return p.low === p.high ? money(p.low * secs) : `${money(p.low * secs)}–${money(p.high * secs)}`;
}

interface Initial {
  model: string; resolution: string; publicBaseUrl?: string; generateAudio: boolean; acceptingRequests: boolean; removeBackground: boolean;
  hasApiKey: boolean; apiKeyMasked: string;
}

export function SettingsForm({ initial }: { initial: Initial }) {
  const router = useRouter();
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(initial.model);
  const [resolution, setResolution] = useState(initial.resolution);
  const [url, setUrl] = useState(initial.publicBaseUrl ?? '');
  const [audio, setAudio] = useState(initial.generateAudio);
  const [accepting, setAccepting] = useState(initial.acceptingRequests);
  const [cutout, setCutout] = useState(initial.removeBackground);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [models, setModels] = useState<ModelOption[]>([{ id: initial.model, name: initial.model, resolutions: null, durations: null, perSecond: {} }]);
  const [live, setLive] = useState(false);

  useEffect(() => {
    fetch('/api/admin/models').then((r) => r.json()).then((j) => { if (j.models?.length) { setModels(j.models); setLive(!!j.live); } }).catch(() => {});
  }, []);
  const current = models.find((m) => m.id === model);
  const resOptions = current?.resolutions?.length ? current.resolutions : ['480p', '720p', '1080p'];
  useEffect(() => { if (!resOptions.includes(resolution)) setResolution(resOptions.includes('720p') ? '720p' : resOptions[0]!); }, [model]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch('/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey, model, resolution, publicBaseUrl: url, generateAudio: audio, acceptingRequests: accepting, removeBackground: cutout }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? { ok: true, text: 'Settings saved.' } : { ok: false, text: j.error || 'Save failed.' });
    if (r.ok) { setApiKey(''); router.refresh(); }
  }
  async function removeKey() {
    if (!confirm('Remove the saved OpenRouter API key? Video generation will stop until a new key is set.')) return;
    await fetch('/api/admin/settings', { method: 'DELETE' }); router.refresh();
  }

  return (
    <form className="card" onSubmit={save}>
      <h3 style={{ marginBottom: 14 }}>OpenRouter &amp; generation</h3>
      <div className="field"><label htmlFor="k">OpenRouter API key</label>
        <input id="k" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={initial.hasApiKey ? `Saved: ${initial.apiKeyMasked}` : 'sk-or-…'} />
        <div className="hint">{initial.hasApiKey ? 'A key is saved (encrypted at rest). Enter a new one to replace it.' : 'No key saved yet. Video generation will not work until you add one.'}
          {initial.hasApiKey && <> · <a href="#" onClick={(e) => { e.preventDefault(); void removeKey(); }}>Remove key</a></>}</div></div>
      <div className="field"><label htmlFor="u">Public base URL</label>
        <input id="u" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-tunnel.ngrok-free.app" />
        <div className="hint">Must be reachable from the internet: OpenRouter downloads each room video from here. Run ngrok or cloudflared pointing at this app.</div></div>
      <div className="grid g2">
        <div className="field"><label htmlFor="m">Model</label>
          <select id="m" value={model} onChange={(e) => setModel(e.target.value)}>
            {models.some((m) => m.id === model) ? null : <option value={model}>{model}</option>}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}{range(m, resolution) ? ` · ${range(m, resolution)}/s` : ''}{m.durations ? ` · ${m.durations}` : ''}
              </option>
            ))}
          </select>
          <div className="hint">{live
            ? `Live OpenRouter pricing at ${resolution}, per second of output video (estimate). A 7s clip ≈ ${range(current, resolution, 7) || '—'}.`
            : 'Could not load live pricing from OpenRouter; showing the built-in model list.'}</div></div>
        <div className="field"><label htmlFor="r">Resolution</label>
          <select id="r" value={resolution} onChange={(e) => setResolution(e.target.value)}>{resOptions.map((r) => <option key={r}>{r}</option>)}</select>
          <div className="hint">Higher resolution costs more.</div></div>
      </div>
      <div className="field"><label className="row" style={{ gap: 8, margin: 0 }}><input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} /> Generate audio (costs more)</label></div>
      <div className="field"><label className="row" style={{ gap: 8, margin: 0 }}><input type="checkbox" checked={cutout} onChange={(e) => setCutout(e.target.checked)} /> Remove background from furniture photos (recommended)</label>
        <div className="hint">Sends only the furniture, on plain white, so the model cannot copy the showroom from your product photos into the customer&apos;s room. Needs macOS; elsewhere the original photos are used.</div></div>
      <div className="field"><label className="row" style={{ gap: 8, margin: 0 }}><input type="checkbox" checked={accepting} onChange={(e) => setAccepting(e.target.checked)} /> Accept new user requests</label>
        <div className="hint">Turn off to pause the public form and stop new spend.</div></div>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div>}
      <button className="btn">Save settings</button>
    </form>
  );
}

export function PasswordForm({ email }: { email: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [newEmail, setNewEmail] = useState(email);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch('/api/admin/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current, next, email: newEmail }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? { ok: true, text: 'Account updated.' } : { ok: false, text: j.error || 'Update failed.' });
    if (r.ok) { setCurrent(''); setNext(''); router.refresh(); }
  }
  return (
    <form className="card" onSubmit={save}>
      <h3 style={{ marginBottom: 14 }}>Admin account</h3>
      <div className="field"><label htmlFor="e">Email</label><input id="e" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} autoComplete="username" /></div>
      <div className="field"><label htmlFor="c">Current password</label><input id="c" type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" /></div>
      <div className="field"><label htmlFor="n">New password</label><input id="n" type="password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        <div className="hint">At least 8 characters.</div></div>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</div>}
      <button className="btn">Update account</button>
    </form>
  );
}
