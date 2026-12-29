import { BottomTabBar, type PanelTabDef } from '@/app/campaigns/[campaignId]/SessionTabs';
import { esPestana, type PestanaMesa } from './pestanas.ts';

export interface BarraTabBarProps {
  tabs: PanelTabDef[];
  panelActivo: PestanaMesa | null;
  onMesa: () => void;
  onPanel: (tab: PestanaMesa) => void;
  chatUnread: number;
  pendingCount: number;
  steersStory: boolean;
}

export function BarraTabBar({
  tabs,
  panelActivo,
  onMesa,
  onPanel,
  chatUnread,
  pendingCount,
  steersStory,
}: BarraTabBarProps) {
  return (
    <BottomTabBar
      tabs={tabs}
      mobileView={panelActivo ? 'panel' : 'chat'}
      panelTab={panelActivo ?? 'party'}
      onSelectChat={onMesa}
      onSelectPanel={(tab) => {
        if (esPestana(tab)) onPanel(tab);
      }}
      chatUnread={chatUnread}
      pendingCount={pendingCount}
      storyDue={false}
      steersStory={steersStory}
    />
  );
}

