/** Turns raw MCP tool results into something the dashboard can use. No Node imports. */

export interface ParsedToolResult {
  ok: boolean;
  data: unknown;
  text: string;
  error?: string;
}

export function parseLoose(text: string): unknown {
  if (!text) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    /* not JSON */
  }
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 2 && lines[0].includes(',')) {
    const headers = lines[0].split(',').map((h) => h.trim());
    return lines.slice(1).map((line) => {
      const cells = line.split(',');
      const row: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        const raw = (cells[i] ?? '').trim();
        const n = Number(raw);
        row[h || `col${i}`] = raw !== '' && !Number.isNaN(n) ? n : raw;
      });
      return row;
    });
  }
  return trimmed;
}

interface RawResult {
  content?: Array<{ type?: string; text?: string }>;
  structuredContent?: unknown;
  isError?: boolean;
}

export function parseToolResult(result: unknown): ParsedToolResult {
  const r = (result ?? {}) as RawResult;
  const text = (r.content ?? [])
    .map((c) => (c && c.type === 'text' && typeof c.text === 'string' ? c.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
  let data: unknown;
  const structured = r.structuredContent;
  if (structured && typeof structured === 'object' && Object.keys(structured).length > 0) {
    const keys = Object.keys(structured as Record<string, unknown>);
    data =
      keys.length === 1 && keys[0] === 'result'
        ? (structured as Record<string, unknown>).result
        : structured;
  } else {
    data = parseLoose(text);
  }
  if (r.isError) {
    return {
      ok: false,
      data,
      text,
      error: errorFromPayload(data) || text || 'The MT5 tool failed.',
    };
  }
  const appError = applicationError(data);
  if (appError) return { ok: false, data, text, error: appError };
  return { ok: true, data, text };
}

function errorFromPayload(data: unknown): string {
  if (typeof data === 'string') return data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '';
  const d = data as Record<string, unknown>;
  const e = d.error ?? d.message ?? d.detail ?? d.reason;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object') {
    const inner = e as Record<string, unknown>;
    const msg = inner.message ?? inner.detail ?? inner.code;
    if (msg !== undefined) return String(msg);
    return JSON.stringify(e);
  }
  return '';
}

/**
 * Detects envelopes such as `{ ok: false, error: "MT5 terminal not running" }` that some
 * servers return without setting `isError`.
 */
export function applicationError(data: unknown): string {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '';
  const d = data as Record<string, unknown>;
  if (d.ok === false || d.success === false)
    return errorFromPayload(d) || 'The MT5 tool reported a failure.';
  return '';
}
