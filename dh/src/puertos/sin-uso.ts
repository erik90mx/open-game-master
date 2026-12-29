// Módulos del motor que aquí no se usan: firmas compatibles e inertes.
import type { CatalogModel } from "@/lib/model-registry/catalog-logic";

export type HarnessConfig = {
  id: string;
  binaryPath: string;
  model: string;
  utilityModel: string;
  effort: string;
  utilityEffort: string;
  speed: string;
  utilitySpeed: string;
  images: string;
  imagesVerifiedAt: string;
  campaigns: string;
  maxConcurrent: number;
  turnTimeoutSec: number;
};

export function harnessConfig(): HarnessConfig {
  return {
    id: "",
    binaryPath: "",
    model: "",
    utilityModel: "",
    effort: "",
    utilityEffort: "",
    speed: "",
    utilitySpeed: "",
    images: "off",
    imagesVerifiedAt: "",
    campaigns: "all",
    maxConcurrent: 1,
    turnTimeoutSec: 240,
  };
}

export function harnessContextTokens(_config: HarnessConfig = harnessConfig()): number {
  return 128_000;
}

export type OllamaModelInfo = { contextTokens?: number; parameters?: number } | null;

export async function ollamaModelInfo(_model: string, _baseUrl?: string): Promise<OllamaModelInfo> {
  return null;
}

export async function soleListedModel(_input: { provider: "local" | "custom" | "speech"; baseUrl: string; apiKey?: string }): Promise<string> {
  return "";
}

export async function soleModelListing(_input: {
  provider: "local" | "custom" | "speech";
  baseUrl: string;
  apiKey?: string;
}): Promise<{ id: string; answered: boolean }> {
  return { id: "", answered: false };
}

export function openAiSpeechConfig(): { baseUrl: string; apiKey: string; model: string } {
  return { baseUrl: "", apiKey: "", model: "" };
}

export const KOKORO_RATE = 24_000;

export async function speakKokoro(_input: string, _voice: string, _speed: number, _raw = false): Promise<Buffer> {
  return Buffer.alloc(0);
}

export function kokoroInstalled(_root?: string): boolean {
  return false;
}

export async function kokoroRuntimeFile(_file: string): Promise<string> {
  return "";
}

export const REALTIME_ENDPOINT = "wss://api.openai.com/v1/realtime";
export const REALTIME_VOICES = ["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar"];

export function realtimeVoice(asked: string, fallback: string): string {
  if (REALTIME_VOICES.includes(asked.trim())) return asked.trim();
  return REALTIME_VOICES.includes(fallback) ? fallback : "alloy";
}

export class RealtimeSpeechError extends Error {}

export async function realtimeSpeech(_clip: unknown): Promise<Buffer> {
  throw new RealtimeSpeechError("La voz en tiempo real no está disponible en esta mesa.");
}

export function hostedCatalogModel(_baseUrl: string, _model: string): CatalogModel | null {
  return null;
}

export function hostedContextWindow(_baseUrl: string, _model: string): number | null {
  return null;
}

export function catalogContextWindow(_model: string): number | null {
  return null;
}
