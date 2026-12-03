import { useMemo } from 'react';
import { useStoredState, readStored, writeStored } from '../storage';
import { BUILTIN_AGENTS } from './builtinAgents';
import type { TradingAgent } from './types';

interface AgentStoreState {
  /** Edits the user made to built-in agents, keyed by agent id. */
  overrides: Record<string, Partial<TradingAgent>>;
  custom: TradingAgent[];
  hidden: string[];
}

const KEY = 'agents.v1';
const EMPTY: AgentStoreState = { overrides: {}, custom: [], hidden: [] };

export function useAgents() {
  const [state, setState] = useStoredState<AgentStoreState>(KEY, EMPTY);

  const agents = useMemo<TradingAgent[]>(() => {
    const builtins = BUILTIN_AGENTS.filter((a) => !state.hidden.includes(a.id)).map((a) => ({
      ...a,
      ...(state.overrides[a.id] ?? {}),
      id: a.id,
      builtin: true,
    }));
    return [...builtins, ...state.custom];
  }, [state]);

  const saveAgent = (agent: TradingAgent) => {
    setState((prev) => {
      if (agent.builtin) {
        return { ...prev, overrides: { ...prev.overrides, [agent.id]: agent } };
      }
      const exists = prev.custom.some((a) => a.id === agent.id);
      return {
        ...prev,
        custom: exists
          ? prev.custom.map((a) => (a.id === agent.id ? agent : a))
          : [...prev.custom, agent],
      };
    });
  };

  const deleteAgent = (agent: TradingAgent) => {
    setState((prev) =>
      agent.builtin
        ? { ...prev, hidden: [...prev.hidden, agent.id] }
        : { ...prev, custom: prev.custom.filter((a) => a.id !== agent.id) }
    );
  };

  const resetBuiltin = (id: string) => {
    setState((prev) => {
      const overrides = { ...prev.overrides };
      delete overrides[id];
      return { ...prev, overrides };
    });
  };

  const restoreHidden = () => setState((prev) => ({ ...prev, hidden: [] }));

  return {
    agents,
    saveAgent,
    deleteAgent,
    resetBuiltin,
    restoreHidden,
    hiddenCount: state.hidden.length,
  };
}

export function blankAgent(): TradingAgent {
  return {
    id: `custom-${Date.now().toString(36)}`,
    name: 'New agent',
    nameAr: 'وكيل جديد',
    role: 'Custom trading agent',
    description: '',
    icon: 'bot',
    color: '#94a3b8',
    access: 'read',
    skills: ['market-regime-analysis', 'risk-position-sizing'],
    useMemory: true,
    useMt5: true,
    useLab: true,
    extraExtensions: [],
    temperature: 0.2,
    maxTurns: 30,
    instructions:
      'You are a specialised trading agent on the WealthAgent desk.\n\nDescribe the agent\u2019s job, its method and what it must never do here.',
    starterPrompt: '',
    quickPrompts: [],
    builtin: false,
  };
}

// Agent → saved goose recipe id, so relaunching updates the same recipe file.
const RECIPE_MAP_KEY = 'agents.recipeIds.v1';

export function getAgentRecipeId(agentId: string): string | null {
  return readStored<Record<string, string>>(RECIPE_MAP_KEY, {})[agentId] ?? null;
}

export function setAgentRecipeId(agentId: string, recipeId: string): void {
  const map = readStored<Record<string, string>>(RECIPE_MAP_KEY, {});
  writeStored(RECIPE_MAP_KEY, { ...map, [agentId]: recipeId });
}
