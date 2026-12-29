import type { ReactNode } from 'react';

export function OverworldPanel(props: {
  campaignId: string;
  genre: string;
  steersStory: boolean;
  visible?: boolean;
  placesKey?: string;
  workshop?: boolean;
  realmsKey?: number;
  regionVersions?: Record<string, number>;
  viewAs?: 'player';
  livingVersion?: number;
}): ReactNode;
