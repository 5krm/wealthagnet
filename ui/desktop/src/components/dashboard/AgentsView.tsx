import { useState } from 'react';
import { Plus, RotateCcw, Users } from 'lucide-react';
import { useNavigate } from 'react-router';
import { MainPanelLayout } from '../Layout/MainPanelLayout';
import { useAgents, blankAgent } from '../../trading/agents/agentStore';
import { useAgentLauncher } from '../../trading/agents/useAgentLauncher';
import type { TradingAgent } from '../../trading/agents/types';
import { useMandate, MODE_META } from '../../trading/mandate';
import { AgentCard } from '../trading/AgentCard';
import { AgentEditor } from '../trading/AgentEditor';
import { GhostButton, GoldButton, Panel } from '../trading/ui';

export default function AgentsView() {
  const navigate = useNavigate();
  const { agents, saveAgent, deleteAgent, resetBuiltin, restoreHidden, hiddenCount } = useAgents();
  const { launch, launching } = useAgentLauncher();
  const [mandate] = useMandate();
  const [editing, setEditing] = useState<TradingAgent | null>(null);

  const duplicate = (a: TradingAgent) =>
    setEditing({ ...a, id: blankAgent().id, name: `${a.name} (copy)`, builtin: false });

  return (
    <MainPanelLayout backgroundColor="bg-background-secondary">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-5 pb-8 pt-2">
          <header className="flex flex-wrap items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-400/10">
              <Users className="h-5 w-5 text-gold-400" />
            </div>
            <div className="mr-auto">
              <h1 className="text-lg font-semibold">Agents · الوكلاء</h1>
              <p className="text-xs text-text-tertiary">
                Specialised trading agents. Every session gets your mandate (
                {MODE_META[mandate.mode].label}) and only the tools you attach.
              </p>
            </div>
            {hiddenCount > 0 && (
              <GhostButton onClick={restoreHidden}>
                <RotateCcw className="h-3.5 w-3.5" /> Restore {hiddenCount} built-in
              </GhostButton>
            )}
            <GhostButton onClick={() => navigate('/extensions')}>MCP servers</GhostButton>
            <GoldButton onClick={() => setEditing(blankAgent())}>
              <Plus className="h-3.5 w-3.5" /> New agent
            </GoldButton>
          </header>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {agents.map((a) => (
              <AgentCard
                key={a.id}
                agent={a}
                launching={launching === a.id}
                onLaunch={(p) => void launch(a, p)}
                onEdit={() => setEditing(a)}
                onDelete={() => deleteAgent(a)}
              />
            ))}
            <button
              onClick={() => setEditing(blankAgent())}
              className="flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-secondary text-sm text-text-secondary hover:border-gold-400/50 hover:text-gold-400"
            >
              <Plus className="h-6 w-6" />
              Create an agent
            </button>
          </div>

          <Panel title="How agents work">
            <ul className="grid grid-cols-1 gap-2 text-xs text-text-secondary md:grid-cols-2">
              <li>
                <b className="text-text-primary">Recipes under the hood.</b> Launching saves the
                agent as a goose recipe with its instructions, your mandate, its skills and MCP
                servers, then opens a chat with it.
              </li>
              <li>
                <b className="text-text-primary">Local or cloud models.</b> Pick a provider/model
                per agent (e.g. Ollama for analysis, a cloud model for the lead) or leave it on the
                app default from Settings → Models.
              </li>
              <li>
                <b className="text-text-primary">Read vs execute.</b> Analysis agents never get
                order tools. Execution agents can trade only in LIVE mode, on the approved account,
                after your explicit confirmation.
              </li>
              <li>
                <b className="text-text-primary">Extend them.</b> Add any MCP server (news, data,
                TradingView, a database) in MCP Servers and tick it in the agent&apos;s Skills &amp;
                MCP tools tab.
              </li>
            </ul>
            {agents.some((a) => a.builtin) && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {agents
                  .filter((a) => a.builtin)
                  .map((a) => (
                    <GhostButton key={a.id} onClick={() => duplicate(a)}>
                      Duplicate {a.name}
                    </GhostButton>
                  ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
      <AgentEditor
        agent={editing}
        onClose={() => setEditing(null)}
        onSave={saveAgent}
        onReset={resetBuiltin}
      />
    </MainPanelLayout>
  );
}
