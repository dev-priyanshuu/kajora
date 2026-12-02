import { all } from '@/lib/db';
import { FurnitureManager } from './FurnitureManager';

export default async function FurniturePage() {
  const rows = await all<any>(`SELECT f.id, f.name, f.description, f.prompt, f.active,
    (SELECT COUNT(*)::int FROM requests r WHERE r.furniture_id = f.id) uses FROM furniture f ORDER BY f.created_at DESC`);
  const imgs = await all<{ id: number; furniture_id: number; url: string; cutout_url: string | null }>(
    'SELECT id, furniture_id, url, cutout_url FROM furniture_images ORDER BY position, id');
  const items = rows.map((f) => ({
    id: f.id, name: f.name, description: f.description, prompt: f.prompt, active: !!f.active, uses: f.uses,
    images: imgs.filter((i) => i.furniture_id === f.id).map((i) => ({ id: i.id, url: i.url, hasCutout: !!i.cutout_url })),
  }));
  return (
    <>
      <header><h1>Furniture</h1><p className="muted">Items users can choose from. The placement prompt tells the model where and how to put it.</p></header>
      <FurnitureManager items={items} />
    </>
  );
}
