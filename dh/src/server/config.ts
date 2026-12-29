import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  gameUrl: string;
  llmBaseUrl: string;
  llmModel: string;
  llmEffort: string;
  llmApiKey: string | null;
  ttsUrl: string | null;
  ttsVoice: string | null;
  ttsModel: string | null;
  puente: string | null;
}

function clean(value: string | undefined): string {
  return (value ?? '').trim();
}

function readEnvFile(path: string | undefined): Record<string, string> {
  if (!path) return {};
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return {};
  }
  const values: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const cut = line.indexOf('=');
    if (cut <= 0) continue;
    const key = line.slice(0, cut).trim();
    if (key !== 'OPENAI_COMPAT_API_KEY') continue;
    let value = line.slice(cut + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const portValue = Number.parseInt(clean(env.PORT), 10);
  const envFile = readEnvFile(clean(env.LLM_ENV_FILE) || undefined);
  const apiKey = clean(env.LLM_API_KEY) || clean(envFile.OPENAI_COMPAT_API_KEY) || null;
  const ttsUrl = clean(env.TTS_URL);
  const ttsVoice = clean(env.TTS_VOICE);
  const ttsModel = clean(env.TTS_MODEL);
  return {
    port: Number.isFinite(portValue) && portValue > 0 ? portValue : 3006,
    host: clean(env.HOST) || '127.0.0.1',
    // Completa: con una relativa, si borran la carpeta de trabajo, el respaldo de cada hora no termina nunca.
    dataDir: resolve(clean(env.DATA_DIR) || './datos'),
    gameUrl: (clean(env.GAME_URL) || 'http://127.0.0.1:3005').replace(/\/+$/, ''),
    llmBaseUrl: (clean(env.LLM_BASE_URL) || '').replace(/\/+$/, ''),
    llmModel: clean(env.LLM_MODEL) || '',
    llmEffort: clean(env.LLM_EFFORT) || '',
    llmApiKey: apiKey,
    ttsUrl: ttsUrl || null,
    ttsVoice: ttsVoice || null,
    ttsModel: ttsModel || null,
    puente: clean(env.ODM_PUENTE) || fileURLToPath(new URL('../../../data/dh.sock', import.meta.url)),
  };
}

export const config: Config = readConfig();