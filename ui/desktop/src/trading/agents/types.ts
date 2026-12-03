export type AgentAccess = 'read' | 'execute';

export type AgentIcon =
  | 'crown'
  | 'line-chart'
  | 'newspaper'
  | 'shield'
  | 'zap'
  | 'notebook'
  | 'bot'
  | 'brain'
  | 'target'
  | 'radar';

export interface TradingAgent {
  id: string;
  name: string;
  nameAr: string;
  role: string;
  description: string;
  icon: AgentIcon;
  color: string;
  /** read = analysis only; execute = may use order tools when the mandate is LIVE. */
  access: AgentAccess;
  /** Built-in skill names the agent is told to load on demand. */
  skills: string[];
  useMemory: boolean;
  /** Attach the configured MetaTrader 5 MCP server. */
  useMt5: boolean;
  /** Attach the WealthLab MCP server (validated playbook, backtests, sizing and guard maths). */
  useLab?: boolean;
  /** Names of other configured MCP extensions to attach. */
  extraExtensions: string[];
  /** Optional per-agent model override (e.g. a local Ollama model for analysis, a cloud model for the lead). */
  provider?: string;
  model?: string;
  temperature?: number;
  maxTurns?: number;
  instructions: string;
  starterPrompt: string;
  quickPrompts: string[];
  builtin: boolean;
}
