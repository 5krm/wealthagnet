/** Types shared by the main-process MT5 link and the renderer. */

export type Mt5LinkMode = 'local' | 'remote' | 'custom';

export type Mt5ServerTradeMode = 'demo' | 'read_only' | 'contest' | 'live';

export interface Mt5LinkSettings {
  mode: Mt5LinkMode;
  /** Folder of the metatrader5-local-mcp project (uv --directory). */
  projectDir: string;
  /** Optional full path to uv / uv.exe. Empty = search PATH and the usual install folders. */
  uvPath: string;
  /** Pass --locked to `uv run`. */
  locked: boolean;
  /** Script name exposed by the project (`uv run <script>`). */
  script: string;
  /** streamable-http endpoint for remote mode. */
  remoteUrl: string;
  /** Full command line for custom mode. */
  customCommand: string;
  /** Name of the agent extension that uses the same server. */
  extensionName: string;
  /** Request timeout in seconds. */
  timeoutSec: number;
  /** Connect automatically when the app starts. */
  autoConnect: boolean;

  // Server environment (metatrader5-local-mcp)
  /** MT5_TRADE_MODE. Empty = leave it to the server's .env (server default: demo). */
  tradeMode: Mt5ServerTradeMode | '';
  login: string;
  server: string;
  useActiveAccount: boolean;
  terminalPath: string;
  terminalTimeoutMs: string;
  marketTimeOffsetMinutes: string;
  envFile: string;
}

export const DEFAULT_MT5_LINK_SETTINGS: Mt5LinkSettings = {
  mode: 'local',
  projectDir: '',
  uvPath: '',
  locked: true,
  script: 'mt5-mcp',
  remoteUrl: 'http://127.0.0.1:8000/mcp',
  customCommand: '',
  extensionName: 'metatrader5',
  timeoutSec: 120,
  autoConnect: true,
  tradeMode: '',
  login: '',
  server: '',
  useActiveAccount: false,
  terminalPath: '',
  terminalTimeoutMs: '',
  marketTimeOffsetMinutes: '',
  envFile: '',
};

export type Mt5LinkPhase = 'idle' | 'starting' | 'initializing' | 'ready' | 'error' | 'stopped';

export interface Mt5ToolInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Parameter names from the input schema (top-level properties). */
  params: string[];
  /** Required parameters. */
  required: string[];
}

export interface Mt5LinkStatus {
  phase: Mt5LinkPhase;
  /** Human readable detail of the current phase. */
  detail: string;
  /** Real error message from uv / the server / MT5. */
  error: string | null;
  serverName: string;
  serverVersion: string;
  /** The command line that was started (password never included). */
  commandLine: string;
  toolCount: number;
  connectedAt: number | null;
  hasPassword: boolean;
}

export interface Mt5LinkState {
  settings: Mt5LinkSettings;
  status: Mt5LinkStatus;
  tools: Mt5ToolInfo[];
  /** Whether the OS can encrypt the saved password (Electron safeStorage). */
  canEncrypt: boolean;
  /** uv executable the link will use (resolved from PATH / install folders). */
  uvCommand: string;
}

export interface Mt5CallResponse {
  ok: boolean;
  /** Parsed payload (structuredContent, JSON text, or raw text). */
  data: unknown;
  /** Joined text content of the tool result. */
  text: string;
  /** Error message when ok === false (tool error, transport error, timeout). */
  error?: string;
  durationMs: number;
}

export interface Mt5DiagnosticStep {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface Mt5DiagnosticReport {
  ok: boolean;
  steps: Mt5DiagnosticStep[];
  stderr: string[];
}

export interface Mt5Bridge {
  getState: () => Promise<Mt5LinkState>;
  saveSettings: (
    patch: Partial<Mt5LinkSettings>,
    password?: string | null
  ) => Promise<Mt5LinkState>;
  connect: () => Promise<Mt5LinkState>;
  disconnect: () => Promise<Mt5LinkState>;
  call: (
    tool: string,
    args?: Record<string, unknown>,
    timeoutMs?: number
  ) => Promise<Mt5CallResponse>;
  diagnose: () => Promise<Mt5DiagnosticReport>;
  getLogs: () => Promise<string[]>;
  chooseProjectDir: () => Promise<string | null>;
  chooseFile: (kind: 'uv' | 'terminal' | 'env') => Promise<string | null>;
  onStatus: (cb: (status: Mt5LinkStatus) => void) => () => void;
}
