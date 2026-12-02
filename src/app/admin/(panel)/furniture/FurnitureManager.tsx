'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { upload } from '@vercel/blob/client';

interface Img { id: number; url: string; hasCutout: boolean }
interface Item { id: number; name: string; description: string; prompt: string; active: boolean; uses: number; images: Img[] }
const MAX_IMAGES = 6;
const MAX_DIM = 1600;

interface NewPhoto { file: File; preview: string; cutout: Blob | null; state: 'processing' | 'ready' | 'failed' | 'skipped' }

/**
 * Removes the photo background in the browser (free, no server). The model then only ever sees the furniture on plain white,
 * so it cannot copy the showroom from the product photo into the customer's room video.
 */
async function makeCutout(file: File): Promise<Blob | null> {
  try {
    const { removeBackground } = await import('@imgly/background-removal');
    const out = await removeBackground(file, { model: 'isnet_quint8', output: { format: 'image/png' } });
    const bmp = await createImageBitmap(out);
    const scale = Math.min(1, MAX_DIM / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob | null>((res) => c.toBlob((b) => res(b), 'image/png'));
  } catch {
    return null;
  }
}

const up = (blob: Blob, name: string, type: string) =>
  upload(`furniture/${name}`, blob, { access: 'public', handleUploadUrl: '/api/upload', clientPayload: JSON.stringify({ kind: 'furniture' }), contentType: type }).then((r) => r.url);

async function jsonOrThrow(r: Response) {
  if (r.ok) return;
  throw new Error((await r.json().catch(() => ({}))).error || 'Save failed.');
}

export function FurnitureManager({ items }: { items: Item[] }) {
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const router = useRouter();

  async function remove(i: Item) {
    if (!confirm(`Delete "${i.name}"? Past requests keep their records.`)) return;
    await fetch(`/api/admin/furniture/${i.id}`, { method: 'DELETE' });
    router.refresh();
  }
  async function toggle(i: Item) {
    await fetch(`/api/admin/furniture/${i.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: i.name, description: i.description, prompt: i.prompt, active: !i.active }),
    });
    router.refresh();
  }

  return (
    <>
      <div style={{ marginBottom: 16 }}><button className="btn" onClick={() => setEditing('new')}>+ Add furniture</button></div>
      {editing && <Editor key={editing === 'new' ? 'new' : editing.id} item={editing === 'new' ? null : editing}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh(); }} />}
      <div className="card">
        {items.length === 0 ? <div className="empty">No furniture yet. Add your first item.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th></th><th>Name</th><th>Placement prompt</th><th className="num">Used</th><th>Status</th><th></th></tr></thead>
            <tbody>{items.map((i) => (
              <tr key={i.id}>
                <td><div className="stack">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="thumb" src={i.images[0]?.url} alt="" />
                  {i.images.length > 1 && <span className="count">{i.images.length}</span>}</div></td>
                <td><strong>{i.name}</strong>{i.description && <div className="small muted">{i.description}</div>}
                  <div className="small muted">{i.images.length} image{i.images.length === 1 ? '' : 's'}{i.images.every((x) => x.hasCutout) ? ' · background removed' : ''}</div></td>
                <td className="small" style={{ maxWidth: 280 }}>{i.prompt || <span className="muted">Default</span>}</td>
                <td className="num">{i.uses}</td>
                <td><span className={`badge ${i.active ? 'done' : 'queued'}`}>{i.active ? 'Active' : 'Hidden'}</span></td>
                <td><div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                  <button className="btn secondary sm" onClick={() => setEditing(i)}>Edit</button>
                  <button className="btn secondary sm" onClick={() => toggle(i)}>{i.active ? 'Hide' : 'Show'}</button>
                  <button className="btn danger sm" onClick={() => remove(i)}>Delete</button></div></td>
              </tr>))}</tbody>
          </table></div>)}
      </div>
    </>
  );
}

function Editor({ item, onClose, onSaved }: { item: Item | null; onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [photos, setPhotos] = useState<NewPhoto[]>([]);
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [useCutout, setUseCutout] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const kept = (item?.images ?? []).filter((i) => !removed.has(i.id));
  const total = kept.length + photos.length;
  const processing = photos.some((p) => p.state === 'processing');

  function patch(file: File, change: Partial<NewPhoto>) {
    setPhotos((cur) => cur.map((p) => (p.file === file ? { ...p, ...change } : p)));
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    const room = MAX_IMAGES - total;
    const picked = Array.from(list).filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type)).slice(0, Math.max(0, room));
    if (inputRef.current) inputRef.current.value = '';
    const fresh: NewPhoto[] = picked.map((file) => ({ file, preview: URL.createObjectURL(file), cutout: null, state: useCutout ? 'processing' : 'skipped' }));
    setPhotos((cur) => [...cur, ...fresh]);
    if (!useCutout) return;
    // One at a time: the cut-out model is heavy.
    for (const p of fresh) {
      queue.current = queue.current.then(async () => {
        const cutout = await makeCutout(p.file);
        patch(p.file, { cutout, state: cutout ? 'ready' : 'failed' });
      });
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    if (total === 0) return setError('Add at least one image.');
    if (processing) return setError('Please wait until the background removal has finished.');
    const fd = new FormData(e.currentTarget);
    try {
      const images: { url: string; cutoutUrl: string | null }[] = [];
      for (const [i, p] of photos.entries()) {
        setBusy(`Uploading photo ${i + 1} of ${photos.length}…`);
        const ext = p.file.type === 'image/png' ? 'png' : p.file.type === 'image/webp' ? 'webp' : 'jpg';
        const url = await up(p.file, `photo.${ext}`, p.file.type);
        const cutoutUrl = p.cutout ? await up(p.cutout, 'cutout.png', 'image/png') : null;
        images.push({ url, cutoutUrl });
      }
      setBusy('Saving…');
      const payload = {
        name: String(fd.get('name') ?? ''), description: String(fd.get('description') ?? ''), prompt: String(fd.get('prompt') ?? ''),
        active: fd.get('active') === 'on',
        ...(item ? { addImages: images, removeImageIds: [...removed] } : { images }),
      };
      await jsonOrThrow(await fetch(item ? `/api/admin/furniture/${item.id}` : '/api/admin/furniture', {
        method: item ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }));
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Save failed.');
      setBusy('');
    }
  }

  return (
    <form className="card" onSubmit={submit} style={{ marginBottom: 16 }}>
      <h3 style={{ marginBottom: 14 }}>{item ? 'Edit furniture' : 'Add furniture'}</h3>
      <div className="field"><label htmlFor="fn">Name</label><input id="fn" name="name" type="text" required defaultValue={item?.name} /></div>

      <div className="field">
        <label>Images <span className="muted">({total}/{MAX_IMAGES})</span></label>
        <div className="imgs">
          {kept.map((i) => (
            <div className="imgbox" key={`k${i.id}`}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={i.url} alt="" />
              {i.hasCutout && <span className="new" style={{ background: 'var(--green)' }}>cut-out</span>}
              <button type="button" aria-label="Remove image" onClick={() => setRemoved(new Set(removed).add(i.id))}>×</button></div>))}
          {photos.map((p) => (
            <div className="imgbox" key={p.preview}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p.preview} alt="" />
              <span className="new">{p.state === 'processing' ? 'processing…' : p.state === 'ready' ? 'cut-out ✓' : p.state === 'failed' ? 'no cut-out' : 'new'}</span>
              <button type="button" aria-label="Remove image" onClick={() => { URL.revokeObjectURL(p.preview); setPhotos(photos.filter((x) => x !== p)); }}>×</button></div>))}
          {total < MAX_IMAGES && (
            <button type="button" className="imgadd" onClick={() => inputRef.current?.click()}><span>+</span>Add images</button>)}
        </div>
        <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => addFiles(e.target.files)} />
        <label className="row" style={{ gap: 8, margin: '10px 0 0', fontWeight: 500 }}>
          <input type="checkbox" checked={useCutout} onChange={(e) => setUseCutout(e.target.checked)} /> Remove photo backgrounds (recommended)</label>
        <div className="hint">Upload several views of the same item. The first image is the cover. Backgrounds are removed in your browser so the model sees only the furniture on plain white and cannot copy the showroom into the customer&apos;s room. The first time, a ~40 MB cut-out model downloads; later photos are faster.</div>
        {item && photos.length === 0 && !useCutout && <div className="hint">Background removal applies to newly added photos only.</div>}
      </div>

      <div className="field"><label htmlFor="fd">Description <span className="muted">(shown to users)</span></label><input id="fd" name="description" type="text" defaultValue={item?.description} /></div>
      <div className="field"><label htmlFor="fp">Placement prompt</label>
        <textarea id="fp" name="prompt" defaultValue={item?.prompt} placeholder="Place the sofa against the back wall, facing the camera." />
        <div className="hint">Describes where this item goes. Leave empty to use a sensible default.</div></div>
      <div className="field"><label className="row" style={{ gap: 8, margin: 0 }}><input type="checkbox" name="active" defaultChecked={item ? item.active : true} /> Visible to users</label></div>
      {error && <div className="alert err">{error}</div>}
      <div className="row">
        <button className="btn" disabled={!!busy || processing}>{busy || (processing ? 'Removing backgrounds…' : 'Save')}</button>
        <button type="button" className="btn secondary" onClick={onClose} disabled={!!busy}>Cancel</button>
      </div>
    </form>
  );
}
