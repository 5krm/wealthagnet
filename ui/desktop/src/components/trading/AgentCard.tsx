import React from 'react';
import { Loader2, Pencil, Play, Trash2 } from 'lucide-react';
import type { TradingAgent } from '../../trading/agents/types';
import { AGENT_ICONS, Pill } from './ui';
import { cn } from '../../utils';

export const AgentCard: React.FC<{
  agent: TradingAgent;
  launching: boolean;
  compact?: boolean;
  onLaunch: (prompt?: string) => void;
  onEdit?: () => void;
  onDelete?: () => void;
}> = ({ agent, launching, compact, onLaunch, onEdit, onDelete }) => {
  const Icon = AGENT_ICONS[agent.icon] ?? AGENT_ICONS.bot;
  return (
    <div
      className={cn(
        'group relative flex flex-col gap-2 rounded-2xl border border-border-primary bg-background-primary p-3 transition-colors',
        'hover:border-border-secondary'
      )}
    >
      <div className="flex items-start gap-3">
        <div
          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl"
          style={{ background: `${agent.color}1f`, boxShadow: `inset 0 0 0 1px ${agent.color}44` }}
        >
          <Icon className="h-5 w-5" style={{ color: agent.color }} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h4 className="truncate text-sm font-semibold text-text-primary">{agent.name}</h4>
          </div>
          <div className="truncate text-xs text-text-secondary">
            {agent.role} · <bdi>{agent.nameAr}</bdi>
          </div>
        </div>
        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          {onEdit && (
            <button
              className="rounded p-1 text-text-tertiary hover:bg-background-tertiary hover:text-text-primary"
              onClick={onEdit}
              title="Edit"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {onDelete && (
            <button
              className="rounded p-1 text-text-tertiary hover:bg-background-tertiary hover:text-text-danger"
              onClick={onDelete}
              title="Remove"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      {!compact && <p className="line-clamp-3 text-xs text-text-secondary">{agent.description}</p>}
      <div className="flex flex-wrap gap-1">
        {agent.access === 'execute' ? (
          <Pill tone="gold">Can execute</Pill>
        ) : (
          <Pill tone="info">Analysis</Pill>
        )}
        {agent.useMt5 && <Pill>MT5</Pill>}
        {agent.useLab && <Pill>Lab</Pill>}
        {agent.model && <Pill>{agent.model}</Pill>}
        {!compact && <Pill>{agent.skills.length} skills</Pill>}
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
        <button
          onClick={() => onLaunch()}
          disabled={launching}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#1a1404] disabled:opacity-50"
          style={{ background: agent.color }}
        >
          {launching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          Start session
        </button>
        {agent.quickPrompts.slice(0, compact ? 2 : 4).map((q) => (
          <button
            key={q}
            dir="auto"
            disabled={launching}
            onClick={() => onLaunch(q)}
            className="rounded-lg border border-border-secondary px-2 py-1 text-[11px] text-text-secondary hover:bg-background-tertiary hover:text-text-primary"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
};
