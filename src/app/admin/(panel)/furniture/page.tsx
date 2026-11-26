import { all } from '@/lib/db';
import { fileUrl } from '@/lib/files';
import { FurnitureManager } from './FurnitureManager';

export default function FurniturePage() {
  const items = all<any>(`SELECT f.*, (SELECT COUNT(*) FROM requests r WHERE r.furniture_id = f.id) uses FROM furniture f ORDER BY f.created_at DESC`)
    .map((f) => {
      const imgs = all<{ id: number; file: string }>('SELECT id, file FROM furniture_images WHERE furniture_id = ? ORDER BY position, id', f.id);
      const images = (imgs.length ? imgs : [{ id: 0, file: f.image_file }]).map((i) => ({ id: i.id, url: fileUrl('furniture', i.file)! }));
      return { id: f.id, name: f.name, description: f.description, prompt: f.prompt, active: !!f.active, uses: f.uses, images };
    });
  return (
    <>
      <header><h1>Furniture</h1><p className="muted">Items users can choose from. The placement prompt tells the model where and how to put it.</p></header>
      <FurnitureManager items={items} />
    </>
  );
}
