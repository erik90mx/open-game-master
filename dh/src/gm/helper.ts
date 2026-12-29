// idiomas: no en este archivo
import type { CharacterDraft } from '../shared/types.ts';
import type { ContentIndex } from '../engine/content.ts';
import { withRetry } from './llm.ts';
import type { ChatMessage, Llm, ToolDef } from './llm.ts';
import { loadPrompt } from './context.ts';
import { bloqueIdioma, recordatorioIdioma } from './idioma.ts';
import type { Idioma } from '../idiomas/idioma.ts';

export const CHARACTER_LIMITS = {
  nombre: 40,
  aspecto: 300,
  experiencias: 60,
  respuestas: 300,
} as const;

export interface SuggestedCharacter {
  nombre?: string;
  aspecto?: string;
  experiencias?: string[];
  respuestas?: string[];
}

function normalize(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function canonicalField(value: string): keyof SuggestedCharacter | null {
  const key = normalize(value);
  if (['nombre', 'name', 'nombres'].includes(key)) return 'nombre';
  if (['aspecto', 'look', 'apariencia', 'aspectos'].includes(key)) return 'aspecto';
  if (['experiencias', 'experiencia', 'experiences', 'experience'].includes(key)) return 'experiencias';
  if (['respuestas', 'respuesta', 'historia', 'history', 'trasfondo', 'background'].includes(key)) return 'respuestas';
  return null;
}

function requestedFields(want: unknown): Array<keyof SuggestedCharacter> {
  if (want === undefined || want === null) return ['nombre', 'aspecto', 'experiencias', 'respuestas'];
  const raw: unknown[] = Array.isArray(want)
    ? want
    : typeof want === 'string'
      ? want
          .split(/[,;\n/]|\s+y\s+|\s+/)
          .map((entry) => entry.trim())
          .filter(Boolean)
      : typeof want === 'object'
        ? Object.entries(want as Record<string, unknown>)
            .filter(([, value]) => Boolean(value))
            .map(([key]) => key)
        : [want];
  const out: Array<keyof SuggestedCharacter> = [];
  for (const entry of raw) {
    const field = canonicalField(String(entry));
    if (field && !out.includes(field)) out.push(field);
  }
  return out.length > 0 ? out : ['nombre', 'aspecto', 'experiencias', 'respuestas'];
}

function trimText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.replace(/\s+/g, ' ').trim();
  if (!clean) return undefined;
  return clean.slice(0, max).trim();
}

function trimList(value: unknown, max: number, limit: number): string[] | undefined {
  let list: unknown[];
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      list = Array.isArray(parsed) ? parsed : [value];
    } catch {
      list = value.split(/\n|;/).map((entry) => entry.replace(/^\s*[-*]\s*/, ''));
    }
  } else return undefined;
  const out: string[] = [];
  for (const entry of list) {
    if (typeof entry !== 'string') continue;
    const clean = trimText(entry, max);
    if (clean) out.push(clean);
    if (out.length >= limit) break;
  }
  return out.length > 0 ? out : undefined;
}

function draftInfo(draft: Partial<CharacterDraft> | Record<string, unknown>, ix: ContentIndex, names: string[]): string {
  const d = draft as Partial<CharacterDraft> & Record<string, unknown>;
  const lookups: Array<[string, string | undefined, (id: string) => { name?: string } | undefined]> = [
    ['Clase', d.classId, (id) => ix.cls(id)],
    ['Subclase', d.subclassId, (id) => ix.subclass(id)],
    ['Ascendencia', d.ancestryId, (id) => ix.ancestry(id)],
    ['Comunidad', d.communityId, (id) => ix.community(id)],
  ];
  const parts: string[] = [];
  for (const [label, id, lookup] of lookups) {
    if (id) parts.push(`${label}: ${lookup(id)?.name ?? id}`);
  }
  const cards = Array.isArray(d.cardIds) ? d.cardIds : [];
  if (cards.length > 0) {
    parts.push(`Cartas: ${cards.map((id) => (typeof id === 'string' ? ix.card(id)?.name ?? id : String(id))).join(', ')}`);
  }
  if (Array.isArray(d.experiences) && d.experiences.some(Boolean)) {
    parts.push(`Experiencias actuales: ${d.experiences.filter(Boolean).join(', ')}`);
  }
  if (d.name) parts.push(`Nombre actual: ${d.name}`);
  if (d.look) parts.push(`Aspecto actual: ${d.look}`);
  if (d.pronouns) parts.push(`Pronombres: ${d.pronouns}`);
  if (typeof d.idea === 'string' && d.idea.trim()) parts.push(`Idea del jugador: ${d.idea.trim()}`);
  else if (d.story && typeof d.story === 'object') {
    const story = d.story as { notes?: string };
    if (story.notes?.trim()) parts.push(`Idea del jugador: ${story.notes.trim()}`);
  }
  const questions = Array.isArray(d.background) ? d.background : [];
  const connections = Array.isArray(d.connections) ? d.connections : [];
  if (questions.length > 0) {
    parts.push(`Preguntas de trasfondo: ${questions.map((entry) => (entry as { q?: string }).q ?? '').filter(Boolean).join(' | ')}`);
  }
  if (connections.length > 0) {
    parts.push(`Conexiones: ${connections.map((entry) => (entry as { q?: string }).q ?? '').filter(Boolean).join(' | ')}`);
  }
  if (names.length > 0) parts.push(`Nombres sugeridos: ${names.join(', ')}`);
  return parts.join('\n');
}

function personajeTool(fields: Array<keyof SuggestedCharacter>): ToolDef {
  const properties: Record<string, unknown> = {};
  if (fields.includes('nombre')) properties.nombre = { type: 'string', maxLength: CHARACTER_LIMITS.nombre };
  if (fields.includes('aspecto')) properties.aspecto = { type: 'string', maxLength: CHARACTER_LIMITS.aspecto };
  if (fields.includes('experiencias')) {
    properties.experiencias = {
      type: 'array',
      items: { type: 'string', maxLength: CHARACTER_LIMITS.experiencias },
      minItems: 2,
      maxItems: 2,
    };
  }
  if (fields.includes('respuestas')) {
    properties.respuestas = {
      type: 'array',
      items: { type: 'string', maxLength: CHARACTER_LIMITS.respuestas },
    };
  }
  return {
    name: 'entregar_personaje',
    description: 'Entrega solo los campos pedidos del personaje.',
    parameters: {
      type: 'object',
      properties,
      required: fields,
    },
  };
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

export async function suggestCharacter(
  llm: Llm,
  draft: Partial<CharacterDraft> | Record<string, unknown>,
  want: unknown,
  ix: ContentIndex,
  names: string[] = [],
  effort?: string,
  idioma: Idioma = 'es',
): Promise<SuggestedCharacter> {
  const fields = requestedFields(want);
  const rawDraft = draft as Record<string, unknown>;
  const backgrounds = Array.isArray(rawDraft.background) ? rawDraft.background : [];
  const connections = Array.isArray(rawDraft.connections) ? rawDraft.connections : [];
  const answerLimit = backgrounds.length + connections.length > 0 ? backgrounds.length + connections.length : 8;
  const tool = personajeTool(fields);
  const idiomaBlock = bloqueIdioma(idioma);
  const reminder = recordatorioIdioma(idioma);
  const baseUser = [
    'Completa solo lo pedido para este personaje.',
    `Campos pedidos: ${fields.join(', ')}.`,
    '',
    draftInfo(draft, ix, names),
  ].join('\n');
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: idiomaBlock
        ? `${loadPrompt('personaje')}\n\n${idiomaBlock}`
        : loadPrompt('personaje'),
    },
    {
      role: 'user',
      content: reminder ? `${baseUser}\n\n${reminder}` : baseUser,
    },
  ];
  const result = await withRetry(llm).chat(messages, {
    tools: [tool],
    ...(effort !== undefined ? { effort } : {}),
    purpose: 'personaje',
    role: 'utility',
  });
  const call = result.calls.find((entry) => entry.name === 'entregar_personaje') ?? result.calls[0];
  let data: Record<string, unknown> = call ? parseArgs(call) : {};
  if (Object.keys(data).length === 0 && result.text?.trim()) {
    try {
      const parsed = JSON.parse(result.text) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
    } catch {
      // Se queda vacío si el modelo no devolvió un objeto.
    }
  }
  const byField = new Map<string, unknown>();
  const walk = (value: unknown): void => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        const canonical = canonicalField(key);
        if (canonical && !byField.has(canonical)) byField.set(canonical, entry);
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) walk(entry);
      }
    }
  };
  walk(data);

  const out: SuggestedCharacter = {};
  for (const field of fields) {
    const value = byField.get(field);
    if (field === 'experiencias') {
      const list = trimList(value, CHARACTER_LIMITS.experiencias, 2);
      if (list) out.experiencias = list;
    } else if (field === 'respuestas') {
      const list = trimList(value, CHARACTER_LIMITS.respuestas, answerLimit);
      if (list) out.respuestas = list;
    } else if (field === 'nombre') {
      const text = trimText(value, CHARACTER_LIMITS.nombre);
      if (text) out.nombre = text;
    } else if (field === 'aspecto') {
      const text = trimText(value, CHARACTER_LIMITS.aspecto);
      if (text) out.aspecto = text;
    }
  }
  return out;
}
