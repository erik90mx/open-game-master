// Puertas del motor adaptadas a la sesión y las partidas de esta mesa.
import type { Campaign, User } from '../shared/types.ts';
import { peticionActual } from './peticion.ts';

interface MemberContext {
  user: User;
  campaign: Campaign;
}

export async function requireMember(
  campaignId: string,
  _request?: Request,
): Promise<MemberContext | Response> {
  const peticion = peticionActual();
  const user = peticion.user;
  if (!user) {
    return Response.json({ error: 'Necesitas iniciar sesión.' }, { status: 401 });
  }
  const campaign = peticion.db.getCampaign(campaignId);
  if (!campaign || !peticion.db.isMember(campaignId, user.id)) {
    return Response.json({ error: 'La partida no existe.' }, { status: 404 });
  }
  peticion.campaignId = campaignId;
  return { user, campaign };
}

export function isErrorResponse(value: MemberContext | Response): value is Response {
  return value instanceof Response;
}

export function steersStory(context: MemberContext): boolean {
  return context.user.id === context.campaign.ownerId;
}

export async function requireVoice(
  campaignId: string,
  request?: Request,
): Promise<MemberContext | Response> {
  return requireMember(campaignId, request);
}
