import React from 'react';
import {
  Bot,
  Brain,
  Crown,
  LineChart,
  Newspaper,
  NotebookPen,
  Radar,
  Shield,
  Target,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../../utils';
import type { AgentIcon } from '../../trading/agents/types';

export const AGENT_ICONS: Record<AgentIcon, LucideIcon> = {
  crown: Crown,
  'line-chart': LineChart,
  newspaper: Newspaper,
  shield: Shield,
  zap: Zap,
  notebook: NotebookPen,
  bot: Bot,
  brain: Brain,
  target: Target,
  radar: Radar,
};

export const WealthAgentLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 32 32" className={className} aria-label="WealthAgent" role="img">
    <defs>
      <linearGradient id="wa-logo-g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f8d98a" />
        <stop offset="0.55" stopColor="#f5c451" />
        <stop offset="1" stopColor="#b9831a" />
      </linearGradient>
    </defs>
    <rect
      x="1"
      y="1"
      width="30"
      height="30"
      rx="8"
      fill="#0e1117"
      stroke="url(#wa-logo-g)"
      strokeWidth="1.5"
    />
    {/* Candles forming a "W" */}
    <path d="M7 10v12M12.5 14v10M19.5 14v10M25 10v12" stroke="#2a3444" strokeWidth="1.2" />
    <rect x="5.6" y="11.5" width="2.8" height="8" rx="0.8" fill="url(#wa-logo-g)" />
    <rect x="11.1" y="17" width="2.8" height="5" rx="0.8" fill="url(#wa-logo-g)" />
    <rect x="18.1" y="17" width="2.8" height="5" rx="0.8" fill="url(#wa-logo-g)" />
    <rect x="23.6" y="11.5" width="2.8" height="8" rx="0.8" fill="url(#wa-logo-g)" />
    <path
      d="M7 19.5 12.5 22 16 15.5 19.5 22 25 19.5"
      fill="none"
      stroke="#f8d98a"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  </svg>
);

export const Panel: React.FC<{
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}> = ({ title, subtitle, actions, className, bodyClassName, children }) => (
  <section
    className={cn(
      'rounded-2xl border border-border-primary bg-background-primary flex flex-col min-w-0',
      className
    )}
  >
    {(title || actions) && (
      <header className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
        <div className="min-w-0">
          {title && <h3 className="text-sm font-semibold text-text-primary truncate">{title}</h3>}
          {subtitle && <p className="text-xs text-text-secondary truncate">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 flex-shrink-0">{actions}</div>}
      </header>
    )}
    <div className={cn('px-4 pb-4 flex-1 min-h-0', bodyClassName)}>{children}</div>
  </section>
);

export const StatCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'neutral' | 'up' | 'down' | 'gold' | 'warn';
  icon?: LucideIcon;
}> = ({ label, value, hint, tone = 'neutral', icon: Icon }) => {
  const toneClass =
    tone === 'up'
      ? 'text-text-success'
      : tone === 'down'
        ? 'text-text-danger'
        : tone === 'gold'
          ? 'text-gold-400'
          : tone === 'warn'
            ? 'text-text-warning'
            : 'text-text-primary';
  return (
    <div className="rounded-2xl border border-border-primary bg-background-primary px-4 py-3 min-w-0">
      <div className="flex items-center justify-between text-xs text-text-secondary">
        <span className="truncate">{label}</span>
        {Icon && <Icon className="w-4 h-4 opacity-70" />}
      </div>
      <div className={cn('mt-1 text-xl font-semibold wa-num truncate', toneClass)}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-text-tertiary truncate">{hint}</div>}
    </div>
  );
};

export const Pill: React.FC<{
  children: React.ReactNode;
  tone?: 'neutral' | 'info' | 'success' | 'danger' | 'warning' | 'gold';
  className?: string;
  dot?: boolean;
  pulse?: boolean;
}> = ({ children, tone = 'neutral', className, dot, pulse }) => {
  const tones: Record<string, string> = {
    neutral: 'bg-background-tertiary text-text-secondary border-border-secondary',
    info: 'bg-background-info/10 text-text-info border-border-info/30',
    success: 'bg-background-success/10 text-text-success border-border-success/30',
    danger: 'bg-background-danger/10 text-text-danger border-border-danger/30',
    warning: 'bg-background-warning/10 text-text-warning border-border-warning/30',
    gold: 'bg-gold-400/10 text-gold-400 border-gold-400/30',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        tones[tone],
        className
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full bg-current', pulse && 'wa-pulse')} />}
      {children}
    </span>
  );
};

export const GhostButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }
> = ({ className, active, ...props }) => (
  <button
    {...props}
    className={cn(
      'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
      'border border-border-secondary text-text-primary hover:bg-background-tertiary disabled:opacity-40',
      active && 'bg-background-tertiary border-gold-400/50 text-gold-400',
      className
    )}
  />
);

export const GoldButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  className,
  ...props
}) => (
  <button
    {...props}
    className={cn(
      'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold',
      'bg-gradient-to-br from-gold-300 via-gold-400 to-gold-500 text-[#1a1404] shadow-sm',
      'hover:brightness-110 disabled:opacity-40 disabled:hover:brightness-100 transition',
      className
    )}
  />
);

export const Field: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ label, hint, children, className }) => (
  <label className={cn('flex flex-col gap-1 text-xs', className)}>
    <span className="text-text-secondary font-medium">{label}</span>
    {children}
    {hint && <span className="text-text-tertiary">{hint}</span>}
  </label>
);

export const inputClass =
  'w-full rounded-lg border border-border-secondary bg-background-secondary px-2.5 py-1.5 text-sm text-text-primary ' +
  'placeholder:text-text-tertiary focus:outline-none focus:border-gold-400/60 focus:ring-1 focus:ring-gold-400/30';

export const Sparkline: React.FC<{ values: number[]; className?: string; color?: string }> = ({
  values,
  className,
  color,
}) => {
  if (values.length < 2) return <div className={className} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * 100},${30 - ((v - min) / span) * 28 - 1}`)
    .join(' ');
  const up = values[values.length - 1] >= values[0];
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={className}>
      <polyline
        points={pts}
        fill="none"
        stroke={color ?? (up ? 'var(--color-bull)' : 'var(--color-bear)')}
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

export function pnlTone(v: number | null | undefined): 'up' | 'down' | 'neutral' {
  if (v === null || v === undefined || Math.abs(v) < 1e-9) return 'neutral';
  return v > 0 ? 'up' : 'down';
}

export function pnlClass(v: number | null | undefined): string {
  const t = pnlTone(v);
  return t === 'up'
    ? 'text-text-success'
    : t === 'down'
      ? 'text-text-danger'
      : 'text-text-secondary';
}
