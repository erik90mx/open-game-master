import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { speechVoice, ttsBackend, type TtsBackend } from '@/lib/tts-backend';
import { closeLiveNarration, liveNarrationStream, openLiveNarration, pushLiveNarration, renderSpeech } from '@/lib/tts-render';
import { planSpeech, speechRequests, speechText } from '@/lib/tts-segments';
import { customBackendIsPaid } from '@/lib/model-client';
import type { Config } from './config.ts';
import { PAGO_SOLO_ADMINS } from '../gm/destino.ts';
import { HttpError } from './http.ts';
import type { Puente } from './puente-tipos.ts';
import { pagoPermitido } from './usage.ts';
export const VOICE_MAX_BYTES = 300 * 1024 * 1024;
export const VOICE_UNAVAILABLE = 'La voz no está disponible ahora.';
export function pruneVoiceCache(dataDir: string, maxBytes = VOICE_MAX_BYTES): void {
  const dir = join(dataDir, 'voz');
  if (!existsSync(dir)) return;
  const entries = readdirSync(dir)
    .filter((name) => name.endsWith('.mp3'))
    .flatMap((name) => {
      const path = join(dir, name);
      try {
        const stat = statSync(path);
        return [{ path, size: stat.size, mtime: stat.mtimeMs, name }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
  let total = entries.reduce((sum, entry) => sum + entry.size, 0);
  for (const entry of entries) {
    if (total <= maxBytes) break;
    try {
      unlinkSync(entry.path);
      total -= entry.size;
    } catch {
      /* Otro proceso pudo borrarlo antes. */
    }
  }
}
export interface VoiceDeps { config: Config; dataDir?: string; puente: Puente; }
export function vozDisponible(backend: TtsBackend = ttsBackend()): boolean {
  return backend.provider !== 'off' && !backend.builtin && Boolean(backend.v1);
}
export class VoiceService {
  private readonly dataDir: string;
  private readonly puente: Puente;
  constructor(deps: VoiceDeps) {
    this.dataDir = deps.dataDir ?? deps.config.dataDir;
    this.puente = deps.puente;
  }
  async disponible(): Promise<boolean> {
    await this.puente.actualiza();
    return vozDisponible();
  }
  async audio(
    campaignId: string,
    messageId: string,
    text: string,
    ownerId: string,
  ): Promise<{ file: string } | { stream: ReadableStream<Uint8Array> }> {
    await this.puente.actualiza();
    const backend = ttsBackend();
    const model = backend.model;
    const vozReal = speechVoice(backend.defaultVoice, backend);
    const clean = speechText(text);
    const requests = speechRequests(planSpeech(clean, { narratorVoice: vozReal, cast: [], lines: [] }));
    if (requests.length === 0) throw new HttpError(400, 'El mensaje no tiene texto para leer.');
    if (!vozDisponible(backend)) throw new HttpError(503, VOICE_UNAVAILABLE);
    const pagado = backend.provider === 'openai' && customBackendIsPaid(backend.v1, backend.apiKey);
    if (pagado && !pagoPermitido(this.puente, ownerId)) {
      throw new HttpError(403, PAGO_SOLO_ADMINS);
    }
    const hash = createHash('sha256')
      .update(`${clean}\u0000${backend.v1}\u0000${model}\u0000${vozReal}`)
      .digest('hex');
    const dir = join(this.dataDir, 'voz');
    const file = join(dir, `${hash}.mp3`);
    if (existsSync(file)) return { file };
    const existing = liveNarrationStream(campaignId, messageId);
    if (existing) return { stream: existing };
    mkdirSync(dir, { recursive: true });
    const live = openLiveNarration(campaignId, messageId);
    const stream = liveNarrationStream(campaignId, messageId)!;
    const inicio = Date.now();
    let resolveFirst!: (ok: boolean) => void;
    const first = new Promise<boolean>((resolve) => {
      resolveFirst = resolve;
    });
    let seen = false;
    const finish = async (): Promise<void> => {
      const tmp = `${file}.${randomUUID()}.tmp`;
      try {
        const clips = await renderSpeech(requests, backend, (part) => {
          pushLiveNarration(live, part);
          if (!seen) {
            seen = true;
            resolveFirst(true);
          }
        });
        writeFileSync(tmp, Buffer.concat(clips));
        renameSync(tmp, file);
        this.puente.uso({
          campaignId,
          userId: ownerId,
          kind: 'tts',
          role: 'narration',
          backend: backend.provider,
          model,
          paid: pagado,
          units: clean.length,
          durationMs: Math.max(0, Date.now() - inicio),
        });
        pruneVoiceCache(this.dataDir);
        closeLiveNarration(messageId, live, 'done');
      } catch {
        try {
          unlinkSync(tmp);
        } catch {
          /* Sin temporal que borrar. */
        }
        closeLiveNarration(messageId, live, 'failed');
        resolveFirst(false);
      }
    };
    void finish();
    if (!(await first)) throw new HttpError(503, VOICE_UNAVAILABLE);
    return { stream };
  }
}
export function createVoice(deps: VoiceDeps): VoiceService {
  return new VoiceService(deps);
}
