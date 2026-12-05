import {
  Bot,
  Clock,
  Cpu,
  History,
  LayoutDashboard,
  MessageSquarePlus,
  NotebookPen,
  Plug,
  Settings,
  Terminal,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { IntlShape, MessageDescriptor } from 'react-intl';
import { defineMessages } from '../i18n';

export interface NavItem {
  id: string;
  path: string;
  label: string;
  icon: LucideIcon;
}

/** Top-level nav items (excluding Settings which is pinned to the bottom). */
export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'agents', path: '/agents', label: 'Agents', icon: Bot },
  { id: 'home', path: '/', label: 'New Chat', icon: MessageSquarePlus },
  { id: 'journal', path: '/journal', label: 'Journal', icon: NotebookPen },
  { id: 'mt5', path: '/mt5', label: 'MT5 Console', icon: Terminal },
  { id: 'localAi', path: '/local-ai', label: 'Local AI', icon: Cpu },
  { id: 'extensions', path: '/extensions', label: 'MCP Servers', icon: Plug },
  { id: 'scheduler', path: '/schedules', label: 'Automations', icon: Clock },
  { id: 'sessions', path: '/sessions', label: 'Session History', icon: History },
];

/** Settings is rendered separately, pinned to the bottom of the sidebar. */
export const SETTINGS_NAV_ITEM: NavItem = {
  id: 'settings',
  path: '/settings',
  label: 'Settings',
  icon: Settings,
};

// Translation descriptors for nav labels. Kept here next to NAV_ITEMS so the two
// stay in sync.
const navItemMessages = defineMessages({
  dashboard: {
    id: 'navigation.itemDashboard',
    defaultMessage: 'Dashboard',
  },
  agents: {
    id: 'navigation.itemAgents',
    defaultMessage: 'Agents',
  },
  journal: {
    id: 'navigation.itemJournal',
    defaultMessage: 'Journal',
  },
  mt5: {
    id: 'navigation.itemMt5',
    defaultMessage: 'MT5 Console',
  },
  localAi: {
    id: 'navigation.itemLocalAi',
    defaultMessage: 'Local AI',
  },
  home: {
    id: 'navigation.itemHome',
    defaultMessage: 'New Chat',
  },
  recipes: {
    id: 'navigation.itemRecipes',
    defaultMessage: 'Recipes',
  },
  skills: {
    id: 'navigation.itemSkills',
    defaultMessage: 'Skills',
  },
  apps: {
    id: 'navigation.itemApps',
    defaultMessage: 'Apps',
  },
  scheduler: {
    id: 'navigation.itemAutomations',
    defaultMessage: 'Automations',
  },
  extensions: {
    id: 'navigation.itemMcpServers',
    defaultMessage: 'MCP Servers',
  },
  sessions: {
    id: 'navigation.itemSessions',
    defaultMessage: 'Session History',
  },
  settings: {
    id: 'navigation.itemSettings',
    defaultMessage: 'Settings',
  },
});

const NAV_ITEM_MESSAGES: Record<string, MessageDescriptor> = navItemMessages;

/** Format a NavItem's label using the provided intl instance, falling back to `item.label`. */
export function getNavItemLabel(item: NavItem, intl: IntlShape): string {
  const descriptor = NAV_ITEM_MESSAGES[item.id];
  return descriptor ? intl.formatMessage(descriptor) : item.label;
}
