import type { Game } from '../engine/game.ts';
import type { Rng } from '../engine/formula.ts';
import { tierOf } from '../engine/sheet.ts';
import { LlmError, withRetry } from './llm.ts';
import type { ChatMessage, ChatOptions, ChatResult, Llm, ToolCall, ToolDef } from './llm.ts';
import { characterBlock, frameDescription, frameName, loadPrompt } from './context.ts';
import { pickNames } from './names.ts';
import { cleanProse } from './prose.ts';
import { bloqueIdioma, idiomaDeCampana, nombresPropios, recordatorioIdioma } from './idioma.ts';

export const INITIAL_PLAY =
  'Empieza la partida. Abre la escena inicial con `escena`, nárrala y detente justo cuando los personajes tengan que decidir: la primera jugada y la primera tirada son de ellos. Anota también la misión que los trae aquí, con sus metas, y los dos o tres lugares de los que vienen o a los que van, con `rumbo` y `distancia`: con ellos abre su mapa.';

export const PREPARE_ERROR = 'No se pudo preparar la partida. Inténtalo de nuevo.';

export interface PrepareDeps {
  llm: Llm;
  update<T>(id: string, fn: (g: Game) => T): T | void;
  load(id: string): Game;
  begin?: (id: string, input: string) => unknown;
  onReady?: (id: string) => void;
  effort?: string;
  delays?: { busy: number[]; fail: number[] };
  sleep?: (ms: number) => Promise<void> | void;
}

export interface PrepareResult {
  ok: boolean;
  plan?: string;
  title?: string;
  error?: string;
}

function seedRng(seed: string): Rng {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 16777619) >>> 0;
  }
  return {
    die(sides: number): number {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return (state % Math.max(1, sides)) + 1;
    },
  };
}

function namesInGame(g: Game): string[] {
  const used: string[] = [];
  for (const pc of g.pcs.values()) used.push(pc.name);
  for (const entry of g.c.journal) used.push(entry.title);
  return used;
}

const PLAN_REQUIRED = [
  'titulo',
  'gancho',
  'mundo',
  'situacion',
  'frentes',
  'secretos',
  'pnj',
  'lugares',
  'escena_inicial',
  'tono',
] as const;

function planTool(): ToolDef {
  return {
    name: 'entregar_plan',
    description: 'Entrega el plan secreto de la campaña.',
    parameters: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        gancho: { type: 'string' },
        mundo: { type: 'string' },
        situacion: { type: 'string' },
        frentes: { type: 'array', items: { type: 'string' } },
        secretos: { type: 'array', items: { type: 'string' } },
        pnj: { type: 'array', items: { type: 'string' } },
        lugares: { type: 'array', items: { type: 'string' } },
        escena_inicial: { type: 'string' },
        adversarios: { type: 'array', items: { type: 'string' } },
        tono: { type: 'string' },
      },
      required: [...PLAN_REQUIRED],
    },
  };
}

function planCall(result: ChatResult): ToolCall | undefined {
  return result.calls.find((entry) => entry.name === 'entregar_plan') ?? result.calls[0];
}

function parsePlanArgs(call: ToolCall | undefined): Record<string, unknown> {
  if (!call) return {};
  try {
    const parsed = JSON.parse(call.arguments || '{}') as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function emptyPlanValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) {
    return value.length === 0 || value.every((entry) => typeof entry !== 'string' || entry.trim().length === 0);
  }
  return false;
}

function missingPlanFields(args: Record<string, unknown>): string[] {
  return PLAN_REQUIRED.filter((field) => emptyPlanValue(args[field]));
}

function mergePlanArgs(
  first: Record<string, unknown>,
  second: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...first };
  for (const [key, value] of Object.entries(second)) {
    if (!emptyPlanValue(value) || emptyPlanValue(merged[key])) merged[key] = value;
  }
  return merged;
}

export async function prepareCampaign(deps: PrepareDeps, id: string): Promise<PrepareResult> {
  try {
    deps.update(id, (g) => {
      g.c.status = 'preparing';
      g.c.turn.error = null;
    });
    const g = deps.load(id);
    const idioma = idiomaDeCampana(g.c);
    const tier = tierOf(Math.max(1, ...[...g.pcs.values()].map((pc) => pc.level || 1)));
    let freeNames: string[];
    try {
      freeNames = pickNames(g.rng, 24, namesInGame(g));
    } catch {
      freeNames = pickNames(seedRng(`${g.c.id}|${g.c.title}|${g.c.premise}`), 24, namesInGame(g));
    }
    const adversaries = (g.ix.pack.adversaries ?? [])
      .filter((entry) => entry.tier === tier)
      .map((entry) => entry.name);
    const environments = (g.ix.pack.environments ?? [])
      .filter((entry) => entry.tier === tier)
      .map((entry) => entry.name);
    const characters = [...g.pcs.values()].map((pc) => characterBlock(pc, g)).join('\n\n');
    const frame = frameDescription(g.c.frame);
    const propios = nombresPropios(idioma);
    const npcNames = propios
      ? `Nombres para PNJ: ${propios}`
      : `Nombres para PNJ (elige de esta lista): ${freeNames.join(', ')}`;
    const baseUser = [
      `Título de la campaña: ${g.c.title || '(sin título)'}`,
      frame ? `Marco: ${frame}` : '',
      `Idea del grupo: ${g.c.premise || '(ninguna)'}`,
      `Temas a evitar: ${g.c.avoid || '(ninguno)'}`,
      '',
      'Personajes completos:',
      characters || '(sin personajes)',
      '',
      npcNames,
      `Adversarios de su rango (${tier}): ${adversaries.join('; ') || 'ninguno'}`,
      environments.length > 0 ? `Entornos de su rango: ${environments.join(', ')}` : '',
      '',
      'Entrega el plan con la herramienta entregar_plan.',
    ]
      .filter((line) => line !== '')
      .join('\n');
    const reminder = recordatorioIdioma(idioma);
    const user = reminder ? `${baseUser}\n\n${reminder}` : baseUser;
    const idiomaBlock = bloqueIdioma(idioma);
    const system = idiomaBlock
      ? `${loadPrompt('plan')}\n\n${idiomaBlock}`
      : loadPrompt('plan');
    const messages: ChatMessage[] = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    const retrying = withRetry(deps.llm, { delays: deps.delays, sleep: deps.sleep });
    const chatOptions: ChatOptions = {
      tools: [planTool()],
      maxMs: 420_000,
      purpose: 'plan',
      ...(deps.effort !== undefined ? { effort: deps.effort } : {}),
    };
    let result = await retrying.chat(messages, chatOptions);
    let call = planCall(result);
    let args = parsePlanArgs(call);
    const missing = missingPlanFields(args);
    if (missing.length > 0) {
      const followup = [...messages];
      if (call) {
        followup.push({ role: 'assistant', content: result.text || '', toolCalls: [call] });
        followup.push({
          role: 'tool',
          content: JSON.stringify({ error: `Faltan campos obligatorios del plan: ${missing.join(', ')}.` }),
          toolCallId: call.id,
        });
      } else {
        if (result.text) followup.push({ role: 'assistant', content: result.text });
        const missingText = `Faltan campos obligatorios del plan: ${missing.join(', ')}. Entrégalo completo con entregar_plan.`;
        followup.push({
          role: 'user',
          content: reminder ? `${missingText}\n\n${reminder}` : missingText,
        });
      }
      result = await retrying.chat(followup, chatOptions);
      call = planCall(result);
      args = mergePlanArgs(args, parsePlanArgs(call));
    }
    const planText =
      Object.keys(args).length > 0
        ? JSON.stringify(args, null, 2)
        : cleanProse(result.text ?? '', { idioma }).trim();
    if (!planText) throw new Error('El modelo no devolvió el plan de la campaña.');
    const title =
      typeof args.titulo === 'string' && args.titulo.trim()
        ? args.titulo.trim().slice(0, 60)
        : '';
    deps.update(id, (fresh) => {
      fresh.c.secret.plan = planText;
      const currentTitle = (fresh.c.title || '').trim();
      const idiomaActual = idiomaDeCampana(fresh.c);
      const frameTitle = frameName(fresh.c.frame, idiomaActual).trim();
      const baseFrameTitle = frameName(fresh.c.frame).trim();
      if (
        title &&
        (!currentTitle ||
          (frameTitle && currentTitle === frameTitle) ||
          (baseFrameTitle && currentTitle === baseFrameTitle))
      ) {
        fresh.c.title = title;
      }
      fresh.c.status = 'playing';
      fresh.c.turn.error = null;
    });
    if (typeof deps.begin === 'function') {
      await deps.begin(id, INITIAL_PLAY);
    }
    if (typeof deps.onReady === 'function') {
      try {
        deps.onReady(id);
      } catch {
        // Un gancho de novedades nunca puede tumbar la preparación.
      }
    }
    return { ok: true, plan: planText, title };
  } catch (error) {
    const message = error instanceof LlmError && error.limit ? error.message : PREPARE_ERROR;
    if (!(error instanceof LlmError && error.limit)) {
      console.error('Error al preparar la partida:', error);
    }
    try {
      deps.update(id, (g) => {
        g.c.status = 'lobby';
        g.c.turn.status = 'idle';
        g.c.turn.error = message;
      });
    } catch {
      // La partida pudo desaparecer mientras se preparaba.
    }
    return { ok: false, error: message };
  }
}
