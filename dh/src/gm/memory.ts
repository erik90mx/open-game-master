// idiomas: no en este archivo
import type { Game } from '../engine/game.ts';
import type { Message } from '../shared/types.ts';
import { withRetry } from './llm.ts';
import type { ChatMessage, Llm } from './llm.ts';
import { cleanProse } from './prose.ts';
import { estimate, loadPrompt, messageLine } from './context.ts';
import { bloqueIdioma, idiomaDeCampana, recordatorioIdioma } from './idioma.ts';
import { NOMBRE_IDIOMA } from '../idiomas/idioma.ts';

export const MEMORY_LIMIT = 24_000;
export const MEMORY_KEEP = 12_000;

export interface MemoryDeps {
  llm: Llm;
  update<T>(id: string, fn: (g: Game) => T): T | void;
  load(id: string): Game;
  messages(id: string): Message[];
  delays?: { busy: number[]; fail: number[] };
  sleep?: (ms: number) => Promise<void> | void;
}

export interface MemoryGroup {
  messages: Message[];
  text: string;
  tokens: number;
  lastSeq: number;
}

function unsummarized(messages: Message[], g: Game): Message[] {
  const since = g.c.secret?.summaryUpTo ?? 0;
  return messages
    .filter((message) => message.kind !== 'aside')
    .filter((message) => since === 0 || message.seq > since)
    .filter((message) => !(message as Message & { undone?: boolean }).undone)
    .sort((a, b) => a.seq - b.seq);
}

export function memoryGroups(messages: Message[], g: Game): MemoryGroup[] {
  const groups: MemoryGroup[] = [];
  let current: Message[] = [];
  const flush = (): void => {
    if (current.length === 0) return;
    const text = current.map((message) => messageLine(message, g)).join('\n');
    groups.push({
      messages: current,
      text,
      tokens: estimate(text),
      lastSeq: current[current.length - 1]!.seq,
    });
    current = [];
  };
  for (const message of unsummarized(messages, g)) {
    if (message.kind === 'player' && current.length > 0) flush();
    current.push(message);
  }
  flush();
  return groups;
}

export function memoryTokens(messages: Message[], g: Game): number {
  return memoryGroups(messages, g).reduce((sum, group) => sum + group.tokens, 0);
}

export function needsMemory(messages: Message[], g: Game): boolean {
  return memoryTokens(messages, g) > MEMORY_LIMIT;
}

export function memoryCut(messages: Message[], g: Game): { groups: MemoryGroup[]; cutSeq: number; remaining: number } {
  const groups = memoryGroups(messages, g);
  const total = groups.reduce((sum, group) => sum + group.tokens, 0);
  let remaining = total;
  let count = 0;
  while (count < groups.length && remaining > MEMORY_KEEP) {
    remaining -= groups[count]!.tokens;
    count += 1;
  }
  const chosen = groups.slice(0, count);
  const cutSeq = chosen.length > 0 ? chosen[chosen.length - 1]!.lastSeq : (g.c.secret?.summaryUpTo ?? 0);
  return { groups: chosen, cutSeq, remaining };
}

const running = new Set<string>();

export async function updateMemory(deps: MemoryDeps, id: string): Promise<boolean> {
  if (running.has(id)) return false;
  running.add(id);
  try {
    const g = deps.load(id);
    const messages = deps.messages(id);
    if (!needsMemory(messages, g)) return false;
    const cut = memoryCut(messages, g);
    if (cut.groups.length === 0) return false;
    const idioma = idiomaDeCampana(g.c);
    const previous = g.c.secret?.summary ?? '';
    const played = cut.groups.map((group) => group.text).join('\n\n');
    const idiomaBlock = bloqueIdioma(idioma);
    const system = idiomaBlock ? `${loadPrompt('resumen')}\n\n${idiomaBlock}` : loadPrompt('resumen');
    const reminder = recordatorioIdioma(idioma);
    const pedido =
      idioma === 'es'
        ? 'Escribe la memoria nueva completa, en español y sin pasar de 900 palabras.'
        : `Escribe la memoria nueva completa, en ${NOMBRE_IDIOMA[idioma]} y sin pasar de 900 palabras.${reminder ? `\n\n${reminder}` : ''}`;
    const user = [
      'Memoria anterior:',
      previous.trim() || '(vacía)',
      '',
      'Lo que se jugó después:',
      played,
      '',
      pedido,
    ].join('\n');
    const chatMessages: ChatMessage[] = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    const result = await withRetry(deps.llm, { delays: deps.delays, sleep: deps.sleep }).chat(chatMessages, {
      temperature: 0.2,
      purpose: 'memoria',
      role: 'utility',
    });
    const summary = cleanProse(result.text ?? '', { idioma }).trim();
    if (!summary) return false;
    deps.update(id, (fresh) => {
      fresh.c.secret.summary = summary;
      fresh.c.secret.summaryUpTo = cut.cutSeq;
      return true;
    });
    return true;
  } catch {
    return false;
  } finally {
    running.delete(id);
  }
}
