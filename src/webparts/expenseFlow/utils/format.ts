/** Money in the DefaultCurrency setting; dates in the user's locale. */
export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return currency + ' ' + amount.toFixed(2); // unknown currency code in settings
  }
}

export function formatDate(iso: string | undefined): string {
  if (!iso) { return ''; }
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString();
}

export function formatRelativeTime(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) { return ''; }
  const then = new Date(iso);
  if (isNaN(then.getTime())) { return ''; }
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60000);
  if (minutes < 1) { return 'just now'; }
  if (minutes < 60) { return minutes + ' min ago'; }
  const hours = Math.round(minutes / 60);
  if (hours < 24) { return hours + ' h ago'; }
  const days = Math.round(hours / 24);
  return days < 30 ? days + ' d ago' : then.toLocaleDateString();
}

export function initials(name: string): string {
  const parts = name.replace(/[^A-Za-z\u00C0-\u024F ]/g, ' ').split(/\s+/).filter((p) => p.length > 0);
  if (parts.length === 0) { return '?'; }
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

/** Date and time in the user's own locale. */
export function formatDateTime(iso: string | undefined): string {
  if (!iso) { return ''; }
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleString();
}
