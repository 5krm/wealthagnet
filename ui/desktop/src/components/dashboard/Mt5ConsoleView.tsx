import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  PlugZap,
  Search,
  ShieldAlert,
  Terminal,
  XCircle,
} from 'lucide-react';
import { MainPanelLayout } from '../Layout/MainPanelLayout';
import { GhostButton, GoldButton, inputClass, Panel, Pill } from '../trading/ui';
import { Modal } from '../trading/Modal';
import { Mt5ConnectionPanel, PHASE_TONE } from '../trading/Mt5ConnectionPanel';
import { useMt5Link } from '../../trading/market/useMt5Link';
import { getMt5Api, isActionTool } from '../../trading/market/mt5Bridge';
import { newRequestId } from '../../trading/market/mt5Trading';
import type { Mt5CallResponse, Mt5ToolInfo } from '../../mt5/types';
import { cn } from '../../utils';

interface CallRecord {
  id: number;
  tool: string;
  args: Record<string, unknown>;
  at: number;
  response: Mt5CallResponse;
}

type Schema = Record<string, unknown>;

function skeletonFor(schema: Schema | undefined, root: Schema, depth = 0): unknown {
  if (!schema || depth > 3) return null;
  if (typeof schema.$ref === 'string' && schema.$ref.startsWith('#/')) {
    let node: unknown = root;
    for (const part of schema.$ref.slice(2).split('/'))
      node = (node as Record<string, unknown> | undefined)?.[part];
    return skeletonFor(node as Schema, root, depth + 1);
  }
  if ('default' in schema) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  const variants = (schema.anyOf ?? schema.oneOf) as Schema[] | undefined;
  if (Array.isArray(variants) && variants.length) {
    const nonNull = variants.find((v) => v.type !== 'null') ?? variants[0];
    return skeletonFor(nonNull, root, depth + 1);
  }
  switch (schema.type) {
    case 'string':
      return '';
    case 'number':
    case 'integer':
      return 0;
    case 'boolean':
      return false;
    case 'array':
      return [];
    case 'object': {
      const props = (schema.properties ?? {}) as Record<string, Schema>;
      const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
      const out: Record<string, unknown> = {};
      for (const key of required) out[key] = skeletonFor(props[key], root, depth + 1);
      return out;
    }
    default:
      return null;
  }
}

export function argsSkeleton(tool: Mt5ToolInfo): Record<string, unknown> {
  const root = tool.inputSchema ?? {};
  const out = skeletonFor({ ...root, type: 'object' }, root) as Record<string, unknown> | null;
  const args = out ?? {};
  if (tool.params.includes('request_id')) args.request_id = newRequestId();
  return args;
}

export default function Mt5ConsoleView() {
  const { available, state, status } = useMt5Link();
  const api = getMt5Api();
  const tools = useMemo(() => state?.tools ?? [], [state?.tools]);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [argsText, setArgsText] = useState('{}');
  const [argsError, setArgsError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [records, setRecords] = useState<CallRecord[]>([]);
  const [confirm, setConfirm] = useState<{ tool: string; args: Record<string, unknown> } | null>(
    null
  );
  const [connOpen, setConnOpen] = useState(false);

  const tool = tools.find((t) => t.name === selected) ?? null;
  const visible = tools.filter(
    (t) =>
      !filter ||
      t.name.toLowerCase().includes(filter.toLowerCase()) ||
      t.description.toLowerCase().includes(filter.toLowerCase())
  );

  useEffect(() => {
    if (!selected && tools.length)
      setSelected(tools.find((t) => t.name === 'mt5_status')?.name ?? tools[0].name);
  }, [tools, selected]);

  useEffect(() => {
    if (tool) {
      setArgsText(JSON.stringify(argsSkeleton(tool), null, 2));
      setArgsError(null);
    }
  }, [tool]);

  const run = async (name: string, args: Record<string, unknown>) => {
    if (!api) return;
    setRunning(true);
    try {
      const response = await api.call(name, args);
      setRecords((r) =>
        [{ id: Date.now(), tool: name, args, at: Date.now(), response }, ...r].slice(0, 20)
      );
    } finally {
      setRunning(false);
    }
  };

  const submit = () => {
    if (!tool) return;
    let args: Record<string, unknown>;
    try {
      const parsed = JSON.parse(argsText || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error('Arguments must be a JSON object');
      args = parsed as Record<string, unknown>;
    } catch (e) {
      setArgsError(e instanceof Error ? e.message : String(e));
      return;
    }
    setArgsError(null);
    if (isActionTool(tool.name)) setConfirm({ tool: tool.name, args });
    else void run(tool.name, args);
  };

  const phase = status?.phase ?? 'idle';

  return (
    <MainPanelLayout backgroundColor="bg-background-secondary">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto flex max-w-[1500px] flex-col gap-4 px-5 pb-8 pt-2">
          <header className="flex flex-wrap items-center gap-3">
            <Terminal className="h-6 w-6 text-gold-400" />
            <div className="mr-auto">
              <h1 className="text-lg font-semibold leading-tight">MT5 Console</h1>
              <p className="text-xs text-text-tertiary">
                Every tool of your MetaTrader 5 MCP server, called directly — no AI model involved.
              </p>
            </div>
            <Pill tone={PHASE_TONE[phase]} dot pulse={phase === 'ready'}>
              {phase}
            </Pill>
            {status?.serverName && (
              <span className="text-xs text-text-tertiary">
                {status.serverName} {status.serverVersion} · {tools.length} tools
              </span>
            )}
            <GhostButton onClick={() => setConnOpen(true)}>
              <PlugZap className="h-3.5 w-3.5" /> Connection
            </GhostButton>
          </header>

          {!available ? (
            <Panel title="Desktop only">
              <p className="text-xs text-text-secondary">
                The MT5 Console talks to the MetaTrader 5 MCP server through the desktop app. It is
                not available in the browser preview.
              </p>
            </Panel>
          ) : phase !== 'ready' ? (
            <Panel title="MetaTrader 5 is not connected">
              <div className="flex flex-col gap-2 text-xs">
                <p className="text-text-secondary">{status?.detail}</p>
                {status?.error && (
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-background-danger/10 p-2 font-mono text-[11px] text-text-danger">
                    {status.error}
                  </pre>
                )}
                <div className="flex gap-2">
                  <GoldButton onClick={() => setConnOpen(true)}>
                    Open connection settings
                  </GoldButton>
                  <GhostButton onClick={() => api && void api.connect()}>Retry</GhostButton>
                </div>
              </div>
            </Panel>
          ) : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <Panel title="Tools" className="xl:col-span-4">
                <div className="flex flex-col gap-2">
                  <div className="relative">
                    <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-text-tertiary" />
                    <input
                      className={cn(inputClass, 'pl-7')}
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      placeholder="Filter tools"
                    />
                  </div>
                  <div className="flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto">
                    {visible.map((t) => (
                      <button
                        key={t.name}
                        onClick={() => setSelected(t.name)}
                        className={cn(
                          'flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs',
                          t.name === selected
                            ? 'bg-gold-400/10 text-gold-400'
                            : 'text-text-primary hover:bg-background-tertiary'
                        )}
                      >
                        <span className="font-mono">{t.name}</span>
                        {isActionTool(t.name) && (
                          <ShieldAlert className="ml-auto h-3.5 w-3.5 text-text-warning" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </Panel>

              <div className="flex min-w-0 flex-col gap-4 xl:col-span-8">
                {tool && (
                  <Panel
                    title={<span className="font-mono">{tool.name}</span>}
                    subtitle={
                      isActionTool(tool.name)
                        ? 'Changes account state — confirmation required'
                        : 'Read-only'
                    }
                  >
                    <div className="flex flex-col gap-3 text-xs">
                      {tool.description && (
                        <p className="whitespace-pre-wrap text-text-secondary">
                          {tool.description}
                        </p>
                      )}
                      {tool.params.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {tool.params.map((p) => (
                            <Pill key={p} tone={tool.required.includes(p) ? 'gold' : 'neutral'}>
                              {p}
                              {tool.required.includes(p) ? ' *' : ''}
                            </Pill>
                          ))}
                        </div>
                      )}
                      <textarea
                        className={cn(inputClass, 'min-h-[140px] font-mono text-[12px]')}
                        value={argsText}
                        spellCheck={false}
                        onChange={(e) => setArgsText(e.target.value)}
                      />
                      {argsError && <div className="text-text-danger">{argsError}</div>}
                      <div className="flex items-center gap-2">
                        <GoldButton onClick={submit} disabled={running}>
                          {running ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          Run
                        </GoldButton>
                        <GhostButton
                          onClick={() => setArgsText(JSON.stringify(argsSkeleton(tool), null, 2))}
                        >
                          Reset arguments
                        </GhostButton>
                        <details className="ml-auto text-text-tertiary">
                          <summary className="cursor-pointer">Input schema</summary>
                          <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-background-secondary p-2 font-mono text-[11px]">
                            {JSON.stringify(tool.inputSchema, null, 2)}
                          </pre>
                        </details>
                      </div>
                    </div>
                  </Panel>
                )}

                <Panel title="Results" subtitle="Last 20 calls of this session">
                  {records.length === 0 ? (
                    <p className="text-xs text-text-tertiary">Run a tool to see its response.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {records.map((r) => (
                        <div
                          key={r.id}
                          className="rounded-xl border border-border-secondary p-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            {r.response.ok ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-text-success" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 text-text-danger" />
                            )}
                            <span className="font-mono font-semibold">{r.tool}</span>
                            <span className="text-text-tertiary">
                              {new Date(r.at).toLocaleTimeString()} · {r.response.durationMs} ms
                            </span>
                          </div>
                          {!r.response.ok && (
                            <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-text-danger">
                              {r.response.error}
                            </pre>
                          )}
                          <pre className="mt-1 max-h-72 overflow-auto rounded-lg bg-background-secondary p-2 font-mono text-[11px] text-text-secondary">
                            {typeof r.response.data === 'string'
                              ? r.response.data
                              : JSON.stringify(r.response.data, null, 2)}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        width="md"
        title={`Run ${confirm?.tool ?? ''}?`}
        subtitle="This tool can change your MetaTrader 5 account."
        footer={
          <div className="flex w-full justify-end gap-2">
            <GhostButton onClick={() => setConfirm(null)}>Cancel</GhostButton>
            <GoldButton
              onClick={() => {
                if (confirm) void run(confirm.tool, confirm.args);
                setConfirm(null);
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5" /> Run it
            </GoldButton>
          </div>
        }
      >
        <pre className="max-h-64 overflow-auto rounded-lg bg-background-secondary p-2 font-mono text-[11px] text-text-secondary">
          {JSON.stringify(confirm?.args ?? {}, null, 2)}
        </pre>
      </Modal>

      <Modal
        open={connOpen}
        onClose={() => setConnOpen(false)}
        width="xl"
        title="MetaTrader 5 connection"
        subtitle={status?.error ? `Last error: ${status.error.split('\n')[0]}` : status?.detail}
      >
        <Mt5ConnectionPanel onDone={() => setConnOpen(false)} />
      </Modal>
    </MainPanelLayout>
  );
}
