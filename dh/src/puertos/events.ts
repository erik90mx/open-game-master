// Eventos del motor: nuestro SSE solo recibe el aviso lateral sin contenido.
import type { LiveEvent } from '../shared/types.ts';
import { peticionActual } from './peticion.ts';

function publishSide(campaignId: string): void {
  const evento: LiveEvent = { type: 'side' };
  peticionActual().live?.publish(campaignId, evento);
}

export function publishEphemeral(campaignId: string, _type: string, _payload: unknown): void {
  publishSide(campaignId);
}

export function publishPersisted(campaignId: string, _type: string, _payload: unknown): void {
  publishSide(campaignId);
}
