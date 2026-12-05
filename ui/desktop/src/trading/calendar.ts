import { useStoredState, makeId } from './storage';

export type Impact = 'high' | 'medium' | 'low';

export interface CalendarEvent {
  id: string;
  title: string;
  currency: string;
  impact: Impact;
  /** Official release time, ISO-8601 in UTC. */
  timeUtc: string;
  forecast: string;
  previous: string;
  actual: string;
  source: string;
  verified: boolean;
}

/** Official schedules agents must verify against (see news-calendar-protocol skill). */
export const OFFICIAL_SOURCES = [
  {
    name: 'FOMC calendar — Federal Reserve',
    url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
  },
  { name: 'CPI release schedule — BLS', url: 'https://www.bls.gov/schedule/news_release/cpi.htm' },
  {
    name: 'Employment Situation (NFP) — BLS',
    url: 'https://www.bls.gov/schedule/news_release/empsit.htm',
  },
  { name: 'PCE / Personal Income — BEA', url: 'https://www.bea.gov/news/schedule' },
  { name: '10Y real yield (DFII10) — FRED', url: 'https://fred.stlouisfed.org/series/DFII10' },
];

/** Templates for the high-impact releases that move gold. Users fill in the verified date/time. */
export const EVENT_TEMPLATES: Array<
  Pick<CalendarEvent, 'title' | 'currency' | 'impact' | 'source'>
> = [
  {
    title: 'FOMC rate decision & statement',
    currency: 'USD',
    impact: 'high',
    source: 'federalreserve.gov',
  },
  { title: 'FOMC press conference', currency: 'USD', impact: 'high', source: 'federalreserve.gov' },
  { title: 'US CPI (m/m, y/y)', currency: 'USD', impact: 'high', source: 'bls.gov' },
  {
    title: 'US Non-Farm Payrolls & unemployment',
    currency: 'USD',
    impact: 'high',
    source: 'bls.gov',
  },
  { title: 'US Core PCE price index', currency: 'USD', impact: 'high', source: 'bea.gov' },
  { title: 'US GDP (advance)', currency: 'USD', impact: 'medium', source: 'bea.gov' },
  { title: 'US Initial jobless claims', currency: 'USD', impact: 'medium', source: 'dol.gov' },
  { title: 'US ISM Manufacturing PMI', currency: 'USD', impact: 'medium', source: 'ismworld.org' },
];

export function newCalendarEvent(partial?: Partial<CalendarEvent>): CalendarEvent {
  const inOneDay = new Date(Date.now() + 24 * 3600_000);
  inOneDay.setUTCMinutes(30, 0, 0);
  return {
    id: makeId('EV'),
    title: '',
    currency: 'USD',
    impact: 'high',
    timeUtc: inOneDay.toISOString(),
    forecast: '',
    previous: '',
    actual: '',
    source: '',
    verified: false,
    ...partial,
  };
}

export function useCalendar() {
  return useStoredState<CalendarEvent[]>('calendar.v1', []);
}

export function upcoming(
  events: CalendarEvent[],
  now = Date.now(),
  horizonHours = 72
): CalendarEvent[] {
  return events
    .filter((e) => {
      const t = Date.parse(e.timeUtc);
      return t >= now - 2 * 3600_000 && t <= now + horizonHours * 3600_000;
    })
    .sort((a, b) => Date.parse(a.timeUtc) - Date.parse(b.timeUtc));
}

/** True when a high-impact event is within ±blackout minutes of now. */
export function inNewsBlackout(
  events: CalendarEvent[],
  blackoutMinutes: number,
  now = Date.now()
): CalendarEvent | null {
  return (
    events.find(
      (e) =>
        e.impact === 'high' && Math.abs(Date.parse(e.timeUtc) - now) <= blackoutMinutes * 60_000
    ) ?? null
  );
}
