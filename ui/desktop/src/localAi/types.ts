/** Types shared by the main process (llama-server manager) and the renderer (Local AI page). */

export interface LocalModel {
  path: string;
  fileName: string;
  /** OpenAI model id served by llama-server (--alias). */
  alias: string;
  displayName: string;
  quant: string;
  sizeBytes: number;
  parts: number;
  projectorPath?: string;
  architecture?: string;
  contextLength?: number;
  parameterCount?: number;
  sizeLabel?: string;
  supportsTools?: boolean;
  error?: string;
}

export type LocalAiBackend = 'auto' | 'gpu' | 'cpu';

export interface LocalAiSettings {
  modelsDir: string;
  lastModelPath: string;
  backend: LocalAiBackend;
  contextSize: number;
  /** -1 = all layers on GPU */
  gpuLayers: number;
  /** 0 = llama.cpp default */
  threads: number;
  preferredPort: number;
  autoStart: boolean;
  /** Register the server as the default model for agents when it becomes ready. */
  makeDefault: boolean;
  /** Load the vision projector (mmproj) when one sits next to the model. */
  vision: boolean;
  /** Optional path to a user-supplied llama-server binary (e.g. a CUDA build). */
  customServerPath: string;
  extraArgs: string;
  /** Random key the local server requires; generated on first run. */
  apiKey: string;
}

export const DEFAULT_LOCAL_AI_SETTINGS: LocalAiSettings = {
  modelsDir: '',
  lastModelPath: '',
  backend: 'auto',
  contextSize: 8192,
  gpuLayers: -1,
  threads: 0,
  preferredPort: 39281,
  autoStart: false,
  makeDefault: true,
  vision: false,
  customServerPath: '',
  extraArgs: '',
  apiKey: '',
};

export type LocalAiPhase = 'stopped' | 'starting' | 'loading' | 'ready' | 'stopping' | 'error';

export interface LocalAiStatus {
  phase: LocalAiPhase;
  modelPath?: string;
  modelAlias?: string;
  port?: number;
  /** http://127.0.0.1:PORT (no /v1) */
  baseUrl?: string;
  backendUsed?: 'gpu' | 'cpu' | 'custom';
  pid?: number;
  startedAt?: number;
  readyAt?: number;
  error?: string;
}

export interface LocalAiRuntimeInfo {
  platform: string;
  arch: string;
  totalMemBytes: number;
  freeMemBytes: number;
  cpuCount: number;
  /** Bundled llama-server builds found in the app resources. */
  bundled: { gpu: string | null; cpu: string | null };
  version: string | null;
}

export interface LocalAiState {
  settings: LocalAiSettings;
  status: LocalAiStatus;
  runtime: LocalAiRuntimeInfo;
}

/** Provider id the app registers for the embedded server (display name "WealthAgent Local"). */
export const LOCAL_AI_PROVIDER_DISPLAY_NAME = 'WealthAgent Local';
