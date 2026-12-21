export const usd = (n: number | null | undefined) => (n == null ? '—' : `$${n.toFixed(n < 1 ? 3 : 2)}`);
export const when = (s?: string | null) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export function secs(a?: string | null, b?: string | null) {
  if (!a || !b) return '—';
  const d = (new Date(b).getTime() - new Date(a).getTime()) / 1000;
  if (!Number.isFinite(d)) return '—';
  return d < 90 ? `${Math.round(d)}s` : `${Math.floor(d / 60)}m ${Math.round(d % 60)}s`;
}

/** Room size as entered by the user (informational only; not used in generation). */
export function roomSize(l?: number | null, w?: number | null, unit?: string | null) {
  if (l == null || w == null) return '—';
  const u = unit === 'm' ? 'm' : 'ft';
  return `${l} × ${w} ${u} (${+(l * w).toFixed(1)} ${u}²)`;
}
