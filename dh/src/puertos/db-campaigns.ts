// Partidas del motor: secuencias y lista de miembros sobre nuestras tablas.
import { getDatabase } from './db-core.ts';
import { peticionActual } from './peticion.ts';

export function allocateSeq(campaignId: string): number {
  const row = getDatabase()
    .prepare(`SELECT COALESCE(MAX(seq), 0) AS seq FROM campaign_notes WHERE campaign_id = ?`)
    .get<{ seq: number }>(campaignId);
  return Number(row?.seq ?? 0) + 1;
}

export function listMembers(campaignId: string): Array<{
  userId: string;
  username: string;
  role: 'owner' | 'player';
}> {
  const peticion = peticionActual();
  const campaign = peticion.db.getCampaign(campaignId);
  if (!campaign) return [];
  const fromDoc = new Map(campaign.members.map((member) => [member.userId, member]));
  const ids = [
    ...new Set([
      ...campaign.members.map((member) => member.userId),
      ...peticion.db.listMemberIds(campaignId),
    ]),
  ];
  return ids.map((userId) => ({
    userId,
    username: fromDoc.get(userId)?.name ?? '',
    role: userId === campaign.ownerId ? 'owner' : 'player',
  }));
}
