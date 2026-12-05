import { NotebookPen } from 'lucide-react';
import { MainPanelLayout } from '../Layout/MainPanelLayout';
import { useMandate } from '../../trading/mandate';
import { JournalPanel } from '../trading/JournalPanel';
import { CalendarPanel } from '../trading/CalendarPanel';
import { SessionClock } from '../trading/SessionClock';
import { Panel } from '../trading/ui';

export default function JournalView() {
  const [mandate] = useMandate();
  return (
    <MainPanelLayout backgroundColor="bg-background-secondary">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-5 pb-8 pt-2">
          <header className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-400/10">
              <NotebookPen className="h-5 w-5 text-gold-400" />
            </div>
            <div>
              <h1 className="text-lg font-semibold">Journal &amp; calendar · السجل والتقويم</h1>
              <p className="text-xs text-text-tertiary">
                Every idea, trade, skip and lesson — and the scheduled releases that can invalidate
                a setup.
              </p>
            </div>
          </header>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <Panel title="Trading journal" className="xl:col-span-8">
              <JournalPanel symbol={mandate.primarySymbol} showStats />
            </Panel>
            <div className="flex flex-col gap-4 xl:col-span-4">
              <Panel
                title="Economic calendar"
                subtitle={`Blackout ±${mandate.newsBlackoutMinutes} min around high-impact events`}
              >
                <CalendarPanel
                  blackoutMinutes={mandate.newsBlackoutMinutes}
                  reportTimezone={mandate.reportTimezone}
                />
              </Panel>
              <Panel title="Market sessions">
                <SessionClock
                  reportTimezone={mandate.reportTimezone}
                  serverUtcOffset={mandate.serverUtcOffset}
                />
              </Panel>
            </div>
          </div>
        </div>
      </div>
    </MainPanelLayout>
  );
}
