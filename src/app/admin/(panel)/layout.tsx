import Link from 'next/link';
import { requireAdminPage } from '@/lib/auth';
import { NavLinks, LogoutButton } from './Nav';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Admin · Room Stager' };

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdminPage();
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><i /> Room Stager</div>
        <NavLinks />
        <div className="spacer" />
        <div className="small muted" style={{ padding: '0 12px 6px', wordBreak: 'break-all' }}>{admin.email}</div>
        <Link href="/" className="nav small">View user page ↗</Link>
        <LogoutButton />
      </aside>
      <main className="main">
        {admin.is_default === 1 && (
          <div className="alert warn">You are using the default password. <Link href="/admin/settings">Change it in Settings</Link> before sharing this app.</div>
        )}
        {children}
      </main>
    </div>
  );
}
