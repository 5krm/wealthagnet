import { useStoredState, makeId } from './storage';

export type JournalKind = 'idea' | 'trade' | 'wait' | 'error' | 'lesson' | 'report';

export interface JournalEntry {
  id: string;
  kind: JournalKind;
  createdAt: number;
  symbol: string;
  title: string;
  /** Decision first, per the reporting rules (e.g. «أنتظر إغلاق شمعة M5 فوق 2400»). */
  decision: string;
  evidence: string;
  objection: string;
  invalidation: string;
  resultR: number | null;
  planCompliant: boolean | null;
  tags: string[];
  sessionId?: string;
}

export const JOURNAL_KIND_META: Record<
  JournalKind,
  { label: string; labelAr: string; color: string }
> = {
  idea: { label: 'Idea', labelAr: 'فكرة', color: '#60a5fa' },
  trade: { label: 'Trade', labelAr: 'صفقة', color: '#f5c451' },
  wait: { label: 'Wait / skip', labelAr: 'انتظار', color: '#a1a1aa' },
  error: { label: 'Error', labelAr: 'خطأ', color: '#f87171' },
  lesson: { label: 'Lesson', labelAr: 'درس', color: '#34d399' },
  report: { label: 'Report', labelAr: 'تقرير', color: '#c084fc' },
};

export function newJournalEntry(kind: JournalKind, symbol: string): JournalEntry {
  const prefix = kind === 'trade' ? 'T' : kind === 'error' ? 'E' : kind === 'report' ? 'R' : 'I';
  return {
    id: makeId(prefix),
    kind,
    createdAt: Date.now(),
    symbol,
    title: '',
    decision: '',
    evidence: '',
    objection: '',
    invalidation: '',
    resultR: null,
    planCompliant: null,
    tags: [],
  };
}

export function useJournal() {
  return useStoredState<JournalEntry[]>('journal.v1', []);
}

export interface JournalStats {
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  totalR: number;
  avgR: number | null;
  compliant: number;
  violations: number;
}

export function journalStats(entries: JournalEntry[]): JournalStats {
  const trades = entries.filter((e) => e.kind === 'trade' && e.resultR !== null);
  const wins = trades.filter((t) => (t.resultR ?? 0) > 0).length;
  const losses = trades.filter((t) => (t.resultR ?? 0) < 0).length;
  const totalR = trades.reduce((s, t) => s + (t.resultR ?? 0), 0);
  return {
    trades: trades.length,
    wins,
    losses,
    winRate: wins + losses > 0 ? wins / (wins + losses) : null,
    totalR,
    avgR: trades.length > 0 ? totalR / trades.length : null,
    compliant: trades.filter((t) => t.planCompliant === true).length,
    violations: trades.filter((t) => t.planCompliant === false).length,
  };
}
