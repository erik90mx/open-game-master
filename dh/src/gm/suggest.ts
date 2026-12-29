// idiomas: no en este archivo
import type { Game } from '../engine/game.ts';
import type { Message } from '../shared/types.ts';
import type { ChatMessage, ChatResult, Llm, ToolDef } from './llm.ts';
import { loadPrompt } from './context.ts';
import { bloqueIdioma, idiomaDeCampana, recordatorioIdioma } from './idioma.ts';

const MAX_SUGGESTIONS = 3;
const MAX_LENGTH = 90;

export const SUGGEST_TOOL: ToolDef = {
  name: 'sugerir',
  description:
    'Da tres sugerencias a los jugadores y termina el turno; no la uses si esperas una tirada.',
  parameters: {
    type: 'object',
    properties: {
      opciones: {
        type: 'array',
        items: { type: 'string' },
        minItems: 1,
        maxItems: 3,
        description: 'Hasta tres acciones distintas en primera persona.',
      },
    },
    required: ['opciones'],
  },
};

export interface SuggestDeps {
  llm: Llm;
  effort?: string;
  update<T>(id: string, fn: (g: Game) => T): T | void;
  load(id: string): Game;
  messages(id: string): Message[];
}

function messageStamp(messages: Message[]): string {
  const last = messages[messages.length - 1];
  return `${messages.length}:${last?.id ?? ''}:${last?.seq ?? ''}`;
}

function recentBeats(messages: Message[]): string {
  const beats: Array<{ players: string[]; narration: string }> = [];
  let players: string[] = [];
  for (const message of messages) {
    if ((message as Message & { undone?: boolean }).undone) continue;
    if (message.kind === 'player') {
      const text = message.text?.trim();
      if (text) players.push(text);
    } else if (message.kind === 'gm') {
      const text = message.text?.trim();
      if (!text) continue;
      beats.push({ players, narration: text });
      players = [];
    }
  }
  return beats
    .slice(-2)
    .map((beat) => {
      const parts: string[] = [];
      if (beat.players.length > 0) parts.push(`Jugadores: ${beat.players.join(' ')}`);
      parts.push(`Narración: ${beat.narration}`);
      return parts.join('\n');
    })
    .join('\n\n');
}

function sceneInfo(g: Game): string {
  const scene = g.c.scene;
  const place = scene.place?.trim() || scene.title?.trim() || '(sin lugar)';
  const pcs = [...g.pcs.values()]
    .filter((pc) => pc.status === 'alive' || pc.status === 'down')
    .map((pc) => {
      const cls = g.ix.cls(pc.classId)?.name ?? pc.classId;
      return `${pc.name} (${cls})`;
    });
  const adversaries = scene.adversaries
    .filter((adversary) => !adversary.defeated && adversary.hp > 0)
    .map((adversary) => adversary.name);
  return [
    `Lugar: ${place}`,
    `Personajes: ${pcs.length > 0 ? pcs.join(', ') : 'ninguno'}`,
    `Adversarios vivos: ${adversaries.length > 0 ? adversaries.join(', ') : 'ninguno'}`,
  ].join('\n');
}

function parseArgs(call: { arguments: string }): Record<string, unknown> {
  try {
    const parsed = JSON.parse(call.arguments || '{}') as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function cleanOptions(result: ChatResult): string[] {
  const call = result.calls.find((entry) => entry.name === 'sugerir') ?? result.calls[0];
  let raw: unknown;
  if (call) {
    const args = parseArgs(call);
    raw = args.opciones ?? args.options ?? args.suggestions;
  }
  if (raw === undefined && result.text?.trim()) {
    try {
      const parsed = JSON.parse(result.text) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        raw = record.opciones ?? record.options ?? record.suggestions;
      }
    } catch {
      raw = result.text.split(/\n|;/);
    }
  }
  let values: unknown[];
  if (Array.isArray(raw)) values = raw;
  else if (typeof raw === 'string') values = raw.split(/\n|;/);
  else values = [];
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const clean = value.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length > MAX_LENGTH) continue;
    out.push(clean);
    if (out.length >= MAX_SUGGESTIONS) break;
  }
  return out;
}

export async function updateSuggestions(
  deps: SuggestDeps,
  id: string,
  valid?: () => boolean,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    if (signal?.aborted) return false;
    const start = deps.load(id);
    if (start.c.turn.status !== 'idle' || start.c.turn.suggestions.length > 0) return false;
    const idioma = idiomaDeCampana(start.c);
    const startStamp = messageStamp(deps.messages(id));
    const baseUser = [
      sceneInfo(start),
      '',
      'Lo último que pasó:',
      recentBeats(deps.messages(id)) || '(todavía nada)',
      '',
      'Propón hasta tres sugerencias con la herramienta sugerir.',
    ].join('\n');
    const reminder = recordatorioIdioma(idioma);
    const user = reminder ? `${baseUser}\n\n${reminder}` : baseUser;
    const idiomaBlock = bloqueIdioma(idioma);
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: idiomaBlock
          ? `${loadPrompt('sugerencias')}\n\n${idiomaBlock}`
          : loadPrompt('sugerencias'),
      },
      { role: 'user', content: user },
    ];
    const result = await deps.llm.chat(messages, {
      tools: [SUGGEST_TOOL],
      ...(deps.effort !== undefined ? { effort: deps.effort } : {}),
      ...(signal !== undefined ? { signal } : {}),
      maxMs: 90_000,
      purpose: 'sugerencias',
      role: 'utility',
    });
    if (signal?.aborted) return false;
    const options = cleanOptions(result);
    if (options.length === 0) return false;
    if (valid && !valid()) return false;
    const now = deps.load(id);
    if (now.c.turn.status !== 'idle' || now.c.turn.suggestions.length > 0) return false;
    if (messageStamp(deps.messages(id)) !== startStamp) return false;
    let saved = false;
    deps.update(id, (fresh) => {
      if (fresh.c.turn.status !== 'idle' || fresh.c.turn.suggestions.length > 0) return false;
      fresh.c.turn.suggestions = options;
      saved = true;
      return true;
    });
    return saved;
  } catch {
    return false;
  }
}

