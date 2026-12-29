import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Rng } from '../src/engine/formula.ts';
import { scriptedLlm } from '../src/gm/llm.ts';
import type { ScriptedLlm, ScriptedStep } from '../src/gm/llm.ts';
import { createApp } from '../src/server/app.ts';
import type { Config } from '../src/server/config.ts';
import { content, fakeGame } from './servidor-fixture.ts';
import type { FakeGame } from './servidor-fixture.ts';
import { openDatabase } from '../src/server/db.ts';
import { createLive } from '../src/server/live.ts';
import type { Puente } from '../src/server/puente-tipos.ts';

export interface TtsCall {
  url: string;
  body: Record<string, unknown>;
}

export interface JuegoApp {
  app: ReturnType<typeof createApp>;
  db: ReturnType<typeof openDatabase>;
  live: ReturnType<typeof createLive>;
  game: FakeGame;
  llm: ScriptedLlm;
  dataDir: string;
  ttsCalls: TtsCall[];
  ttsDelayMs: number;
  fetchCalls: string[];
  cleanup: () => void;
}

export interface JuegoOptions {
  steps?: Array<ScriptedStep | Error>;
  llm?: ScriptedLlm;
  dataDir?: string;
  tts?: boolean;
  ttsDelayMs?: number;
  ttsFail?: boolean;
  rng?: Rng;
  config?: Partial<Config>;
  db?: ReturnType<typeof openDatabase>;
  game?: FakeGame;
  puente?: Puente;
}

export function deterministicRng(): Rng {
  return {
    die(sides: number): number {
      if (sides === 20) return 20;
      return sides;
    },
  };
}

export function makeJuegoApp(options: JuegoOptions = {}): JuegoApp {
  const dataDir = options.dataDir ?? mkdtempSync(join(tmpdir(), 'dh-juego-'));
  const db = options.db ?? openDatabase(':memory:');
  const live = createLive();
  const game = options.game ?? fakeGame();
  const llm = options.llm ?? scriptedLlm(options.steps ?? []);
  const ttsCalls: TtsCall[] = [];
  const fetchCalls: string[] = [];
  const state = { ttsDelayMs: options.ttsDelayMs ?? 0 };
  const baseFetch = game.fetch;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    fetchCalls.push(url);
    if (options.tts !== false && url.startsWith('http://tts.local')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      ttsCalls.push({ url, body });
      if (options.ttsFail) {
        return new Response('caído', { status: 503 });
      }
      if (state.ttsDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, state.ttsDelayMs));
      }
      const audio = Buffer.from(`MP3:${String(body.input ?? '')}`, 'utf8');
      return new Response(new Uint8Array(audio), {
        status: 200,
        headers: { 'content-type': 'audio/mpeg' },
      });
    }
    return baseFetch(input, init);
  }) as typeof fetch;
  const app = createApp({
    db,
    content,
    live,
    llm,
    fetch: fetchImpl,
    puente: options.puente,
    rng: options.rng ?? deterministicRng(),
    config: {
      dataDir,
      ttsUrl: options.tts === false ? null : 'http://tts.local',
      ttsVoice: 'voz',
      ttsModel: 'modelo',
      ...(options.config ?? {}),
    },
  });
  return {
    app,
    db,
    live,
    game,
    llm,
    dataDir,
    ttsCalls,
    get ttsDelayMs() {
      return state.ttsDelayMs;
    },
    set ttsDelayMs(value: number) {
      state.ttsDelayMs = value;
    },
    fetchCalls,
    cleanup: () => {
      live.close();
      try {
        rmSync(dataDir, { recursive: true, force: true });
      } catch {
        // La carpeta temporal pudo quedar en uso por un respaldo.
      }
    },
  };
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeout = 3000,
): Promise<void> {
  const start = Date.now();
  for (;;) {
    if (await predicate()) return;
    if (Date.now() - start > timeout) throw new Error('Tiempo de espera agotado');
    await sleep(5);
  }
}
