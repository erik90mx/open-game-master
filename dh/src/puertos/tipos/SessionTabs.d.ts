import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type PanelTab =
  | 'dm'
  | 'lead'
  | 'party'
  | 'battle'
  | 'map'
  | 'story'
  | 'notes'
  | 'chat'
  | 'world'
  | 'context'
  | 'settings';

export type PanelTabDef = [PanelTab, string, LucideIcon, string];
export type SubTabDef<T extends string> = [T, string, LucideIcon];
export type MobileView = 'chat' | 'panel';
export type StorySection =
  | 'story'
  | 'sessions'
  | 'codex'
  | 'quests'
  | 'news'
  | 'secrets'
  | 'clocks'
  | 'timeline'
  | 'facts'
  | 'log'
  | 'transcript';
export type PartySection = 'party' | 'bonds' | 'factions' | 'market';

export interface TableTabInput {
  hasBattleMap: boolean;
  mapsEnabled: boolean;
  hasSettings: boolean;
  secretStory: boolean;
  adjudicates: boolean;
  isLead: boolean;
}

export function buildPanelTabs(
  t: (key: string, vars?: Record<string, string | number>) => string,
  input: TableTabInput,
): PanelTabDef[];

export function SubTabs<T extends string>(props: {
  tabs: SubTabDef<T>[];
  value: T;
  onChange: (next: T) => void;
}): ReactNode;

export function BottomTabBar(props: {
  tabs: PanelTabDef[];
  mobileView: MobileView;
  panelTab: PanelTab;
  onSelectChat: () => void;
  onSelectPanel: (tab: PanelTab) => void;
  chatUnread: number;
  pendingCount: number;
  storyDue: boolean;
  steersStory: boolean;
}): ReactNode;

export function tabAccentClass(tab: PanelTab, active: boolean): string;
export function tabBadgeClass(tab: PanelTab): string;

export function useSessionTabs(input: {
  chatTarget: string | null;
  battleMap?: unknown;
  isLead: boolean;
}): {
  panelTab: PanelTab;
  setPanelTab: (tab: PanelTab) => void;
  mobileView: MobileView;
  setMobileView: (view: MobileView) => void;
};
