'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

const LINKS = [
  ['/admin/dashboard', 'Dashboard'], ['/admin/furniture', 'Furniture'], ['/admin/requests', 'Requests'],
  ['/admin/costing', 'Costing'], ['/admin/settings', 'Settings'],
] as const;

export function NavLinks() {
  const p = usePathname();
  return <>{LINKS.map(([href, label]) => (
    <Link key={href} href={href} className={`nav${p.startsWith(href) ? ' active' : ''}`}>{label}</Link>
  ))}</>;
}

export function LogoutButton() {
  const router = useRouter();
  return <button className="btn secondary sm" style={{ margin: '6px 8px 0' }} onClick={async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    router.replace('/admin/login'); router.refresh();
  }}>Sign out</button>;
}
