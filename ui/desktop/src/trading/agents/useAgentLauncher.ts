import { useCallback, useState } from 'react';
import { toast } from 'react-toastify';
import { useConfig } from '../../components/ConfigContext';
import { useNavigation } from '../../hooks/useNavigation';
import { useMandate } from '../mandate';
import { useFeedPreferences } from '../market/useMarketFeed';
import { isBrowserPreview } from '../branding';
import { errorMessage } from '../../utils/conversionUtils';
import { launchAgent, resolveAgentExtensions } from './launchAgent';
import type { TradingAgent } from './types';

export function useAgentLauncher() {
  const { extensionsList } = useConfig();
  const [mandate] = useMandate();
  const [prefs] = useFeedPreferences();
  const setView = useNavigation();
  const [launching, setLaunching] = useState<string | null>(null);

  const ctx = { mandate, extensions: extensionsList, mt5ExtensionName: prefs.mt5Extension };

  const launch = useCallback(
    async (agent: TradingAgent, prompt?: string) => {
      if (isBrowserPreview()) {
        toast.info(`Preview mode: in the desktop app this opens a chat with ${agent.name}.`);
        return;
      }
      const { warnings } = resolveAgentExtensions(agent, ctx);
      warnings.forEach((w) => toast.warn(w));
      setLaunching(agent.id);
      try {
        await launchAgent(agent, { ...ctx, setView }, prompt);
      } catch (error) {
        toast.error(`Could not start ${agent.name}: ${errorMessage(error)}`);
      } finally {
        setLaunching(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mandate, extensionsList, prefs.mt5Extension, setView]
  );

  return { launch, launching, ctx };
}
