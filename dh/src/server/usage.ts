// idiomas: no en este archivo
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  LlmError,
  type ChatMessage,
  type ChatOptions,
  type ChatResult,
  type Llm,
} from '../gm/llm.ts';
import { destino, PAGO_SOLO_ADMINS } from '../gm/destino.ts';
import { getGlobalConfig } from '../puertos/ajustes.ts';
import type { Database } from './db.ts';
import { PUENTE_INERTE, type Puente } from './puente-tipos.ts';

export interface UsageScope {
  campaignId?: string | null;
  userId?: string;
  purpose?: string;
}

export const usageScope = new AsyncLocalStorage<UsageScope>();

export function withUsageScope<T>(scope: UsageScope, fn: () => T): T {
  return usageScope.run(scope, fn);
}

export function pagoPermitido(puente: Puente, userId: string | null | undefined): boolean {
  if (getGlobalConfig().sharedHost.paidAi !== 'admins') return true;
  return userId !== null && userId !== undefined && puente.admins().has(userId);
}

function detectPurpose(messages: ChatMessage[]): string {
  const system = messages.find((message) => message.role === 'system')?.content ?? '';
  if (system.includes('Preparas una campaña')) return 'plan';
  if (system.includes('Llevas la memoria')) return 'memoria';
  if (system.includes('Ayudas a un jugador a completar su personaje')) return 'personaje';
  if (system.includes('Ayudas a los jugadores')) return 'sugerencias';
  return 'turno';
}

export function trackedLlm(base: Llm, db: Database, puente: Puente = PUENTE_INERTE): Llm {
  return {
    async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
      const started = Date.now();
      const scope = usageScope.getStore();
      const campana = scope?.campaignId ? db.getCampaign(scope.campaignId) : null;
      const userId = campana?.ownerId ?? scope?.userId ?? null;
      const papel = opts.role === 'utility' ? 'utility' : 'story';
      await puente.actualiza();
      let opciones = opts;
      if (!pagoPermitido(puente, userId)) {
        const resuelto = destino(papel);
        if (resuelto.pagado) {
          if (papel === 'utility') {
            const narrador = destino('story');
            const otro =
              narrador.proveedor !== resuelto.proveedor ||
              narrador.baseUrl !== resuelto.baseUrl ||
              narrador.model !== resuelto.model;
            if (otro && !narrador.pagado) opciones = { ...opts, role: 'story' };
            else throw new LlmError(PAGO_SOLO_ADMINS, { retry: false });
          } else {
            throw new LlmError(PAGO_SOLO_ADMINS, { retry: false });
          }
        }
        opciones = { ...opciones, permite: (otro) => !otro.pagado };
      }
      let result: ChatResult | undefined;
      try {
        result = await base.chat(messages, opciones);
        return result;
      } finally {
        const ms = result?.ms ?? Math.max(0, Date.now() - started);
        let modeloReal = result?.model;
        if (!modeloReal) {
          try {
            modeloReal = destino(papel).model;
          } catch {
            modeloReal = '';
          }
        }
        try {
          db.recordUsage({
            campaignId: scope?.campaignId ?? null,
            purpose: opts.purpose?.trim() || scope?.purpose || detectPurpose(messages),
            model: modeloReal ?? null,
            prompt: result?.usage.prompt ?? 0,
            completion: result?.usage.completion ?? 0,
            ms,
          });
        } catch {
          // Un fallo al anotar el uso no rompe la partida.
        }
        if (result) {
          puente.uso({
            campaignId: scope?.campaignId ?? null,
            userId,
            kind: 'text',
            role: papel,
            backend: result.backend ?? 'custom',
            model: modeloReal ?? '',
            paid: result.pagado ?? false,
            inputTokens: result.usage.prompt,
            outputTokens: result.usage.completion,
            durationMs: ms,
          });
        }
      }
    },
  };
}
