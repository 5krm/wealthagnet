/** Forex market sessions (UTC hours, ignoring DST shifts for display purposes). */
export interface MarketSession {
  id: string;
  name: string;
  nameAr: string;
  openUtc: number;
  closeUtc: number;
  color: string;
}

export const MARKET_SESSIONS: MarketSession[] = [
  { id: 'sydney', name: 'Sydney', nameAr: 'سيدني', openUtc: 21, closeUtc: 6, color: '#7c8cff' },
  { id: 'tokyo', name: 'Tokyo', nameAr: 'طوكيو', openUtc: 0, closeUtc: 9, color: '#38bdf8' },
  { id: 'london', name: 'London', nameAr: 'لندن', openUtc: 7, closeUtc: 16, color: '#f5c451' },
  {
    id: 'newyork',
    name: 'New York',
    nameAr: 'نيويورك',
    openUtc: 12,
    closeUtc: 21,
    color: '#34d399',
  },
];

export function isSessionOpen(session: MarketSession, date: Date): boolean {
  const h = date.getUTCHours() + date.getUTCMinutes() / 60;
  return session.openUtc < session.closeUtc
    ? h >= session.openUtc && h < session.closeUtc
    : h >= session.openUtc || h < session.closeUtc;
}

/** Gold/FX trade Sunday 22:00 UTC → Friday ~21:00 UTC (broker dependent). */
export function isFxWeekendClosed(date: Date): boolean {
  const day = date.getUTCDay();
  const h = date.getUTCHours();
  return day === 6 || (day === 5 && h >= 21) || (day === 0 && h < 22);
}

export function formatInZone(date: Date, timeZone: string, withSeconds = false): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: withSeconds ? '2-digit' : undefined,
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(11, withSeconds ? 19 : 16);
  }
}

export function formatServerTime(date: Date, utcOffsetHours: number, withSeconds = false): string {
  const shifted = new Date(date.getTime() + utcOffsetHours * 3600_000);
  return shifted.toISOString().slice(11, withSeconds ? 19 : 16);
}

/** Minutes until a session next opens (0 if open). */
export function minutesUntilOpen(session: MarketSession, date: Date): number {
  if (isSessionOpen(session, date)) return 0;
  const h = date.getUTCHours() + date.getUTCMinutes() / 60;
  let diff = session.openUtc - h;
  if (diff < 0) diff += 24;
  return Math.round(diff * 60);
}
