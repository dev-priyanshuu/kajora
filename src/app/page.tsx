import Link from 'next/link';
import { all } from '@/lib/db';
import { fileUrl } from '@/lib/files';
import { RequestFlow } from './components/RequestFlow';

export const dynamic = 'force-dynamic';

export default function Home() {
  const items = all<{ id: number; name: string; description: string; image_file: string }>(
    'SELECT id, name, description, image_file FROM furniture WHERE active = 1 ORDER BY name',
  ).map((r) => {
    const files = all<{ file: string }>('SELECT file FROM furniture_images WHERE furniture_id = ? ORDER BY position, id', r.id).map((x) => x.file);
    return { id: r.id, name: r.name, description: r.description, images: (files.length ? files : [r.image_file]).map((f) => fileUrl('furniture', f)!) };
  });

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
        <RequestFlow furniture={items} />
      </main>
    </>
  );
}
