import type { RecipeDto, RecipeExtensionDto } from '@aaif/goose-acp-client';
import { saveRecipe } from '../../acp/recipe';
import { listSavedRecipes } from '../../recipe/recipe_management';
import { startNewSession } from '../../sessions';
import { getInitialWorkingDir } from '../../utils/workingDir';
import type { setViewType } from '../../hooks/useNavigation';
import type { FixedExtensionEntry } from '../../components/ConfigContext';
import { mandateToPrompt, type Mandate } from '../mandate';
import { MT5_READ_ONLY_TOOLS } from '../market/mt5Bridge';
import { LAB_EXTENSION_NAME } from '../market/labConnection';
import { getAgentRecipeId, setAgentRecipeId } from './agentStore';
import type { TradingAgent } from './types';

export interface LaunchContext {
  mandate: Mandate;
  extensions: FixedExtensionEntry[];
  mt5ExtensionName: string;
  setView: setViewType;
}

/** Recipes are minijinja templates; neutralise template syntax in free text. */
function escapeTemplate(text: string): string {
  return text.replace(/\{\{/g, '{ {').replace(/\{%/g, '{ %').replace(/\{#/g, '{ #');
}

function stripEnabled(entry: FixedExtensionEntry): RecipeExtensionDto {
  const { enabled: _enabled, ...config } = entry;
  return config as RecipeExtensionDto;
}

/** True when the extension is a known MT5 MCP server whose read tools we can allowlist. */
function isKnownMt5Server(ext: RecipeExtensionDto): boolean {
  if (ext.type !== 'stdio') return false;
  const haystack = `${ext.cmd} ${(ext.args ?? []).join(' ')}`.toLowerCase();
  return (
    /(^|[\s\\/])mt5-mcp(\s|$)/.test(haystack) ||
    haystack.includes('metatrader5-local-mcp') ||
    haystack.includes('metatrader-mcp-server') ||
    haystack.includes('metatrader_mcp')
  );
}

export interface ResolvedAgentExtensions {
  extensions: RecipeExtensionDto[];
  warnings: string[];
  /** Whether order tools were technically removed (allowlist) rather than only forbidden by instructions. */
  enforcedReadOnly: boolean;
}

export function resolveAgentExtensions(
  agent: TradingAgent,
  ctx: Omit<LaunchContext, 'setView'>
): ResolvedAgentExtensions {
  const warnings: string[] = [];
  const extensions: RecipeExtensionDto[] = [
    // Skills loader + subagent delegation.
    { type: 'platform', name: 'summon', display_name: 'Summon' },
  ];
  if (agent.useMemory) {
    extensions.push({ type: 'builtin', name: 'memory', display_name: 'Memory', timeout: 300 });
  }
  const readOnly = agent.access === 'read' || ctx.mandate.mode !== 'live';
  let enforcedReadOnly = false;

  if (agent.useMt5) {
    const entry = ctx.extensions.find((e) => e.name === ctx.mt5ExtensionName);
    if (!entry) {
      warnings.push(
        `MetaTrader 5 MCP "${ctx.mt5ExtensionName}" is not configured — the agent will run without live account data.`
      );
    } else {
      const ext = stripEnabled(entry);
      if (readOnly && isKnownMt5Server(ext)) {
        extensions.push({ ...ext, available_tools: MT5_READ_ONLY_TOOLS } as RecipeExtensionDto);
        enforcedReadOnly = true;
      } else {
        extensions.push(ext);
        if (readOnly) {
          warnings.push(
            'Order tools of this MT5 MCP server cannot be removed automatically; the agent is instructed not to use them.'
          );
        }
      }
    }
  }

  if (agent.useLab) {
    const entry = ctx.extensions.find((e) => e.name === LAB_EXTENSION_NAME);
    if (entry) extensions.push(stripEnabled(entry));
    else
      warnings.push(
        'WealthLab is not installed (MT5 connection → WealthLab) — the agent cannot scan the validated playbook.'
      );
  }

  for (const name of agent.extraExtensions) {
    if (agent.useLab && name === LAB_EXTENSION_NAME) continue;
    const entry = ctx.extensions.find((e) => e.name === name);
    if (entry) extensions.push(stripEnabled(entry));
    else warnings.push(`MCP extension "${name}" is no longer configured.`);
  }
  return { extensions, warnings, enforcedReadOnly };
}

export function buildAgentRecipe(
  agent: TradingAgent,
  ctx: Omit<LaunchContext, 'setView'>
): RecipeDto {
  const { extensions, enforcedReadOnly } = resolveAgentExtensions(agent, ctx);
  const skillLine = agent.skills.length
    ? `## Skills\nLoad these built-in skills (with the skill loader) when the task needs them: ${agent.skills.join(', ')}.`
    : '';
  const accessLine =
    agent.access === 'read'
      ? '## Access\nYou are an ANALYSIS agent: never send, modify or close orders, whatever the mandate says.'
      : '## Access\nYou may use order tools only when the mandate mode is LIVE and the connected account equals the approved account.';
  const enforcement = enforcedReadOnly
    ? '\n(Order tools have been removed from your toolset for this session.)'
    : '';

  const instructions = [
    agent.instructions.trim(),
    mandateToPrompt(ctx.mandate),
    accessLine + enforcement,
    skillLine,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    version: '1.0.0',
    title: `${agent.name} · ${agent.nameAr}`,
    description: agent.description || agent.role,
    instructions: escapeTemplate(instructions),
    extensions,
    settings: {
      goose_provider: agent.provider || null,
      goose_model: agent.model || null,
      temperature: agent.temperature ?? null,
      max_turns: agent.maxTurns ?? null,
    },
    author: { contact: 'WealthAgent', metadata: `wealthagent-agent:${agent.id}` },
  };
}

/** Save (or update) the agent as a goose recipe and open a chat session with it. */
export async function launchAgent(agent: TradingAgent, ctx: LaunchContext, initialPrompt?: string) {
  const recipe = buildAgentRecipe(agent, ctx);
  let recipeId = getAgentRecipeId(agent.id);
  try {
    recipeId = (await saveRecipe(recipe, recipeId)).id;
  } catch (error) {
    if (!recipeId) throw error;
    // The previously saved recipe may have been deleted — save a fresh copy.
    recipeId = (await saveRecipe(recipe, null)).id;
  }
  setAgentRecipeId(agent.id, recipeId);
  // WealthAgent generated this recipe from the user's own agent definition, so record consent
  // up front instead of showing the third-party recipe warning on every mandate change.
  try {
    const saved = (await listSavedRecipes()).find((m) => m.id === recipeId);
    if (saved) await window.electron.recordRecipeHash(saved.recipe);
  } catch (error) {
    console.warn('Could not pre-approve agent recipe', error);
  }
  const prompt = (initialPrompt ?? agent.starterPrompt).trim();
  return startNewSession(prompt || undefined, ctx.setView, getInitialWorkingDir(), { recipeId });
}
