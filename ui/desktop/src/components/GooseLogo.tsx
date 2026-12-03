import { cn } from '../utils';
import { WealthAgentLogo } from './trading/ui';

interface GooseLogoProps {
  className?: string;
  size?: 'default' | 'small';
  hover?: boolean;
}

/** App logo (kept under its upstream name so existing imports keep working). */
export default function GooseLogo({ className = '', size = 'default' }: GooseLogoProps) {
  return <WealthAgentLogo className={cn(className, size === 'small' ? 'w-8 h-8' : 'w-16 h-16')} />;
}
