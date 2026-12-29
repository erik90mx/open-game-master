// La campaña de la que sale una tarjeta para compartir.
import { createContext, createElement, useContext } from 'react';
import type { ReactNode } from 'react';

export type ShareWhere = { campaignId: string; campaignName: string };

const ShareContext = createContext<ShareWhere | null>(null);

export function ShareCampaignProvider({ value, children }: { value: ShareWhere | null; children?: ReactNode }) {
  return createElement(ShareContext.Provider, { value }, children);
}

export function useShareCampaign(): ShareWhere | null {
  return useContext(ShareContext);
}
