import { useMemo, useState } from 'react';
import { Activity, Gauge, LineChart, PlugZap, Scale, Settings2, Users, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router';
import { MainPanelLayout } from '../Layout/MainPanelLayout';
import { useMandate, MODE_META } from '../../trading/mandate';
import { useMarketFeed } from '../../trading/market/useMarketFeed';
import { TIMEFRAMES, type Position, type Timeframe } from '../../trading/types';
import { formatMoney, specFor } from '../../trading/risk';
import { useCalendar } from '../../trading/calendar';
import { useStoredState } from '../../trading/storage';
import { useAgents } from '../../trading/agents/agentStore';
import { useAgentLauncher } from '../../trading/agents/useAgentLauncher';
import { APP_NAME } from '../../trading/branding';
import { CandleChart } from '../trading/CandleChart';
import { OrderTicket, proposalToPrompt, type OrderProposal } from '../trading/OrderTicket';
import { PositionsTable } from '../trading/PositionsTable';
import { RiskPanel } from '../trading/RiskPanel';
import { SessionClock } from '../trading/SessionClock';
import { CalendarPanel } from '../trading/CalendarPanel';
import { JournalPanel } from '../trading/JournalPanel';
import { AgentCard } from '../trading/AgentCard';
import { MandateEditor } from '../trading/MandateEditor';
import { Mt5ConnectionPanel } from '../trading/Mt5ConnectionPanel';
import { Modal } from '../trading/Modal';
import { Watchlist } from '../trading/Watchlist';
import { GhostButton, Panel, Pill, StatCard, WealthAgentLogo, pnlTone } from '../trading/ui';
import { cn } from '../../utils';

function timeAgo(ts: number | null): string {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  return s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`;
}

export default function DashboardView() {
  const navigate = useNavigate();
  const [mandate, setMandate] = useMandate();
  const [symbol, setSymbol] = useStoredState<string>('dash.symbol', mandate.primarySymbol);
  const [timeframe, setTimeframe] = useStoredState<Timeframe>('dash.timeframe', 'M15');
  const [mandateOpen, setMandateOpen] = useState(false);
  const [mt5Open, setMt5Open] = useState(false);
  const [events] = useCalendar();
  const { agents } = useAgents();
  const { launch, launching } = useAgentLauncher();

  const watchlist = useMemo(
    () => Array.from(new Set([mandate.primarySymbol, ...mandate.watchlist])),
    [mandate.primarySymbol, mandate.watchlist]
  );
  const feed = useMarketFeed(symbol, timeframe, watchlist);
  const { account, positions, quotes, candles, status } = feed;
  const currency = account?.currency ?? 'USD';
  const quote = quotes[symbol];
  const symbolPositions = positions.filter((p) => p.symbol === symbol);
  const modeMeta = MODE_META[mandate.mode];
  const feedIsLive = status.source === 'mt5';

  const lead = agents.find((a) => a.id === 'jinai-gold') ?? agents[0];
  const executor = agents.find((a) => a.id === 'execution-officer') ?? lead;

  const sendToExecution = (p: OrderProposal) =>
    executor && void launch(executor, proposalToPrompt(p, mandate));
  const askToClose = (p: Position) =>
    executor &&
    void launch(
      executor,
      `Close request: ticket ${p.ticket} ${p.symbol} ${p.side} ${p.volume} lot. Verify the position on MT5, show the current net P&L, then wait for my explicit confirmation before closing.`
    );

  const marginLevel = account?.marginLevel;

  return (
    <MainPanelLayout backgroundColor="bg-background-secondary">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto flex max-w-[1600px] flex-col gap-4 px-5 pb-8 pt-2">
          {/* Header */}
          <header className="flex flex-wrap items-center gap-3">
            <WealthAgentLogo className="h-9 w-9" />
            <div className="mr-auto">
              <h1 className="text-lg font-semibold leading-tight">
                <span className="wa-gold-text">{APP_NAME}</span>{' '}
                <span className="text-text-secondary font-normal">Trading Desk</span>
              </h1>
              <p className="text-xs text-text-tertiary">
                Local-first AI trading agents · {account?.server || 'no broker connected'}
                {account?.login ? ` · #${account.login}` : ''}
              </p>
            </div>
            <button
              onClick={() => setMandateOpen(true)}
              className={cn(
                'flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs',
                mandate.mode === 'live'
                  ? 'border-border-danger/50 bg-background-danger/10'
                  : 'border-border-secondary bg-background-primary'
              )}
              title="Edit trading mandate"
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  modeMeta.tone === 'danger'
                    ? 'bg-bear wa-pulse'
                    : modeMeta.tone === 'warning'
                      ? 'bg-gold-400'
                      : 'bg-[#60a5fa]'
                )}
              />
              <span className="font-semibold text-text-primary">{modeMeta.label}</span>
              <span className="text-text-secondary">{modeMeta.labelAr}</span>
            </button>
            <button
              onClick={() => setMt5Open(true)}
              className="flex items-center gap-2 rounded-xl border border-border-secondary bg-background-primary px-3 py-1.5 text-xs"
              title={status.error ?? status.detail}
            >
              <PlugZap
                className={cn(
                  'h-3.5 w-3.5',
                  feedIsLive ? 'text-text-success' : 'text-text-tertiary'
                )}
              />
              {feedIsLive ? (
                <Pill tone={status.connected ? 'success' : 'danger'} dot pulse={status.connected}>
                  MT5 {status.connected ? 'live' : 'reconnecting'}
                </Pill>
              ) : (
                <Pill tone="warning" dot>
                  Simulation
                </Pill>
              )}
              <span className="text-text-tertiary wa-num">{timeAgo(status.lastUpdate)}</span>
            </button>
            <GhostButton onClick={() => setMandateOpen(true)}>
              <Settings2 className="h-3.5 w-3.5" /> Mandate
            </GhostButton>
          </header>

          {status.source === 'simulation' && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-warning/30 bg-background-warning/10 px-3 py-2 text-xs text-text-primary">
              <Activity className="h-4 w-4 text-text-warning" />
              <span>
                {status.detail}. Prices are simulated and orders go to a local paper account.
                {status.error ? ` (${status.error})` : ''}
              </span>
              <button
                className="ml-auto font-semibold text-gold-400 hover:underline"
                onClick={() => setMt5Open(true)}
              >
                Connect MetaTrader 5 →
              </button>
            </div>
          )}

          {/* Account stats */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard
              label="Balance"
              icon={Wallet}
              value={formatMoney(account?.balance, currency)}
              hint={account?.tradeMode ? `${account.tradeMode} account` : undefined}
            />
            <StatCard
              label="Equity"
              icon={Scale}
              value={formatMoney(account?.equity, currency)}
              tone="gold"
            />
            <StatCard
              label="Floating P&L"
              icon={LineChart}
              value={formatMoney(account?.profit, currency)}
              tone={pnlTone(account?.profit)}
            />
            <StatCard
              label="Free margin"
              icon={Gauge}
              value={formatMoney(account?.freeMargin, currency)}
              hint={`Used ${formatMoney(account?.margin, currency)}`}
            />
            <StatCard
              label="Margin level"
              value={marginLevel ? `${marginLevel.toFixed(0)}%` : '—'}
              tone={marginLevel && marginLevel < 200 ? 'down' : 'neutral'}
              hint={account?.leverage ? `Leverage 1:${account.leverage}` : undefined}
            />
            <StatCard
              label="Open positions"
              icon={Users}
              value={`${positions.length} / ${mandate.maxPositions}`}
              hint={`Risk ${mandate.riskPerTradePct}% per trade`}
            />
          </div>

          <Watchlist symbols={watchlist} quotes={quotes} active={symbol} onSelect={setSymbol} />

          {/* Main desk */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="flex min-w-0 flex-col gap-4 xl:col-span-8">
              <Panel
                title={
                  <span className="flex items-center gap-2">
                    {symbol}
                    <span className="text-xs font-normal text-text-tertiary">
                      {timeframe} · {feedIsLive ? 'MetaTrader 5' : 'simulated'}
                    </span>
                  </span>
                }
                actions={
                  <div className="flex gap-0.5 rounded-lg bg-background-secondary p-0.5">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        onClick={() => setTimeframe(tf)}
                        className={cn(
                          'rounded-md px-2 py-0.5 text-[11px] font-medium',
                          tf === timeframe
                            ? 'bg-background-tertiary text-gold-400'
                            : 'text-text-secondary hover:text-text-primary'
                        )}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                }
              >
                <CandleChart
                  candles={candles}
                  digits={specFor(symbol).digits}
                  timeframe={timeframe}
                  bid={quote?.bid}
                  ask={quote?.ask}
                  positions={symbolPositions}
                  height={360}
                />
              </Panel>
              <Panel
                title="Positions"
                subtitle={feedIsLive ? 'From MetaTrader 5' : 'Paper account'}
                className="flex-1"
              >
                <PositionsTable
                  positions={positions}
                  quotes={quotes}
                  currency={currency}
                  source={status.source}
                  onAskAgentToClose={askToClose}
                />
              </Panel>
            </div>

            <div className="flex min-w-0 flex-col gap-4 xl:col-span-4">
              <Panel
                title="Order ticket"
                subtitle={`Size from risk · ${mandate.mode === 'live' ? 'routed to Execution Officer' : mandate.mode === 'simulation' ? 'paper fills' : 'calculator'}`}
              >
                <OrderTicket
                  symbol={symbol}
                  quote={quote}
                  account={account}
                  positions={positions}
                  mandate={mandate}
                  events={events}
                  feedIsLive={feedIsLive}
                  onSendToExecution={sendToExecution}
                />
              </Panel>
              <Panel title="Risk & guard" subtitle="Mandate limits and Akram's law">
                <RiskPanel account={account} positions={positions} mandate={mandate} />
              </Panel>
            </div>
          </div>

          {/* Agents */}
          <Panel
            title="Agents"
            subtitle="Each agent opens a chat session with your mandate, skills and MCP tools attached"
            actions={
              <GhostButton onClick={() => navigate('/agents')}>
                <Users className="h-3.5 w-3.5" /> Manage agents
              </GhostButton>
            }
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {agents.slice(0, 6).map((a) => (
                <AgentCard
                  key={a.id}
                  agent={a}
                  compact
                  launching={launching === a.id}
                  onLaunch={(p) => void launch(a, p)}
                />
              ))}
            </div>
          </Panel>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Panel
              title="Economic calendar"
              subtitle={`High-impact blackout ±${mandate.newsBlackoutMinutes} min`}
            >
              <CalendarPanel
                blackoutMinutes={mandate.newsBlackoutMinutes}
                reportTimezone={mandate.reportTimezone}
                compact
              />
            </Panel>
            <Panel title="Market sessions">
              <SessionClock
                reportTimezone={mandate.reportTimezone}
                serverUtcOffset={mandate.serverUtcOffset}
              />
            </Panel>
            <Panel
              title="Journal"
              actions={<GhostButton onClick={() => navigate('/journal')}>Open journal</GhostButton>}
            >
              <JournalPanel symbol={symbol} limit={4} />
            </Panel>
          </div>

          <p className="text-center text-[11px] text-text-tertiary">
            Trading leveraged products carries a high risk of loss. {APP_NAME} agents can make
            mistakes — keep risk small, prefer demo accounts while testing, and review every live
            order.
          </p>
        </div>
      </div>

      <MandateEditor
        open={mandateOpen}
        onClose={() => setMandateOpen(false)}
        mandate={mandate}
        onSave={setMandate}
        account={account}
      />
      <Modal
        open={mt5Open}
        onClose={() => setMt5Open(false)}
        width="xl"
        title="MetaTrader 5 connection"
        subtitle={status.error ? `Last error: ${status.error}` : status.detail}
      >
        <Mt5ConnectionPanel onDone={() => setMt5Open(false)} />
      </Modal>
    </MainPanelLayout>
  );
}
