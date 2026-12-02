export const usd = (n: number | null | undefined) => (n == null ? '—' : `$${n.toFixed(n < 1 ? 3 : 2)}`);
export const when = (s?: string | null) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export function secs(a?: string | null, b?: string | null) {
  if (!a || !b) return '—';
  const d = (new Date(b).getTime() - new Date(a).getTime()) / 1000;
  if (!Number.isFinite(d)) return '—';
  return d < 90 ? `${Math.round(d)}s` : `${Math.floor(d / 60)}m ${Math.round(d % 60)}s`;
}
