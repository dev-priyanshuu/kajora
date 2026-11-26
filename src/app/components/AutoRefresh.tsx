'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Re-fetches the server component data every few seconds while `active` (jobs are running). */
export function AutoRefresh({ active, ms = 5000 }: { active: boolean; ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), ms);
    return () => clearInterval(t);
  }, [active, ms, router]);
  return null;
}
