import type { ReactNode } from 'react';
import type { MesaInicio } from '../../web/pages/MesasInicio.tsx';

export function pickContinue(campaigns: MesaInicio[]): MesaInicio | null;
export function ScreenBackdrop(props: { campaign: MesaInicio }): ReactNode;
export function ContinueHero(props: { campaign: MesaInicio; userId: string }): ReactNode;
export function RecapPanel(props: { campaign: MesaInicio }): ReactNode;
export function YourTables(props: {
  campaigns: MesaInicio[];
  userId: string;
  onNewCampaign?: () => void;
}): ReactNode;
