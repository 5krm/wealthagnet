import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  FolderOpen,
  FolderSearch,
  Gauge,
  Loader2,
  MemoryStick,
  Play,
  RefreshCw,
  Search,
  Square,
  Wrench,
  Zap,
} from 'lucide-react';
import { MainPanelLayout } from '../Layout/MainPanelLayout';
import { Field, GhostButton, GoldButton, inputClass, Panel, Pill, StatCard } from '../trading/ui';
import { cn } from '../../utils';
import { isBrowserPreview } from '../../trading/branding';
import { useModelAndProvider } from '../ModelAndProviderContext';
import { registerLocalProvider } from '../../localAi/provider';
import { PREVIEW_LOCAL_AI_STATE, PREVIEW_MODELS } from '../../localAi/preview';
import type {
  LocalAiBackend,
  LocalAiSettings,
  LocalAiState,
  LocalAiStatus,
  LocalModel,
} from '../../localAi/types';

export function formatBytes(bytes: number): string {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Rough RAM/VRAM need: weights + KV cache estimate + runtime overhead. */
export function estimateMemory(model: LocalModel, contextSize: number): number {
  const kvPerToken = model.parameterCount
    ? Math.min(256 * 1024, model.parameterCount / 60)
    : 96 * 1024;
  return model.sizeBytes * 1.05 + contextSize * kvPerToken * 0.5 + 400 * 1024 * 1024;
}

const PHASE_LABEL: Record<LocalAiStatus['phase'], string> = {
  stopped: 'Stopped · متوقف',
  starting: 'Starting · يبدأ',
  loading: 'Loading model · تحميل النموذج',
  ready: 'Running · يعمل',
  stopping: 'Stopping · يتوقف',
  error: 'Error · خطأ',
};

const PHASE_TONE: Record<
  LocalAiStatus['phase'],
  'neutral' | 'info' | 'success' | 'danger' | 'warning' | 'gold'
> = {
  stopped: 'neutral',
  starting: 'info',
  loading: 'info',
  ready: 'success',
  stopping: 'warning',
  error: 'danger',
};

const CONTEXT_PRESETS = [4096, 8192, 16384, 32768, 65536];

export default function LocalAiView() {
  const api = typeof window !== 'undefined' ? window.electron?.localAi : undefined;
  const preview = isBrowserPreview() || !api;
  const { changeModel } = useModelAndProvider();

  const [state, setState] = useState<LocalAiState | null>(preview ? PREVIEW_LOCAL_AI_STATE : null);
  const [models, setModels] = useState<LocalModel[]>(preview ? PREVIEW_MODELS : []);
  const [scanning, setScanning] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>(
    preview ? PREVIEW_LOCAL_AI_STATE.settings.lastModelPath : ''
  );
  const [logs, setLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [providerMsg, setProviderMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const registeredFor = useRef<string>('');

  const settings = state?.settings;
  const status = state?.status ?? { phase: 'stopped' as const };
  const runtime = state?.runtime;

  const rescan = useCallback(async () => {
    if (preview || !api) return;
    setScanning(true);
    try {
      setModels(await api.scan());
    } finally {
      setScanning(false);
    }
  }, [api, preview]);

  // initial load + live status/log subscriptions
  useEffect(() => {
    if (preview || !api) return;
    let alive = true;
    void api.getState().then((s) => {
      if (!alive) return;
      setState(s);
      setSelected(s.status.modelPath || s.settings.lastModelPath || '');
    });
    void api.getLogs().then((l) => alive && setLogs(l));
    const offStatus = api.onStatus((st) =>
      setState((prev) => (prev ? { ...prev, status: st } : prev))
    );
    const offLog = api.onLog((lines) => setLogs((prev) => [...prev, ...lines].slice(-400)));
    return () => {
      alive = false;
      offStatus();
      offLog();
    };
  }, [api, preview]);

  useEffect(() => {
    if (settings?.modelsDir) void rescan();
  }, [settings?.modelsDir, rescan]);

  // register the running server as the agents' model provider
  useEffect(() => {
    if (preview || !api || status.phase !== 'ready' || !status.modelAlias) return;
    const key = `${status.baseUrl}|${status.modelAlias}`;
    if (registeredFor.current === key) return;
    registeredFor.current = key;
    void (async () => {
      try {
        const conn = await api.connection();
        if (!conn) return;
        const providerId = await registerLocalProvider(conn);
        if (settings?.makeDefault) {
          await changeModel(null, {
            name: conn.model,
            provider: providerId,
            subtext: 'WealthAgent Local',
          });
        }
        setProviderMsg({
          ok: true,
          text: settings?.makeDefault
            ? `Agents now use ${conn.model} · الوكلاء يستخدمون هذا النموذج الآن`
            : `Provider "WealthAgent Local" is ready · المزود جاهز`,
        });
      } catch (e) {
        registeredFor.current = '';
        setProviderMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, [
    api,
    preview,
    status.phase,
    status.baseUrl,
    status.modelAlias,
    settings?.makeDefault,
    changeModel,
  ]);

  const save = useCallback(
    async (patch: Partial<LocalAiSettings>) => {
      if (preview || !api) {
        setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev));
        return;
      }
      setState(await api.saveSettings(patch));
    },
    [api, preview]
  );

  const chooseDir = async () => {
    if (preview || !api) return;
    setState(await api.chooseModelsDir());
  };

  const start = async (modelPath: string) => {
    setSelected(modelPath);
    setProviderMsg(null);
    if (preview || !api) {
      const m = models.find((x) => x.path === modelPath);
      setState((prev) =>
        prev
          ? {
              ...prev,
              status: {
                phase: 'ready',
                modelPath,
                modelAlias: m?.alias,
                port: 39281,
                baseUrl: 'http://127.0.0.1:39281',
                backendUsed: 'gpu',
                startedAt: Date.now(),
                readyAt: Date.now(),
              },
            }
          : prev
      );
      return;
    }
    setLogs([]);
    setState(await api.start(modelPath));
  };

  const stop = async () => {
    if (preview || !api) {
      setState((prev) => (prev ? { ...prev, status: { phase: 'stopped' } } : prev));
      return;
    }
    registeredFor.current = '';
    setState(await api.stop());
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? models.filter((m) =>
          `${m.displayName} ${m.fileName} ${m.architecture ?? ''}`.toLowerCase().includes(q)
        )
      : models;
  }, [models, query]);

  const selectedModel = models.find((m) => m.path === selected);
  const running =
    status.phase === 'ready' || status.phase === 'starting' || status.phase === 'loading';
  const busy =
    status.phase === 'starting' || status.phase === 'loading' || status.phase === 'stopping';
  const memNeed =
    selectedModel && settings ? estimateMemory(selectedModel, settings.contextSize) : 0;
  const memWarn = runtime && memNeed > runtime.totalMemBytes * 0.9;
  const noBinary =
    runtime && !runtime.bundled.gpu && !runtime.bundled.cpu && !settings?.customServerPath;

  return (
    <MainPanelLayout backgroundColor="bg-background-secondary">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-5 pb-8 pt-2">
          <header className="flex flex-wrap items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-400/10">
              <Cpu className="h-5 w-5 text-gold-400" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-lg font-semibold">Local AI · الذكاء المحلي</h1>
              <p className="text-xs text-text-tertiary">
                Built-in llama.cpp engine. Your models run on this computer: private, offline, no
                API costs. · محرك llama.cpp مدمج يشغّل نماذجك على جهازك بخصوصية تامة وبدون إنترنت.
              </p>
            </div>
            <Pill tone={PHASE_TONE[status.phase]} dot pulse={busy || status.phase === 'ready'}>
              {PHASE_LABEL[status.phase]}
            </Pill>
          </header>

          {noBinary && (
            <div className="flex items-start gap-2 rounded-xl border border-border-warning/40 bg-background-warning/10 px-3 py-2 text-xs text-text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <span>
                The llama.cpp engine is not bundled in this build. Choose a llama-server executable
                under Advanced. · المحرك غير مضمّن في هذه النسخة؛ اختر ملف llama-server من الإعدادات
                المتقدمة.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Running model · النموذج"
              value={status.phase === 'ready' ? (status.modelAlias ?? '—') : '—'}
              hint={status.baseUrl ? `${status.baseUrl}/v1` : 'Not running · غير مشغّل'}
              tone={status.phase === 'ready' ? 'gold' : 'neutral'}
              icon={Zap}
            />
            <StatCard
              label="Engine · المحرك"
              value={
                status.backendUsed
                  ? status.backendUsed === 'gpu'
                    ? 'GPU (Vulkan)'
                    : status.backendUsed === 'cpu'
                      ? 'CPU'
                      : 'Custom'
                  : runtime?.bundled.gpu
                    ? 'GPU + CPU'
                    : runtime?.bundled.cpu
                      ? 'CPU'
                      : '—'
              }
              hint={runtime?.version ? `llama.cpp ${runtime.version}` : undefined}
              icon={Gauge}
            />
            <StatCard
              label="Memory · الذاكرة"
              value={runtime ? formatBytes(runtime.totalMemBytes) : '—'}
              hint={
                runtime
                  ? `${formatBytes(runtime.freeMemBytes)} free · ${runtime.cpuCount} CPU threads`
                  : undefined
              }
              icon={MemoryStick}
            />
            <StatCard
              label="Models found · النماذج"
              value={models.length}
              hint={settings?.modelsDir ? 'GGUF in chosen folder' : 'Choose a folder · اختر مجلداً'}
              icon={FolderSearch}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* ---------------------------------------------------------- folder + models */}
            <div className="flex flex-col gap-4 xl:col-span-8">
              <Panel
                title="1 · Models folder · مجلد النماذج"
                subtitle="Folder with .gguf files: LM Studio, Hugging Face cache, or any folder"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className={cn(
                      'min-w-0 flex-1 truncate rounded-lg border border-border-secondary bg-background-secondary px-2.5 py-1.5 font-mono text-xs',
                      !settings?.modelsDir && 'text-text-tertiary'
                    )}
                    title={settings?.modelsDir}
                    data-testid="local-ai-dir"
                  >
                    {settings?.modelsDir || 'No folder selected · لم يتم اختيار مجلد'}
                  </div>
                  <GoldButton onClick={chooseDir} data-testid="local-ai-choose-dir">
                    <FolderOpen className="h-3.5 w-3.5" />
                    Choose folder · اختر المجلد
                  </GoldButton>
                  <GhostButton onClick={rescan} disabled={!settings?.modelsDir || scanning}>
                    <RefreshCw className={cn('h-3.5 w-3.5', scanning && 'animate-spin')} />
                    Rescan
                  </GhostButton>
                  <GhostButton
                    onClick={() => api?.openModelsDir()}
                    disabled={!settings?.modelsDir || preview}
                  >
                    <FolderSearch className="h-3.5 w-3.5" />
                    Open
                  </GhostButton>
                </div>
              </Panel>

              <Panel
                title="2 · Choose a model · اختر النموذج"
                subtitle={`${filtered.length} of ${models.length} models`}
                actions={
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-tertiary" />
                    <input
                      className={cn(inputClass, 'w-48 pl-7 text-xs')}
                      placeholder="Search · بحث"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                }
              >
                {!settings?.modelsDir ? (
                  <EmptyState
                    title="Pick the folder where your models live"
                    titleAr="اختر المجلد الذي يحتوي نماذجك"
                    body="Download any GGUF model (for example Qwen3-8B-Instruct-Q4_K_M.gguf) into a folder, then choose it above."
                  />
                ) : scanning && !models.length ? (
                  <div className="flex items-center gap-2 py-8 text-xs text-text-secondary">
                    <Loader2 className="h-4 w-4 animate-spin" /> Scanning… · جارٍ البحث
                  </div>
                ) : !models.length ? (
                  <EmptyState
                    title="No .gguf models in this folder"
                    titleAr="لا توجد نماذج .gguf في هذا المجلد"
                    body="Subfolders are searched up to 6 levels deep. Split models need all parts (-00001-of-0000N)."
                  />
                ) : (
                  <ul
                    className="flex flex-col divide-y divide-border-primary"
                    data-testid="local-ai-models"
                  >
                    {filtered.map((m) => {
                      const isRunning =
                        status.modelPath === m.path &&
                        status.phase !== 'stopped' &&
                        status.phase !== 'error';
                      const isSel = selected === m.path;
                      return (
                        <li
                          key={m.path}
                          className={cn(
                            'flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-background-secondary',
                            isSel && 'bg-gold-400/5 ring-1 ring-gold-400/30'
                          )}
                          onClick={() => setSelected(m.path)}
                        >
                          <div
                            className={cn(
                              'h-3.5 w-3.5 flex-shrink-0 rounded-full border',
                              isSel ? 'border-gold-400 bg-gold-400' : 'border-border-secondary'
                            )}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium">{m.displayName}</span>
                              {isRunning && (
                                <Pill tone={PHASE_TONE[status.phase]} dot pulse>
                                  {status.phase === 'ready' ? 'running' : 'loading'}
                                </Pill>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-text-tertiary">
                              <span className="truncate font-mono" title={m.path}>
                                {m.fileName}
                                {m.parts > 1 ? ` (+${m.parts - 1} parts)` : ''}
                              </span>
                              {m.architecture && <span>{m.architecture}</span>}
                              {m.sizeLabel && <span>{m.sizeLabel}</span>}
                              {m.contextLength && (
                                <span>ctx {Math.round(m.contextLength / 1024)}K</span>
                              )}
                            </div>
                          </div>
                          <div className="hidden flex-shrink-0 items-center gap-1.5 md:flex">
                            {m.quant && <Pill>{m.quant}</Pill>}
                            {m.supportsTools && (
                              <Pill tone="success">
                                <Wrench className="h-3 w-3" /> tools
                              </Pill>
                            )}
                            {m.projectorPath && <Pill tone="info">vision</Pill>}
                            {m.error && (
                              <Pill tone="danger">
                                <span title={m.error}>!</span>
                              </Pill>
                            )}
                          </div>
                          <span className="w-16 flex-shrink-0 text-right font-mono text-xs text-text-secondary">
                            {formatBytes(m.sizeBytes)}
                          </span>
                          <GhostButton
                            onClick={(e) => {
                              e.stopPropagation();
                              void (isRunning ? stop() : start(m.path));
                            }}
                            disabled={busy && !isRunning}
                            className="flex-shrink-0"
                          >
                            {isRunning ? (
                              <Square className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                            {isRunning ? 'Stop' : 'Run'}
                          </GhostButton>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            </div>

            {/* ---------------------------------------------------------- run panel */}
            <div className="flex flex-col gap-4 xl:col-span-4">
              <Panel title="3 · Run · التشغيل">
                <div className="flex flex-col gap-3">
                  <div className="rounded-lg border border-border-secondary bg-background-secondary px-3 py-2">
                    <div className="text-[11px] text-text-tertiary">Selected · المختار</div>
                    <div className="truncate text-sm font-medium">
                      {selectedModel?.displayName ?? 'None · لا يوجد'}
                    </div>
                    {selectedModel && (
                      <div className="mt-1 text-[11px] text-text-tertiary">
                        Needs ≈ {formatBytes(memNeed)} memory · يحتاج تقريباً
                      </div>
                    )}
                  </div>

                  {memWarn && (
                    <div className="flex items-start gap-2 rounded-lg border border-border-warning/40 bg-background-warning/10 px-2.5 py-2 text-[11px] text-text-warning">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                      This model may not fit in memory. Pick a smaller quant (Q4_K_M) or lower the
                      context. · قد لا يتسع النموذج في الذاكرة.
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Processor · المعالج">
                      <select
                        className={inputClass}
                        value={settings?.backend ?? 'auto'}
                        onChange={(e) => void save({ backend: e.target.value as LocalAiBackend })}
                        disabled={running}
                      >
                        <option value="auto">Auto (GPU → CPU)</option>
                        <option value="gpu">GPU (Vulkan)</option>
                        <option value="cpu">CPU only</option>
                      </select>
                    </Field>
                    <Field label="Context · السياق">
                      <select
                        className={inputClass}
                        value={settings?.contextSize ?? 8192}
                        onChange={(e) => void save({ contextSize: Number(e.target.value) })}
                        disabled={running}
                      >
                        {Array.from(new Set([...CONTEXT_PRESETS, settings?.contextSize ?? 8192]))
                          .sort((a, b) => a - b)
                          .map((c) => (
                            <option key={c} value={c}>
                              {Math.round(c / 1024)}K tokens
                            </option>
                          ))}
                      </select>
                    </Field>
                  </div>

                  {running ? (
                    <button
                      onClick={() => void stop()}
                      disabled={status.phase === 'stopping'}
                      className="inline-flex items-center justify-center gap-2 rounded-lg border border-border-danger/40 bg-background-danger/10 px-3 py-2 text-sm font-semibold text-text-danger hover:bg-background-danger/20 disabled:opacity-40"
                      data-testid="local-ai-stop"
                    >
                      {status.phase === 'stopping' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                      Stop · إيقاف
                    </button>
                  ) : (
                    <GoldButton
                      className="py-2 text-sm"
                      disabled={!selectedModel || busy}
                      onClick={() => selectedModel && void start(selectedModel.path)}
                      data-testid="local-ai-start"
                    >
                      <Play className="h-4 w-4" /> Run model · تشغيل النموذج
                    </GoldButton>
                  )}

                  {(status.phase === 'starting' || status.phase === 'loading') && (
                    <div className="flex items-center gap-2 text-xs text-text-secondary">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading weights into memory, which can take a minute for large models… · جارٍ
                      التحميل
                    </div>
                  )}
                  {status.phase === 'error' && status.error && (
                    <div className="rounded-lg border border-border-danger/40 bg-background-danger/10 px-2.5 py-2 text-[11px] text-text-danger">
                      {status.error}
                    </div>
                  )}
                  {providerMsg && (
                    <div
                      className={cn(
                        'flex items-start gap-2 rounded-lg px-2.5 py-2 text-[11px]',
                        providerMsg.ok
                          ? 'border border-border-success/30 bg-background-success/10 text-text-success'
                          : 'border border-border-danger/40 bg-background-danger/10 text-text-danger'
                      )}
                    >
                      {providerMsg.ok ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                      )}
                      {providerMsg.text}
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={settings?.makeDefault ?? true}
                      onChange={(e) => void save({ makeDefault: e.target.checked })}
                      className="accent-[#d4a72c]"
                    />
                    Use as the agents' model · اجعله نموذج الوكلاء
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={settings?.autoStart ?? false}
                      onChange={(e) => void save({ autoStart: e.target.checked })}
                      className="accent-[#d4a72c]"
                    />
                    Start last model when the app opens · شغّله تلقائياً عند فتح التطبيق
                  </label>

                  <button
                    className="flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary"
                    onClick={() => setShowAdvanced((v) => !v)}
                  >
                    {showAdvanced ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    Advanced · متقدم
                  </button>
                  {showAdvanced && settings && (
                    <AdvancedSettings
                      settings={settings}
                      disabled={running}
                      onSave={save}
                      onPickBinary={async () => api && setState(await api.chooseServerBinary())}
                    />
                  )}
                </div>
              </Panel>

              <Panel
                title="Server log · سجل الخادم"
                actions={
                  <GhostButton onClick={() => setShowLogs((v) => !v)}>
                    {showLogs ? 'Hide' : 'Show'}
                  </GhostButton>
                }
              >
                {showLogs ? (
                  <LogView lines={logs} />
                ) : (
                  <p className="text-[11px] text-text-tertiary">
                    {logs.length
                      ? `${logs.length} lines · ${logs[logs.length - 1]?.slice(0, 80)}`
                      : 'No output yet.'}
                  </p>
                )}
              </Panel>
            </div>
          </div>
        </div>
      </div>
    </MainPanelLayout>
  );
}

function EmptyState({ title, titleAr, body }: { title: string; titleAr: string; body: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-10 text-center">
      <FolderSearch className="mb-1 h-8 w-8 text-text-tertiary" />
      <div className="text-sm font-medium">{title}</div>
      <div className="text-sm text-text-secondary">{titleAr}</div>
      <p className="mt-1 max-w-md text-xs text-text-tertiary">{body}</p>
    </div>
  );
}

function LogView({ lines }: { lines: string[] }) {
  const ref = useRef<ComponentRef<'pre'>>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines]);
  return (
    <pre
      ref={ref}
      className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-background-secondary p-2 font-mono text-[10px] leading-relaxed text-text-secondary"
    >
      {lines.length ? lines.join('\n') : 'No output yet.'}
    </pre>
  );
}

function AdvancedSettings({
  settings,
  disabled,
  onSave,
  onPickBinary,
}: {
  settings: LocalAiSettings;
  disabled: boolean;
  onSave: (patch: Partial<LocalAiSettings>) => Promise<void>;
  onPickBinary: () => Promise<unknown>;
}) {
  const [extra, setExtra] = useState(settings.extraArgs);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border-secondary p-2.5">
      <div className="grid grid-cols-2 gap-2">
        <Field label="GPU layers" hint="-1 = all · الكل">
          <input
            type="number"
            className={inputClass}
            value={settings.gpuLayers}
            min={-1}
            disabled={disabled}
            onChange={(e) => void onSave({ gpuLayers: Number(e.target.value) })}
          />
        </Field>
        <Field label="CPU threads" hint="0 = auto">
          <input
            type="number"
            className={inputClass}
            value={settings.threads}
            min={0}
            disabled={disabled}
            onChange={(e) => void onSave({ threads: Number(e.target.value) })}
          />
        </Field>
        <Field label="Context (custom)">
          <input
            type="number"
            className={inputClass}
            value={settings.contextSize}
            min={512}
            step={512}
            disabled={disabled}
            onChange={(e) => void onSave({ contextSize: Number(e.target.value) })}
          />
        </Field>
        <Field label="Port">
          <input
            type="number"
            className={inputClass}
            value={settings.preferredPort}
            min={1024}
            max={65535}
            disabled={disabled}
            onChange={(e) => void onSave({ preferredPort: Number(e.target.value) })}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={settings.vision}
          disabled={disabled}
          onChange={(e) => void onSave({ vision: e.target.checked })}
          className="accent-[#d4a72c]"
        />
        Load vision projector (mmproj) for chart images · تحليل صور الشارت
      </label>
      <Field label="Extra llama-server arguments" hint="e.g. --flash-attn on --cache-type-k q8_0">
        <input
          className={cn(inputClass, 'font-mono text-xs')}
          value={extra}
          disabled={disabled}
          onChange={(e) => setExtra(e.target.value)}
          onBlur={() => extra !== settings.extraArgs && void onSave({ extraArgs: extra })}
        />
      </Field>
      <Field
        label="Custom llama-server (CUDA, ROCm…)"
        hint="Empty = bundled engine · فارغ = المحرك المدمج"
      >
        <div className="flex gap-1.5">
          <div
            className="min-w-0 flex-1 truncate rounded-lg border border-border-secondary bg-background-secondary px-2.5 py-1.5 font-mono text-[11px]"
            title={settings.customServerPath}
          >
            {settings.customServerPath || 'Bundled · مدمج'}
          </div>
          <GhostButton type="button" disabled={disabled} onClick={() => void onPickBinary()}>
            Browse
          </GhostButton>
          {settings.customServerPath && (
            <GhostButton
              type="button"
              disabled={disabled}
              onClick={() => void onSave({ customServerPath: '' })}
            >
              Reset
            </GhostButton>
          )}
        </div>
      </Field>
    </div>
  );
}
