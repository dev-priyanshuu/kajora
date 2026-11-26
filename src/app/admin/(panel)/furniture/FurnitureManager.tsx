'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

interface Img { id: number; url: string }
interface Item { id: number; name: string; description: string; prompt: string; active: boolean; uses: number; images: Img[] }
const MAX_IMAGES = 6;

export function FurnitureManager({ items }: { items: Item[] }) {
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const router = useRouter();

  async function remove(i: Item) {
    if (!confirm(`Delete "${i.name}"? Past requests keep their records.`)) return;
    await fetch(`/api/admin/furniture/${i.id}`, { method: 'DELETE' });
    router.refresh();
  }
  async function toggle(i: Item) {
    const fd = new FormData();
    fd.set('name', i.name); fd.set('description', i.description); fd.set('prompt', i.prompt); fd.set('active', String(!i.active));
    await fetch(`/api/admin/furniture/${i.id}`, { method: 'PATCH', body: fd });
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
                <td><div className="stack">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="thumb" src={i.images[0]!.url} alt="" />
                  {i.images.length > 1 && <span className="count">{i.images.length}</span>}</div></td>
                <td><strong>{i.name}</strong>{i.description && <div className="small muted">{i.description}</div>}
                  <div className="small muted">{i.images.length} image{i.images.length === 1 ? '' : 's'}</div></td>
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
  const [busy, setBusy] = useState(false);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  const previews = useMemo(() => newFiles.map((f) => URL.createObjectURL(f)), [newFiles]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const kept = (item?.images ?? []).filter((i) => !removed.has(i.id));
  const total = kept.length + newFiles.length;

  function addFiles(list: FileList | null) {
    if (!list) return;
    const picked = Array.from(list).filter((f) => f.type.startsWith('image/'));
    setNewFiles((cur) => [...cur, ...picked].slice(0, MAX_IMAGES - kept.length));
    if (inputRef.current) inputRef.current.value = '';
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    if (total === 0) return setError('Add at least one image.');
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    fd.set('active', String(fd.get('active') === 'on'));
    newFiles.forEach((f) => fd.append('images', f));
    removed.forEach((id) => fd.append('removeImage', String(id)));
    const r = await fetch(item ? `/api/admin/furniture/${item.id}` : '/api/admin/furniture', { method: item ? 'PATCH' : 'POST', body: fd });
    if (r.ok) return onSaved();
    setError((await r.json().catch(() => ({}))).error || 'Save failed.'); setBusy(false);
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
              <button type="button" aria-label="Remove image" onClick={() => setRemoved(new Set(removed).add(i.id))}>×</button></div>))}
          {newFiles.map((f, idx) => (
            <div className="imgbox" key={`n${idx}`}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={previews[idx]} alt="" /><span className="new">new</span>
              <button type="button" aria-label="Remove image" onClick={() => setNewFiles(newFiles.filter((_, j) => j !== idx))}>×</button></div>))}
          {total < MAX_IMAGES && (
            <button type="button" className="imgadd" onClick={() => inputRef.current?.click()}><span>+</span>Add images</button>)}
        </div>
        <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => addFiles(e.target.files)} />
        <div className="hint">Upload several views of the same item (front, side, angle). The first image is the cover. All are sent to the model so it matches the product more closely.</div>
      </div>

      <div className="field"><label htmlFor="fd">Description <span className="muted">(shown to users)</span></label><input id="fd" name="description" type="text" defaultValue={item?.description} /></div>
      <div className="field"><label htmlFor="fp">Placement prompt</label>
        <textarea id="fp" name="prompt" defaultValue={item?.prompt} placeholder="Place the sofa against the back wall, facing the camera." />
        <div className="hint">Describes where this item goes. Leave empty to use a sensible default. Clean product photos on a plain background work best.</div></div>
      <div className="field"><label className="row" style={{ gap: 8, margin: 0 }}><input type="checkbox" name="active" defaultChecked={item ? item.active : true} /> Visible to users</label></div>
      {error && <div className="alert err">{error}</div>}
      <div className="row"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="btn secondary" onClick={onClose}>Cancel</button></div>
    </form>
  );
}
