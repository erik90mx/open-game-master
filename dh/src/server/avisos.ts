import type { Campaign } from '../shared/types.ts';
import type { LiveHub } from './live.ts';
import type { Aviso, Puente } from './puente-tipos.ts';
import { traductorDe } from '../idiomas/servidor.ts';

function ignorarPromesa(resultado: unknown): void {
  if (resultado && typeof (resultado as { then?: unknown }).then === 'function') {
    void Promise.resolve(resultado as PromiseLike<unknown>).catch(() => undefined);
  }
}

/** Llama al puente sin esperar su respuesta y sin dejar que un fallo afecte a la partida. */
export function enviarAvisos(puente: Puente, avisos: Aviso[]): void {
  if (avisos.length === 0) return;
  try {
    ignorarPromesa(puente.avisa(avisos));
  } catch {
    // El puente es best-effort: la partida sigue aunque no esté disponible.
  }
}

export function marcarVistos(puente: Puente, userId: string, campaignId: string): void {
  try {
    ignorarPromesa(puente.vistos(userId, campaignId));
  } catch {
    // El puente es best-effort: la partida sigue aunque no esté disponible.
  }
}

export function avisarMiembros(
  puente: Puente,
  live: LiveHub,
  campaign: Campaign,
  kind: string,
  body: string,
  href: string,
): void {
  const destinatarios: string[] = [];
  const vistos = new Set<string>();
  for (const member of campaign.members) {
    const userId = member.userId;
    if (vistos.has(userId)) continue;
    vistos.add(userId);
    if (live.conectado(campaign.id, userId)) continue;
    destinatarios.push(userId);
  }
  if (destinatarios.length === 0) return;
  const texto = traductorDe(campaign.language ?? 'es').linea(body);
  const avisos: Aviso[] = destinatarios.map((userId) => ({
    userId,
    kind,
    body: texto,
    href,
    campaignId: campaign.id,
  }));
  enviarAvisos(puente, avisos);
}
