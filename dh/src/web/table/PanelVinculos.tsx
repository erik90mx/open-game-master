import { BondsPanel } from '@/app/campaigns/[campaignId]/BondsPanel';
import { useMesa } from '../store/mesa.tsx';
import { claveRefresco } from './pestanas.ts';

export function PanelVinculos() {
  const { id, view, me } = useMesa();
  const clave = claveRefresco(view ?? null);
  const sheets = (view?.characters ?? []).map(({ character }) => ({
    id: character.id,
    name: character.name,
    userId: character.userId,
    isCompanion: false,
    ...(character.status === 'dead' || character.status === 'retired'
      ? { deathSaves: { dead: true } }
      : {}),
  }));
  return (
    <BondsPanel
      campaignId={id}
      refreshKey={clave}
      sheets={sheets}
      meUserId={me?.id ?? ''}
      livingVersion={0}
    />
  );
}
