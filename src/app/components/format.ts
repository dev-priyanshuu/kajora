export const usd = (n: number | null | undefined) => (n == null ? '—' : `$${n.toFixed(n < 1 ? 3 : 2)}`);
export const when = (s?: string | null) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export function secs(a?: string | null, b?: string | null) {
  if (!a || !b) return '—';
  const d = (new Date(b.replace(' ', 'T') + 'Z').getTime() - new Date(a.replace(' ', 'T') + 'Z').getTime()) / 1000;
  return d < 90 ? `${Math.round(d)}s` : `${Math.floor(d / 60)}m ${Math.round(d % 60)}s`;
}
