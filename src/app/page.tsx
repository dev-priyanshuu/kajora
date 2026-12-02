import Link from 'next/link';
import { all } from '@/lib/db';
import { loadSettings } from '@/lib/settings';
import { RequestFlow } from './components/RequestFlow';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const rows = await all<{ id: number; name: string; description: string }>(
    'SELECT id, name, description FROM furniture WHERE active = 1 ORDER BY name');
  const imgs = await all<{ furniture_id: number; url: string }>('SELECT furniture_id, url FROM furniture_images ORDER BY position, id');
  const items = rows.map((r) => ({ ...r, images: imgs.filter((i) => i.furniture_id === r.id).map((i) => i.url) })).filter((i) => i.images.length > 0);
  const { maxVideoSeconds } = await loadSettings();

  return (
    <>
      <div className="topbar"><div className="wrap">
        <div className="brand"><i /> Room Stager</div>
        <Link href="/admin" className="small muted">Admin</Link>
      </div></div>
      <main className="wrap" style={{ maxWidth: 1040, paddingBottom: 64 }}>
        <section className="hero">
          <h1>See new furniture in your own room</h1>
          <p>Upload a short video of your room, choose a piece, and get back a video with it placed in your space.</p>
          <div className="steps"><span>1 · Your details</span><span>2 · Pick furniture</span><span>3 · Upload video</span><span>4 · Get your result</span></div>
        </section>
        <RequestFlow furniture={items} maxSeconds={maxVideoSeconds} />
      </main>
    </>
  );
}
