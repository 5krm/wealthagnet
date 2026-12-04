import GooseLogo from './GooseLogo';
import AnimatedIcons from './AnimatedIcons';
import { WealthAgentLogo } from './trading/ui';
import { ChatState } from '../types/chatState';
import { defineMessages, useIntl } from '../i18n';

interface LoadingGooseProps {
  message?: string;
  chatState?: ChatState;
}

const i18n = defineMessages({
  loadingConversation: {
    id: 'loadingGoose.loadingConversation',
    defaultMessage: 'loading conversation...',
  },
  thinking: {
    id: 'loadingGoose.thinking',
    defaultMessage: 'WealthAgent is thinking…',
  },
  streaming: {
    id: 'loadingGoose.streaming',
    defaultMessage: 'WealthAgent is working on it…',
  },
  waiting: {
    id: 'loadingGoose.waiting',
    defaultMessage: 'WealthAgent is waiting…',
  },
  compacting: {
    id: 'loadingGoose.compacting',
    defaultMessage: 'WealthAgent is compacting the conversation...',
  },
  idle: {
    id: 'loadingGoose.idle',
    defaultMessage: 'WealthAgent is working on it…',
  },
  restartingAgent: {
    id: 'loadingGoose.restartingAgent',
    defaultMessage: 'restarting session...',
  },
});

/** WealthAgent mark with a soft gold pulse, used while the agent works. */
const WealthPulse = ({ fast = false }: { fast?: boolean }) => (
  <span className="relative inline-flex h-4 w-4 flex-shrink-0 items-center justify-center">
    <span
      className={`absolute inset-0 rounded-full bg-gold-400/30 ${fast ? 'animate-ping' : 'animate-pulse'}`}
    />
    <WealthAgentLogo className="relative h-4 w-4" />
  </span>
);

const STATE_ICONS: Record<ChatState, React.ReactNode> = {
  [ChatState.LoadingConversation]: <WealthPulse />,
  [ChatState.Thinking]: <WealthPulse />,
  [ChatState.Streaming]: <WealthPulse fast />,
  [ChatState.WaitingForUserInput]: (
    <AnimatedIcons className="flex-shrink-0" cycleInterval={600} variant="waiting" />
  ),
  [ChatState.Compacting]: <WealthPulse />,
  [ChatState.Idle]: <GooseLogo size="small" hover={false} />,
  [ChatState.RestartingAgent]: <WealthPulse />,
};

const STATE_MESSAGE_KEYS: Record<ChatState, keyof typeof i18n> = {
  [ChatState.LoadingConversation]: 'loadingConversation',
  [ChatState.Thinking]: 'thinking',
  [ChatState.Streaming]: 'streaming',
  [ChatState.WaitingForUserInput]: 'waiting',
  [ChatState.Compacting]: 'compacting',
  [ChatState.Idle]: 'idle',
  [ChatState.RestartingAgent]: 'restartingAgent',
};

const LoadingGoose = ({ message, chatState = ChatState.Idle }: LoadingGooseProps) => {
  const intl = useIntl();
  const displayMessage = message || intl.formatMessage(i18n[STATE_MESSAGE_KEYS[chatState]]);
  const icon = STATE_ICONS[chatState];

  return (
    <div className="w-full animate-fade-slide-up">
      <div
        data-testid="loading-indicator"
        className="flex items-center gap-2 text-xs text-text-primary py-2"
      >
        {icon}
        {displayMessage}
      </div>
    </div>
  );
};

export default LoadingGoose;
