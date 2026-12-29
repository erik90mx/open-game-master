// idiomas: no en este archivo
import { z } from 'zod';
import type { ActionRef, Character, Square } from '../shared/types.ts';
import { BOND_TIERS } from '../shared/types.ts';
import { tratoDe } from '../shared/trato.ts';
import { askRoll, attack } from '../engine/roll-flow.ts';
import { actionUseLineFor, moveGear, useAction } from '../engine/actions.ts';
import {
  conditionLabel,
  isShortConditionName,
  normalizeConditionId,
  splitConditionName,
} from '../engine/conditions.ts';
import { RuleError } from '../engine/error.ts';
import { findPc, isCharacter, resolveWho } from '../engine/game.ts';
import type { Game } from '../engine/game.ts';
import {
  activate,
  adjust,
  closeChapter,
  countdown,
  endCombat,
  findCarried,
  give,
  groupAttack,
  harm,
  move,
  newScene,
  note,
  setCondition,
  startCombat,
  take,
} from '../engine/gm-moves.ts';
import type { ActivateInput, CombatantSpec, CountdownOp, NewSceneInput, NoteInput } from '../engine/gm-moves.ts';
import { grantLevel } from '../engine/levels.ts';
import { startRest } from '../engine/rest.ts';
import { spendFear } from '../engine/resources.ts';
import { rollDamage } from '../engine/damage.ts';
import { emptySheetVars, sheetOf } from '../engine/sheet.ts';
import type { ToolCall, ToolDef } from './llm.ts';
import { npcImages, sceneImages } from './context.ts';

function normalize(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const TRAIT_ALIASES: Record<string, string> = {
  agility: 'agility',
  agilidad: 'agility',
  agil: 'agility',
  reflejos: 'agility',
  strength: 'strength',
  fuerza: 'strength',
  fisico: 'strength',
  atletismo: 'strength',
  finesse: 'finesse',
  destreza: 'finesse',
  punteria: 'finesse',
  sigilo: 'finesse',
  instinct: 'instinct',
  instinto: 'instinct',
  percepcion: 'instinct',
  sabiduria: 'instinct',
  presence: 'presence',
  presencia: 'presence',
  carisma: 'presence',
  persuasion: 'presence',
  knowledge: 'knowledge',
  conocimiento: 'knowledge',
  inteligencia: 'knowledge',
  saber: 'knowledge',
};

function normalizeTrait(value: unknown): string {
  const key = normalize(value);
  return TRAIT_ALIASES[key] ?? key;
}

const RANGE_ALIASES: Record<string, string> = {
  melee: 'melee',
  cuerpoacuerpo: 'melee',
  'cuerpo a cuerpo': 'melee',
  cuerpo: 'melee',
  adyacente: 'melee',
  veryclose: 'veryClose',
  'very close': 'veryClose',
  muycerca: 'veryClose',
  'muy cerca': 'veryClose',
  close: 'close',
  cerca: 'close',
  cercano: 'close',
  far: 'far',
  lejos: 'far',
  lejano: 'far',
  veryfar: 'veryFar',
  'very far': 'veryFar',
  muylejos: 'veryFar',
  'muy lejos': 'veryFar',
};

function normalizeRange(value: unknown): string {
  const key = normalize(value).replace(/\s+/g, ' ');
  return RANGE_ALIASES[key] ?? RANGE_ALIASES[key.replace(/\s+/g, '')] ?? key;
}

function parseSquare(value: string): Square {
  const match = /^\s*\(?\s*(-?\d+)\s*(?:,|;|\s)\s*(-?\d+)\s*\)?\s*$/.exec(value);
  if (!match) throw new RuleError(`Casilla inválida: "${value}". Usa "x,y".`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

const DAMAGE_ALIASES: Record<string, string> = {
  physical: 'physical',
  fisico: 'physical',
  fisica: 'physical',
  magical: 'magical',
  magico: 'magical',
  magica: 'magical',
  both: 'both',
  ambos: 'both',
  ambas: 'both',
  fisicoymagico: 'both',
  'fisico y magico': 'both',
};

function normalizeDamageType(value: unknown): string {
  if (Array.isArray(value)) {
    const types = value.map((entry) => normalizeDamageType(entry)).filter((entry) => entry !== '');
    if (types.includes('physical') && types.includes('magical')) return 'both';
    return types[0] ?? '';
  }
  const key = normalize(value).replace(/\s+/g, ' ');
  return DAMAGE_ALIASES[key] ?? DAMAGE_ALIASES[key.replace(/\s+/g, '')] ?? key;
}

const SCENE_ALIASES: Record<string, string> = {
  exploration: 'exploration',
  exploracion: 'exploration',
  social: 'social',
  combat: 'combat',
  combate: 'combat',
  travel: 'travel',
  viaje: 'travel',
  rest: 'rest',
  descanso: 'rest',
};

const COUNTDOWN_ALIASES: Record<string, string> = {
  crear: 'crear',
  create: 'crear',
  nueva: 'crear',
  nuevo: 'crear',
  avanzar: 'avanzar',
  advance: 'avanzar',
  bajar: 'avanzar',
  tick: 'avanzar',
  quitar: 'quitar',
  remove: 'quitar',
  borrar: 'quitar',
  delete: 'quitar',
};

const COUNTDOWN_KIND_ALIASES: Record<string, string> = {
  each: 'each',
  cada_tirada: 'each',
  'cada tirada': 'each',
  progress: 'progress',
  progreso: 'progress',
  consequence: 'consequence',
  consecuencia: 'consequence',
  manual: 'manual',
  longrest: 'longRest',
  descanso: 'longRest',
  descanso_largo: 'longRest',
  'descanso largo': 'longRest',
};

const NOTE_KIND_ALIASES: Record<string, string> = {
  npc: 'npc',
  pnj: 'npc',
  personaje: 'npc',
  place: 'place',
  lugar: 'place',
  quest: 'quest',
  mision: 'quest',
  fact: 'fact',
  hecho: 'fact',
};

const FATE_ALIASES: Record<string, string> = {
  derrotados: 'derrotados',
  derrotado: 'derrotados',
  muertos: 'derrotados',
  muerto: 'derrotados',
  dead: 'derrotados',
  huyen: 'huyen',
  huyo: 'huyen',
  huyeron: 'huyen',
  fled: 'huyen',
  se_van: 'se_van',
  'se van': 'se_van',
  sevan: 'se_van',
  left: 'se_van',
  se_rinden: 'se_rinden',
  'se rinden': 'se_rinden',
  rinden: 'se_rinden',
  rendido: 'se_rinden',
  yielded: 'se_rinden',
  tregua: 'tregua',
  truce: 'tregua',
};

const RESOURCE_ALIASES: Record<string, string> = {
  pv: 'pv',
  hp: 'pv',
  salud: 'pv',
  vida: 'pv',
  estres: 'estres',
  stress: 'estres',
  armadura: 'armadura',
  armor: 'armadura',
  armour: 'armadura',
  esperanza: 'esperanza',
  hope: 'esperanza',
  miedo: 'miedo',
  fear: 'miedo',
};

const ACTION_ALIASES: Record<string, string> = {
  accion: 'action',
  action: 'action',
  reaccion: 'reaction',
  reaction: 'reaction',
};

const ACTIVATE_MODE_ALIASES: Record<string, string> = {
  ataque: 'attack',
  attack: 'attack',
  atacar: 'attack',
  rasgo: 'feature',
  feature: 'feature',
  habilidad: 'feature',
  poder: 'feature',
};

const ADVERSARY_TYPE_ALIASES: Record<string, string> = {
  bruiser: 'bruiser',
  bruto: 'bruiser',
  horde: 'horde',
  horda: 'horde',
  leader: 'leader',
  lider: 'leader',
  minion: 'minion',
  esbirro: 'minion',
  ranged: 'ranged',
  distancia: 'ranged',
  skulk: 'skulk',
  acechador: 'skulk',
  social: 'social',
  solo: 'solo',
  solitario: 'solo',
  standard: 'standard',
  estandar: 'standard',
  support: 'support',
  apoyo: 'support',
  colossus: 'colossus',
  coloso: 'colossus',
};

const ADVERSARY_TYPE_NAMES: Record<string, string> = {
  bruiser: 'bruto',
  horde: 'horda',
  leader: 'líder',
  minion: 'esbirro',
  ranged: 'a distancia',
  skulk: 'acechador',
  social: 'social',
  solo: 'solitario',
  standard: 'estándar',
  support: 'apoyo',
  colossus: 'coloso',
};

function zString(min = 0): z.ZodType<string> {
  return z.preprocess((value) => {
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (typeof value === 'string') return value.trim();
    return value;
  }, z.string().min(min)) as unknown as z.ZodType<string>;
}

const reqStr = zString(1);
const optStr = zString(0).optional();

function zNumber(): z.ZodType<number> {
  return z.preprocess((value) => {
    if (typeof value === 'string') {
      const clean = value.trim().replace(',', '.');
      if (!clean) return value;
      return Number(clean);
    }
    return value;
  }, z.number().finite()) as unknown as z.ZodType<number>;
}

const optNumber = zNumber().optional();

function zBool(): z.ZodType<boolean> {
  return z.preprocess((value) => {
    if (typeof value === 'string') {
      const key = normalize(value);
      if (['true', '1', 'si', 'yes', 'verdadero', 'v', 'activo'].includes(key)) return true;
      if (['false', '0', 'no', 'falso', 'f', 'inactivo'].includes(key)) return false;
    }
    if (typeof value === 'number') return value !== 0;
    return value;
  }, z.boolean()) as unknown as z.ZodType<boolean>;
}

const optBool = zBool().optional();

type ListMode = 'names' | 'lines';

function splitLoose(value: string, mode: ListMode): string[] {
  const parts = (mode === 'lines' ? value.split(/\n|;/) : value.split(/[,;\n]|\s+y\s+/i))
    .map((entry) => entry.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [value.trim()];
}

function listOf<T>(item: z.ZodType<T>, mode: ListMode = 'names'): z.ZodType<T[]> {
  return z.preprocess((value) => {
    if (value === undefined || value === null) return value;
    if (typeof value === 'string') return splitLoose(value, mode);
    if (Array.isArray(value)) {
      return value.map((entry) => (typeof entry === 'string' ? entry.trim() : entry));
    }
    return [value];
  }, z.array(item)) as unknown as z.ZodType<T[]>;
}

function optList<T>(item: z.ZodType<T>, mode: ListMode = 'names'): z.ZodType<T[] | undefined> {
  return listOf(item, mode).optional() as unknown as z.ZodType<T[] | undefined>;
}

function sentenceList(item: z.ZodType<string>): z.ZodType<string[]> {
  return z.preprocess((value) => {
    if (value === undefined || value === null) return value;
    if (Array.isArray(value)) {
      return value.map((entry) => (typeof entry === 'string' ? entry.trim() : entry));
    }
    if (typeof value !== 'string') return [value];
    const parts = value
      .split(/\n|;/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    const out: string[] = [];
    for (const part of parts) {
      const sentences = part
        .split(/(?<=[.!?…])\s+/u)
        .map((entry) => entry.trim())
        .filter(Boolean);
      if (sentences.length > 1) out.push(...sentences);
      else out.push(part);
    }
    return out;
  }, z.array(item)) as unknown as z.ZodType<string[]>;
}

function enumOf<T extends string>(values: readonly T[], mapper: (value: unknown) => string): z.ZodType<T> {
  return z.preprocess(mapper, z.enum(values as unknown as [T, ...T[]])) as unknown as z.ZodType<T>;
}

const traitSchema = enumOf(
  ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const,
  normalizeTrait,
);
const rangeSchema = enumOf(
  ['melee', 'veryClose', 'close', 'far', 'veryFar'] as const,
  normalizeRange,
);
const damageTypeSchema = enumOf(['physical', 'magical', 'both'] as const, normalizeDamageType);

function errorResult(message: string): string {
  return JSON.stringify({ error: message });
}

function pendingCount(g: Game): number {
  return (g.c.turn.pending ? 1 : 0) + (g.c.turn.queue ? g.c.turn.queue.length : 0);
}

function resolveWeapon(g: Game, pcId: string, weapon: string | undefined): string | null {
  if (!weapon) return null;
  const key = normalize(weapon);
  let pc;
  try {
    pc = resolveWho(g, pcId);
  } catch {
    return weapon;
  }
  if (!pc || !('classId' in pc)) return weapon;
  const sheet = sheetOf(pc, g.ix);
  const found = sheet.attacks.find(
    (entry) =>
      entry.id === weapon ||
      entry.slot === weapon ||
      normalize(entry.id) === key ||
      normalize(entry.slot) === key ||
      normalize(entry.name) === key ||
      normalize(entry.name).startsWith(key),
  );
  return found ? found.id : weapon;
}

interface ActionCandidate {
  ref: ActionRef;
  sourceKey: string[];
  actionKey: string[];
  sourceName: string;
  actionName: string;
}

function resolveAction(g: Game, pcId: string, query: string, actionQuery?: string): ActionRef {
  const who = resolveWho(g, pcId);
  if (!who || !('classId' in who)) throw new RuleError('Solo los personajes usan rasgos.');
  const pc = who;
  const sheet = sheetOf(pc, g.ix);
  const candidates: ActionCandidate[] = [];
  const addFeature = (
    featureName: string,
    sourceId: string,
    sourceName: string,
    featureId: string,
    actions: Array<{ id: string; name: string; nameEn?: string }>,
  ): void => {
    for (const action of actions) {
      candidates.push({
        ref: { sourceId, actionId: action.id },
        sourceKey: [sourceId, sourceName, featureId, featureName],
        actionKey: [action.id, action.name, action.nameEn ?? ''],
        sourceName,
        actionName: action.name,
      });
    }
  };
  for (const entry of sheet.features) {
    addFeature(entry.feature.name, entry.sourceId, entry.sourceName, entry.feature.id, entry.feature.actions ?? []);
  }
  for (const item of pc.items) {
    if (!item.defId) continue;
    const def = g.ix.item(item.defId);
    if (!def) continue;
    addFeature(def.name, item.id, def.name, def.id, def.actions ?? []);
  }
  const key = normalize(query);
  const aKey = actionQuery ? normalize(actionQuery) : '';
  const scored = candidates
    .map((candidate) => {
      const sourceKeys = candidate.sourceKey.map(normalize);
      const actionKeys = candidate.actionKey.map(normalize);
      let score = 0;
      if (sourceKeys.some((entry) => entry === key)) score += 100;
      else if (sourceKeys.some((entry) => entry.startsWith(key))) score += 60;
      else if (sourceKeys.some((entry) => entry.includes(key))) score += 30;
      if (actionKeys.some((entry) => entry === key)) score += 90;
      else if (actionKeys.some((entry) => entry.startsWith(key))) score += 50;
      else if (actionKeys.some((entry) => entry.includes(key))) score += 20;
      if (aKey) {
        if (actionKeys.some((entry) => entry === aKey)) score += 100;
        else if (actionKeys.some((entry) => entry.startsWith(aKey))) score += 60;
        else if (actionKeys.some((entry) => entry.includes(aKey))) score += 30;
        else return { candidate, score: 0 };
      }
      return { candidate, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    const names = [...new Set(candidates.map((entry) => entry.actionName))].join(', ');
    throw new RuleError(`No se encontró el rasgo, carta u objeto "${query}".${names ? ` Acciones: ${names}.` : ''}`);
  }
  return scored[0]!.candidate.ref;
}

function normalizeCondition(value: string): { id: string; name: string } {
  return { id: normalizeConditionId(value), name: conditionLabel(value) };
}

function conditionSchema() {
  return z
    .object({
      formula: zString(1),
      tipo: damageTypeSchema,
      directo: zBool().optional(),
    })
    .strict();
}

function getAtPath(obj: Record<string, unknown>, path: Array<string | number>): unknown {
  let current: unknown = obj;
  for (const key of path) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== 'object') return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

function normalizeKeys<S extends z.ZodRawShape>(
  schema: z.ZodObject<S>,
  raw: Record<string, unknown>,
): Record<string, unknown> {
  // El modelo a veces confunde singular y plural; corregir la clave evita una vuelta extra.
  const shape = schema.shape as unknown as Record<string, z.ZodType>;
  const taken = new Set(Object.keys(raw));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key in shape) {
      out[key] = value;
      continue;
    }
    const aliases = [
      key.endsWith('es') ? key.slice(0, -2) : '',
      key.endsWith('s') ? key.slice(0, -1) : '',
      `${key}s`,
      `${key}es`,
    ];
    let placed = false;
    for (const alias of aliases) {
      if (!alias || taken.has(alias) || !(alias in shape)) continue;
      const field = shape[alias]!;
      const candidates = [value, [value], ...(Array.isArray(value) && value.length === 1 ? [value[0]] : [])];
      const index = candidates.findIndex((candidate) => field.safeParse(candidate).success);
      if (index < 0) continue;
      taken.add(alias);
      out[alias] = candidates[index];
      placed = true;
      break;
    }
    if (!placed) out[key] = value;
  }
  return out;
}

function parseTool<S extends z.ZodRawShape>(
  schema: z.ZodObject<S>,
  raw: Record<string, unknown>,
  tool: string,
): z.infer<z.ZodObject<S>> {
  const valid = Object.keys(schema.shape);
  // El modelo a veces confunde singular y plural; corregir la clave evita una vuelta extra.
  const input = normalizeKeys(schema, raw);
  if (!('motivo' in schema.shape) && typeof raw.motivo === 'string') delete input.motivo;
  for (const key of Object.keys(input)) {
    if (!(key in schema.shape)) {
      throw new RuleError(`Argumentos inválidos en ${tool}: sobra «${key}». Válidos: ${valid.join(', ')}.`);
    }
  }
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  if (issue?.code === 'unrecognized_keys') {
    const key = issue.keys?.[0] ?? 'desconocido';
    throw new RuleError(`Argumentos inválidos en ${tool}: sobra «${key}». Válidos: ${valid.join(', ')}.`);
  }
  const path = issue?.path?.length ? issue.path.join('.') : 'argumentos';
  const missing = issue?.code === 'invalid_type' && getAtPath(input, (issue.path ?? []) as Array<string | number>) === undefined;
  if (missing) {
    throw new RuleError(`Argumentos inválidos en ${tool}: falta «${path}». Válidos: ${valid.join(', ')}.`);
  }
  let reason = 'no es válido';
  if (issue?.code === 'invalid_type') reason = 'tiene un tipo inválido';
  else if (issue?.code === 'too_small') reason = 'es demasiado corto o pequeño';
  else if (issue?.code === 'too_big') reason = 'es demasiado largo o grande';
  else if (issue?.code === 'invalid_value') reason = 'tiene un valor no permitido';
  else if (issue?.message) reason = issue.message;
  throw new RuleError(`Argumentos inválidos en ${tool}: «${path}» ${reason}. Válidos: ${valid.join(', ')}.`);
}

function schemaProps(properties: Record<string, unknown>, required: string[]): Record<string, unknown> {
  return { type: 'object', properties, required };
}

export function toolDefs(g: Game): ToolDef[] {
  const images = sceneImages();
  const portraits = npcImages();
  const combat = g.c.scene.kind === 'combat';
  const person = { type: 'string', description: 'Nombre o id de un personaje.' };
  const personList = {
    type: 'array',
    items: { type: 'string' },
    description: 'Nombres o ids de personajes.',
  };
  const adversary = { type: 'string', description: 'Nombre o id de un adversario vivo.' };
  const who = { type: 'string', description: 'Nombre o id de un personaje o adversario.' };

  const defs: ToolDef[] = [
    {
      name: 'pedir_tirada',
      description:
        'Pide una tirada de acción o reacción cuando el resultado es incierto y ambos lados son interesantes; no la uses para lo fácil ni para lo imposible.',
      parameters: schemaProps(
        {
          personajes: { ...personList, description: 'Nombres o ids de quienes tiran.' },
          rasgo: {
            type: 'string',
            enum: ['agilidad', 'fuerza', 'destreza', 'instinto', 'presencia', 'conocimiento'],
            description: 'Rasgo que aplica: agilidad, fuerza, destreza, instinto, presencia o conocimiento.',
          },
          dificultad: { type: 'integer', minimum: 5, maximum: 30, description: 'Dificultad de 5 a 30.' },
          motivo: { type: 'string', description: 'Por qué se tira.' },
          tipo: { type: 'string', enum: ['accion', 'reaccion'], description: 'accion o reaccion; con encabeza siempre es accion.' },
          encabeza: { type: 'string', description: 'Nombre o id de quien encabeza una tirada de grupo.' },
          rasgos: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                personaje: { type: 'string', description: 'Nombre o id de quien reacciona.' },
                rasgo: {
                  type: 'string',
                  enum: ['agilidad', 'fuerza', 'destreza', 'instinto', 'presencia', 'conocimiento'],
                  description: 'Rasgo de su reacción.',
                },
              },
              required: ['personaje', 'rasgo'],
            },
            description: 'Rasgos de los demás en una tirada de grupo.',
          },
          ventaja: { type: 'string', description: 'Por qué tiene ventaja.' },
          desventaja: { type: 'string', description: 'Por qué tiene desventaja.' },
          experiencias: {
            type: 'array',
            items: { type: 'string' },
            description: 'Experiencias que pueden aplicar; una por línea o separadas por punto y coma.',
          },
          si_logra: { type: 'string', description: 'Qué pasa si lo logra.' },
          si_falla: { type: 'string', description: 'Qué pasa si falla.' },
          dano: {
            type: 'object',
            properties: {
              formula: { type: 'string', description: 'Fórmula como "1d8+2".' },
              tipo: { type: 'string', enum: ['fisico', 'magico', 'ambos'], description: 'fisico, magico o ambos.' },
              directo: { type: 'boolean', description: 'No deja usar armadura.' },
            },
            required: ['formula', 'tipo'],
          },
          condicion: { type: 'string', description: 'Cómo queda quien lo sufre: Vulnerable, Apresado, Oculto u otro adjetivo de una o dos palabras, como Cegado o Envenenada. La causa va en tu narración.' },
          mitad_si_logra: { type: 'boolean', description: 'Si al lograrla recibe solo la mitad del daño.' },
        },
        ['personajes', 'rasgo', 'dificultad', 'motivo', 'tipo'],
      ),
    },
    {
      name: 'atacar',
      description:
        'Resuelve el ataque de un personaje con un arma; no la uses para rasgos ni para ataques de adversarios.',
      parameters: schemaProps(
        {
          personaje: person,
          arma: { type: 'string', description: 'Arma equipada; si falta, la principal.' },
          objetivos: { type: 'array', items: { type: 'string' }, description: 'Nombres o ids de los blancos.' },
          ventaja: { type: 'string', description: 'Por qué tiene ventaja.' },
          desventaja: { type: 'string', description: 'Por qué tiene desventaja.' },
        },
        ['personaje', 'objetivos'],
      ),
    },
    {
      name: 'usar_rasgo',
      description:
        'Usa una carta, rasgo u objeto de un personaje; no la uses para ataques básicos con arma.',
      parameters: schemaProps(
        {
          personaje: person,
          rasgo: { type: 'string', description: 'Nombre de carta, rasgo u objeto.' },
          accion: { type: 'string', description: 'Nombre de la acción si el rasgo tiene varias.' },
          objetivos: { type: 'array', items: { type: 'string' }, description: 'Nombres o ids de blancos.' },
          cantidad: { type: 'integer', minimum: 1, description: 'Escala o cantidad de uso (entero positivo).' },
        },
        ['personaje', 'rasgo'],
      ),
    },
    {
      name: 'iniciar_combate',
      description:
        'Inicia o refuerza un combate con adversarios del rango del grupo; no la uses fuera de una amenaza real.',
      parameters: schemaProps(
        {
          adversarios: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                nombre: { type: 'string', description: 'Nombre del adversario del contenido.' },
                cantidad: { type: 'integer', minimum: 1, description: 'Cuántos aparecen.' },
                apodo: { type: 'string', description: 'Cómo lo llama la historia, en singular y sin artículo: "Mascarita", "Zarza de la Dama".' },
                distancia: {
                  type: 'string',
                  enum: ['cuerpo a cuerpo', 'muy cerca', 'cerca', 'lejos', 'muy lejos'],
                  description: 'cuerpo a cuerpo, muy cerca, cerca, lejos o muy lejos.',
                },
              },
              required: ['nombre', 'cantidad'],
            },
          },
          entorno: { type: 'string', description: 'Nombre del entorno.' },
          terreno: {
            type: 'string',
            description: 'Terreno del tablero: bosque, cueva, pantano, ribera, interior o campo (acepta sinónimos).',
          },
        },
        ['adversarios'],
      ),
    },
    {
      name: 'danar',
      description:
        'Daño fuera de un ataque: caída, trampa, fuego; no la uses para ataques de personajes ni adversarios.',
      parameters: schemaProps(
        {
          objetivo: who,
          formula: { type: 'string', description: 'Fórmula como "1d8+2".' },
          tipo: { type: 'string', enum: ['fisico', 'magico', 'ambos'], description: 'fisico, magico o ambos.' },
          directo: { type: 'boolean', description: 'No deja usar armadura.' },
          causa: { type: 'string', description: 'Origen del daño.' },
        },
        ['objetivo', 'formula', 'tipo', 'causa'],
      ),
    },
    {
      name: 'ajustar',
      description:
        'Marca o recupera PV, Estrés, armadura o Esperanza; no la uses para daño con umbrales.',
      parameters: schemaProps(
        {
          objetivo: who,
          recurso: { type: 'string', enum: ['pv', 'estres', 'armadura', 'esperanza'], description: 'pv, estres, armadura o esperanza.' },
          cantidad: { type: 'integer', description: 'Positivo recupera; negativo gasta o marca.' },
          causa: { type: 'string', description: 'Motivo del ajuste.' },
        },
        ['objetivo', 'recurso', 'cantidad', 'causa'],
      ),
    },
    {
      name: 'condicion',
      description:
        'Pone o quita una condición; no la uses para daño ni recursos.',
      parameters: schemaProps(
        {
          objetivo: who,
          condicion: { type: 'string', description: 'Cómo queda quien lo sufre: Vulnerable, Apresado, Oculto u otro adjetivo de una o dos palabras, como Cegado o Envenenada. La causa va en tu narración.' },
          poner: { type: 'boolean', description: 'true para ponerla, false para quitarla.' },
          hasta: { type: 'string', description: 'Hasta cuándo dura.' },
        },
        ['objetivo', 'condicion', 'poner'],
      ),
    },
    {
      name: 'gastar_miedo',
      description:
        'Gasta Miedo del DJ; no la uses para activar adversarios, que ya lo cobra la mesa.',
      parameters: schemaProps(
        {
          cantidad: { type: 'integer', minimum: 1, description: 'Puntos de Miedo a gastar.' },
          para: { type: 'string', description: 'Para qué se gasta; si es para actuar en combate da focos gratis.' },
        },
        ['cantidad', 'para'],
      ),
    },
    {
      name: 'cuenta_regresiva',
      description:
        'Crea, avanza o quita una cuenta regresiva; no la uses para marcar daño.',
      parameters: schemaProps(
        {
          hacer: { type: 'string', enum: ['crear', 'avanzar', 'quitar'], description: 'crear, avanzar o quitar.' },
          nombre: { type: 'string', description: 'Nombre de la cuenta.' },
          pasos: { type: 'integer', minimum: 0, description: 'Pasos al crearla o avanzarla.' },
          tipo: {
            type: 'string',
            enum: ['cada_tirada', 'progreso', 'consecuencia', 'manual', 'descanso'],
            description: 'cada_tirada, progreso, consecuencia, manual o descanso.',
          },
          al_llegar: { type: 'string', description: 'Qué pasa al llegar a 0.' },
          secreta: { type: 'boolean', description: 'true si los jugadores no la ven.' },
          repite: { type: 'boolean', description: 'true si vuelve a empezar.' },
        },
        ['hacer', 'nombre'],
      ),
    },
    {
      name: 'escena',
      description:
        'Cambia de escena cuando cambia el lugar o salta el tiempo; no la uses para describir un gesto pequeño.',
      parameters: schemaProps(
        {
          titulo: { type: 'string', description: 'Título de la escena.' },
          lugar: { type: 'string', description: 'Dónde pasa.' },
          descripcion: { type: 'string', description: 'Qué se ve al abrirla.' },
          tipo: {
            type: 'string',
            enum: ['exploracion', 'social', 'combate', 'viaje', 'descanso'],
            description: 'exploracion, social, combate, viaje o descanso.',
          },
          imagen: {
            type: 'string',
            description: 'Imagen de escena.',
            ...(images.length > 0 ? { enum: images } : {}),
          },
          entorno: { type: 'string', description: 'Nombre del entorno.' },
          dentro_de: { type: 'string', description: 'Lugar que lo contiene, si está dentro de otro.' },
          rumbo: { type: 'string', description: 'Rumbo: norte, noreste, este, sureste, sur, suroeste, oeste o noroeste.' },
          distancia: { type: 'string', description: 'Distancia: cerca, unas horas, medio día, un día o varios días.' },
        },
        ['titulo', 'lugar', 'descripcion', 'tipo'],
      ),
    },
    {
      name: 'dar',
      description:
        'Da objetos u oro a un personaje; con `quitar`, los pierde, gasta o entrega. Empieza el nombre por la cosa: «Capa de ceniza», «Llave del faro». No la uses para daño ni condiciones.',
      parameters: schemaProps(
        {
          personaje: person,
          objeto: { type: 'string', description: 'Nombre del objeto.' },
          cantidad: { type: 'integer', minimum: 1, description: 'Cuántos objetos.' },
          oro: { type: 'integer', description: 'Puñados de oro; negativo quita.' },
          quitar: { type: 'boolean', description: 'true si deja de tenerlo.' },
        },
        ['personaje'],
      ),
    },
    {
      name: 'equipar',
      description:
        'El personaje empuña, se pone, guarda o se quita algo que ya lleva. La mesa cobra lo que cueste; no la uses si su jugador no lo dijo.',
      parameters: schemaProps(
        {
          personaje: person,
          objeto: { type: 'string', description: 'Nombre de lo que ya lleva.' },
          guardar: { type: 'boolean', description: 'true para guardarlo o quitárselo.' },
        },
        ['personaje', 'objeto'],
      ),
    },
    {
      name: 'anotar',
      description:
        'Anota un PNJ, lugar, misión o hecho que deba durar; no la uses para detalles pasajeros.',
      parameters: schemaProps(
        {
          tipo: { type: 'string', enum: ['pnj', 'lugar', 'mision', 'hecho'], description: 'pnj, lugar, mision o hecho.' },
          titulo: { type: 'string', description: 'Título de la nota.' },
          texto: { type: 'string', description: 'Lo que los personajes ya saben; lo leen los jugadores' },
          oculto: { type: 'string', description: 'Lo que solo tú sabes; los jugadores nunca lo leen' },
          estado: { type: 'string', description: 'Estado de la misión o actitud del PNJ.' },
          saben: { type: 'string', description: 'Quiénes lo saben.' },
          secreto: { type: 'boolean', description: 'true si los jugadores no lo saben.' },
          retrato: {
            type: 'string',
            description: 'Retrato del PNJ.',
            ...(portraits.length > 0 ? { enum: portraits } : {}),
          },
          metas: { type: 'array', items: { type: 'string' }, description: 'Pasos de la misión.' },
          metas_cumplidas: { type: 'array', items: { type: 'string' }, description: 'Pasos ya cumplidos.' },
          papel: { type: 'string', description: 'Quién es el PNJ, en pocas palabras: "herrera de Hollowmere".' },
          trato: {
            type: 'object',
            description: 'Cambia cómo trata el PNJ a los personajes.',
            properties: {
              nivel: {
                type: 'string',
                enum: [
                  'hostil',
                  'antipatia',
                  'recelo',
                  'neutral',
                  'cordial',
                  'amistad',
                  'confianza',
                  'devocion',
                ],
                description:
                  'Grado de trato: hostil, antipatia, recelo, neutral, cordial, ' +
                  'amistad, confianza o devocion.',
              },
              motivo: {
                type: 'string',
                description:
                  'Qué pasó para que cambiara, en una frase que leerán los jugadores.',
              },
              con: {
                type: 'array',
                items: { type: 'string' },
                description: 'Con qué personajes; si falta, con todos.',
              },
            },
            required: ['nivel', 'motivo'],
          },
          dentro_de: { type: 'string', description: 'Lugar que lo contiene, si está dentro de otro.' },
          rumbo: { type: 'string', description: 'Rumbo: norte, noreste, este, sureste, sur, suroeste, oeste o noroeste.' },
          distancia: { type: 'string', description: 'Distancia: cerca, unas horas, medio día, un día o varios días.' },
        },
        ['tipo', 'titulo', 'texto'],
      ),
    },
    {
      name: 'ofrecer_descanso',
      description:
        'Ofrece un descanso corto o largo cuando hay un respiro real; no la uses en plena acción.',
      parameters: schemaProps(
        {
          tipo: { type: 'string', enum: ['corto', 'largo'], description: 'corto o largo.' },
        },
        ['tipo'],
      ),
    },
    {
      name: 'subir_nivel',
      description:
        'Concede un nivel al grupo en un gran logro; no la uses a cada rato.',
      parameters: schemaProps(
        { motivo: { type: 'string', description: 'Por qué se concede el nivel.' } },
        ['motivo'],
      ),
    },
    {
      name: 'cerrar_capitulo',
      description:
        'Cierra el capítulo y abre el siguiente; no la uses al final de cada escena.',
      parameters: schemaProps(
        {
          titulo_nuevo: { type: 'string', description: 'Título del capítulo siguiente.' },
          resumen: { type: 'string', description: 'Resumen del capítulo que cierra, de 2 a 4 frases en presente, para que los jugadores lo lean al volver: qué lograron, qué cambió y qué los espera. Solo lo que ellos saben.' },
          momentos: {
            type: 'array',
            items: { type: 'string' },
            description: 'Momentos que se recordarán, de 2 a 5 frases.',
          },
          titulo: { type: 'string', description: 'Título del capítulo que cierra, si no tenía.' },
        },
        ['titulo_nuevo', 'resumen', 'momentos'],
      ),
    },
    {
      name: 'buscar_adversarios',
      description:
        'Busca adversarios del contenido por texto, rango o tipo; no la uses para inventar criaturas.',
      parameters: schemaProps(
        {
          texto: { type: 'string', description: 'Texto a buscar.' },
          rango: { type: 'integer', minimum: 1, maximum: 4, description: 'Rango 1 a 4.' },
          tipo: { type: 'string', description: 'Tipo de adversario.' },
        },
        [],
      ),
    },
  ];

  const combatDefs: ToolDef[] = [
    {
      name: 'activar_adversario',
      description:
        'Activa a un adversario vivo en combate con su ataque o un rasgo; no la uses fuera de combate.',
      parameters: schemaProps(
        {
          adversario: adversary,
          accion: { type: 'string', enum: ['ataque', 'rasgo'], description: 'ataque o rasgo.' },
          rasgo: { type: 'string', description: 'Nombre del rasgo si accion es rasgo.' },
          objetivos: { type: 'array', items: { type: 'string' }, description: 'Nombres o ids de personajes.' },
          ventaja: { type: 'string', description: 'Por qué tiene ventaja.' },
          desventaja: { type: 'string', description: 'Por qué tiene desventaja.' },
          experiencia: { type: ['string', 'number', 'boolean'], description: 'Experiencia del adversario que aplica.' },
        },
        ['adversario', 'accion', 'objetivos'],
      ),
    },
    {
      name: 'ataque_en_grupo',
      description:
        'Hace atacar juntos a varios esbirros del mismo tipo; no la uses con adversarios que no sean esbirros.',
      parameters: schemaProps(
        {
          adversarios: { type: 'array', items: { type: 'string' }, description: 'Nombres o ids de esbirros del mismo tipo.' },
          objetivo: { type: 'string', description: 'Nombre o id del personaje.' },
        },
        ['adversarios', 'objetivo'],
      ),
    },
    {
      name: 'mover',
      description:
        'Mueve a alguien de distancia o a una casilla del tablero, o cambia con quién pelea; no la uses para ataques.',
      parameters: schemaProps(
        {
          quien: who,
          distancia: {
            type: 'string',
            enum: ['cuerpo a cuerpo', 'muy cerca', 'cerca', 'lejos', 'muy lejos'],
            description: 'cuerpo a cuerpo, muy cerca, cerca, lejos o muy lejos; si falta y llega con, vale cuerpo a cuerpo; opcional si llega casilla.',
          },
          casilla: {
            type: 'string',
            description: 'Casilla del tablero como "12,4"; si llega, manda sobre distancia.',
          },
          con: {
            type: 'array',
            items: { type: 'string' },
            description: 'Nombres o ids con quienes queda cuerpo a cuerpo.',
          },
        },
        ['quien'],
      ),
    },
    {
      name: 'terminar_combate',
      description:
        'Termina el combate cuando deja de haber duda; no la uses para pausar la pelea.',
      parameters: schemaProps(
        {
          como: {
            type: 'string',
            enum: ['derrotados', 'huyen', 'se_van', 'se_rinden', 'tregua'],
            description:
              'derrotados, huyen, se_van (los adversarios se retiran: ganaron o ya tienen lo que querían), se_rinden o tregua.',
          },
        },
        ['como'],
      ),
    },
  ];

  if (!combat) return defs;
  return [
    defs[0]!,
    defs[1]!,
    defs[2]!,
    defs[3]!,
    combatDefs[0]!,
    combatDefs[1]!,
    combatDefs[2]!,
    combatDefs[3]!,
    ...defs.slice(4),
  ];
}

export interface ToolOutcome {
  result: string;
  end?: boolean;
  waits?: boolean;
  failed?: boolean;
}

export interface RolledRoll {
  characterId: string;
  kind: 'action' | 'reaction';
}

export interface ToolRunContext {
  input?: string;
  results?: string[];
  rejected?: string[];
  rolled?: RolledRoll[];
}

interface RequestedRoll extends RolledRoll {
  name: string;
}

function requestedRolls(
  g: Game,
  args: { personajes: string[]; tipo?: 'action' | 'reaction'; encabeza?: string },
): RequestedRoll[] {
  const requested: Character[] = [];
  const add = (pc: Character): void => {
    if (!requested.some((entry) => entry.id === pc.id)) requested.push(pc);
  };
  for (const name of args.personajes) add(g.pcs.get(name) ?? findPc(g, name));
  let leaderId: string | undefined;
  if (args.encabeza) {
    const leader = resolveWho(g, args.encabeza);
    if (!isCharacter(leader)) throw new RuleError('Quien encabeza debe ser un personaje.');
    leaderId = leader.id;
    if (leader.status === 'alive') add(leader);
  }
  const alive = requested.filter((pc) => pc.status === 'alive');
  const group = Boolean(
    leaderId && alive.length > 1 && alive.some((pc) => pc.id === leaderId),
  );
  const kind: 'action' | 'reaction' = args.encabeza ? 'action' : args.tipo ?? 'action';
  return alive.map((pc) => ({
    characterId: pc.id,
    name: pc.name,
    kind: group && pc.id !== leaderId ? 'reaction' : kind,
  }));
}

function containsUseLine(text: string, useLine: string): boolean {
  const haystack = normalize(text).replace(/[ \t]+/g, ' ');
  const needle = normalize(useLine).replace(/\s+/g, ' ');
  if (!needle) return false;
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) return false;
    const before = index > 0 ? haystack[index - 1]! : '';
    const after = haystack[index + needle.length] ?? '';
    const beforeOk = !before || !/[\p{L}\p{N}]/u.test(before);
    const afterOk = !after || /[\r\n.,;:!?…)\]»”"*]/u.test(after);
    if (beforeOk && afterOk) return true;
    from = index + 1;
  }
}

function previewAdjustPhrase(
  g: Game,
  objetivo: string,
  recurso: string,
  cantidad: number,
  causa: string,
): string {
  try {
    const sandbox: Game = {
      c: structuredClone(g.c),
      pcs: new Map([...g.pcs].map(([id, pc]) => [id, structuredClone(pc)])),
      ix: g.ix,
      rng: g.rng,
      now: g.now,
      newId: () => 'preview',
      out: [],
    };
    const result = adjust(sandbox, objetivo, recurso, cantidad, causa);
    return result.guide.replace(/[.\s]+$/, '');
  } catch {
    return '';
  }
}

export function runTool(g: Game, call: ToolCall, context?: ToolRunContext): ToolOutcome {
  const name = call.name ?? '';
  let raw: unknown = {};
  const rawArgs = call.arguments;
  if (typeof rawArgs === 'string') {
    const text = rawArgs.trim();
    if (text) {
      try {
        raw = JSON.parse(text);
      } catch {
        return { result: errorResult('Los argumentos de la herramienta no son JSON válido.'), failed: true };
      }
    }
  } else if (rawArgs && typeof rawArgs === 'object') {
    raw = rawArgs;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { result: errorResult('Los argumentos de la herramienta deben ser un objeto JSON.'), failed: true };
  }
  const input = raw as Record<string, unknown>;

  const before = pendingCount(g);
  try {
    let outcome: ToolOutcome;
    switch (name) {
      case 'pedir_tirada': {
        const groupTrait = z
          .object({
            personaje: reqStr,
            rasgo: traitSchema,
          })
          .strict();
        const schema = z.object({
          personajes: listOf(reqStr),
          rasgo: traitSchema,
          dificultad: zNumber(),
          motivo: reqStr,
          tipo: enumOf(['action', 'reaction'] as const, (value) => ACTION_ALIASES[normalize(value)] ?? '').optional(),
          encabeza: optStr,
          rasgos: optList(groupTrait),
          ventaja: optStr,
          desventaja: optStr,
          experiencias: optList(reqStr, 'lines'),
          si_logra: optStr,
          si_falla: optStr,
          dano: conditionSchema().optional(),
          condicion: optStr,
          mitad_si_logra: optBool,
        });
        const args = parseTool(schema, input, name);
        if (!args.encabeza && !args.tipo) {
          throw new RuleError(
            `Argumentos inválidos en pedir_tirada: falta «tipo». Válidos: ${Object.keys(schema.shape).join(', ')}.`,
          );
        }
        if (args.dificultad < 5 || args.dificultad > 30 || !Number.isFinite(args.dificultad)) {
          throw new RuleError('La dificultad debe estar entre 5 y 30.');
        }
        const requests = requestedRolls(g, args);
        const rolled = context ? (context.rolled ?? (context.rolled = [])) : null;
        if (rolled) {
          for (const request of requests) {
            const already = rolled.some(
              (entry) => entry.characterId === request.characterId && entry.kind === request.kind,
            );
            if (!already) continue;
            const reacted = rolled.some(
              (entry) => entry.characterId === request.characterId && entry.kind === 'reaction',
            );
            let message =
              `${request.name} ya tiró en esta jugada. Narra lo que provocó y devuelve la palabra ` +
              'a la mesa: la siguiente tirada sale de lo que digan ellos.';
            if (request.kind === 'action' && !reacted) {
              message += ' Si tiene que resistir algo ahora mismo, usa tipo reaccion.';
            }
            throw new RuleError(message);
          }
        }
        const kind = args.encabeza ? 'action' : args.tipo!;
        const difficulty = Math.trunc(args.dificultad);
        let condition = args.condicion?.trim();
        let conditionUntil: string | undefined;
        let failure = args.si_falla ?? '';
        if (condition) {
          const split = splitConditionName(condition);
          if (isShortConditionName(split.name)) {
            condition = split.name;
            conditionUntil = split.until;
          } else {
            failure = [failure.trim(), condition].filter(Boolean).join(' ');
            condition = undefined;
          }
        }
        let threat = null;
        if (args.dano || condition) {
          const damage = args.dano
            ? (() => {
                const types =
                  args.dano.tipo === 'both'
                    ? (['physical', 'magical'] as const)
                    : ([args.dano.tipo] as Array<'physical' | 'magical'>);
                const rolled = rollDamage(
                  args.dano.formula,
                  { ...emptySheetVars(), scale: 1, stacks: 1 },
                  { crit: false, types: [...types] },
                  g.rng,
                );
                return {
                  amount: rolled.total,
                  types: [...types],
                  direct: Boolean(args.dano.directo),
                  roll: rolled,
                };
              })()
            : null;
          const conditions = condition
            ? [
                (() => {
                  const normalized = normalizeCondition(condition);
                  return {
                    id: normalized.id,
                    name: normalized.name,
                    until: conditionUntil ?? 'Hasta que se quite',
                    from: args.motivo,
                    scene: false,
                  };
                })(),
              ]
            : [];
          threat = {
            from: args.motivo,
            damage,
            onSave: args.mitad_si_logra ? ('half' as const) : ('none' as const),
            conditions,
            marks: [],
          };
        }
        const traits = args.rasgos?.map((entry) => ({ character: entry.personaje, trait: entry.rasgo }));
        const result = askRoll(g, {
          characters: args.personajes,
          trait: args.rasgo,
          difficulty,
          why: args.motivo,
          kind,
          adv: args.ventaja,
          dis: args.desventaja,
          suggested: args.experiencias ?? [],
          stakes:
            args.si_logra || failure
              ? { success: args.si_logra ?? '', failure }
              : null,
          threat,
          callId: call.id,
          ...(args.encabeza ? { leader: args.encabeza } : {}),
          ...(traits && traits.length > 0 ? { traits } : {}),
        });
        if (rolled) {
          for (const request of requests) {
            const exists = rolled.some(
              (entry) => entry.characterId === request.characterId && entry.kind === request.kind,
            );
            if (!exists) rolled.push({ characterId: request.characterId, kind: request.kind });
          }
        }
        outcome = { result: result.guide };
        break;
      }
      case 'atacar': {
        const schema = z.object({
          personaje: reqStr,
          arma: optStr,
          objetivos: listOf(reqStr),
          ventaja: optStr,
          desventaja: optStr,
        });
        const args = parseTool(schema, input, name);
        const weapon = resolveWeapon(g, args.personaje, args.arma);
        const result = attack(g, args.personaje, weapon, args.objetivos, {
          adv: args.ventaja,
          dis: args.desventaja,
          callId: call.id,
        });
        outcome = { result: result.guide };
        break;
      }
      case 'usar_rasgo': {
        const schema = z.object({
          personaje: reqStr,
          rasgo: reqStr,
          accion: optStr,
          objetivos: optList(reqStr),
          cantidad: optNumber,
        });
        const args = parseTool(schema, input, name);
        const ref = resolveAction(g, args.personaje, args.rasgo, args.accion);
        const useLine = actionUseLineFor(g, args.personaje, ref);
        if (useLine && context) {
          const key = normalize(useLine).replace(/\s+/g, ' ');
          const already =
            containsUseLine(context.input ?? '', useLine) ||
            (context.results ?? []).some((result) => containsUseLine(result, useLine));
          context.rejected = context.rejected ?? [];
          if (already && !context.rejected.includes(key)) {
            context.rejected.push(key);
            outcome = {
              result: `La mesa ya aplicó: ${useLine}. Nárralo; si es otro uso distinto, repite la llamada.`,
              failed: true,
            };
            break;
          }
        }
        const scale = args.cantidad === undefined ? 1 : Math.max(1, Math.trunc(args.cantidad));
        const result = useAction(g, args.personaje, ref, {
          targets: args.objetivos ?? [],
          scale,
        });
        outcome = { result: result.guide };
        break;
      }
      case 'iniciar_combate': {
        const combatant = z
          .object({
            nombre: reqStr,
            cantidad: zNumber(),
            apodo: optStr,
            distancia: optStr,
          })
          .strict();
        const adversaryList = z.preprocess((value) => {
          if (typeof value === 'string') return splitLoose(value, 'names').map((entry) => ({ nombre: entry }));
          if (Array.isArray(value)) {
            return value.map((entry) => (typeof entry === 'string' ? { nombre: entry.trim() } : entry));
          }
          return value;
        }, z.array(combatant).min(1));
        const schema = z.object({
          adversarios: adversaryList,
          entorno: optStr,
          terreno: optStr,
        });
        const args = parseTool(schema, input, name);
        const list: CombatantSpec[] = args.adversarios.map((entry) => ({
          name: entry.nombre,
          count: Math.max(1, Math.trunc(entry.cantidad)),
          alias: entry.apodo,
          range: entry.distancia ? normalizeRange(entry.distancia) : undefined,
        }));
        const result = startCombat(g, list, args.entorno ?? null, args.terreno);
        outcome = { result: result.guide };
        break;
      }
      case 'activar_adversario': {
        const schema = z.object({
          adversario: reqStr,
          accion: enumOf(['attack', 'feature'] as const, (value) => ACTIVATE_MODE_ALIASES[normalize(value)] ?? ''),
          rasgo: optStr,
          objetivos: listOf(reqStr),
          ventaja: optStr,
          desventaja: optStr,
          experiencia: z.union([zString(0), zNumber(), zBool()]).optional(),
        });
        const args = parseTool(schema, input, name);
        const options: ActivateInput = {
          mode: args.accion,
          feature: args.rasgo,
          targets: args.objetivos,
          adv: args.ventaja,
          dis: args.desventaja,
          experience: args.experiencia,
          callId: call.id,
        };
        const result = activate(g, args.adversario, options, call.id);
        outcome = { result: result.guide };
        break;
      }
      case 'ataque_en_grupo': {
        const schema = z.object({
          adversarios: listOf(reqStr),
          objetivo: reqStr,
        });
        const args = parseTool(schema, input, name);
        const result = groupAttack(g, args.adversarios, args.objetivo, call.id);
        outcome = { result: result.guide };
        break;
      }
      case 'mover': {
        const schema = z.object({
          quien: reqStr,
          distancia: rangeSchema.optional(),
          casilla: optStr,
          con: optList(reqStr),
        });
        const args = parseTool(schema, input, name);
        if (!args.distancia && !args.casilla && !(args.con && args.con.length > 0)) {
          throw new RuleError('Indica la distancia o la casilla.');
        }
        const square = args.casilla ? parseSquare(args.casilla) : undefined;
        const result = move(
          g,
          args.quien,
          args.distancia ?? null,
          args.con ?? undefined,
          square,
        );
        outcome = { result: result.guide };
        break;
      }
      case 'terminar_combate': {
        const schema = z.object({
          como: enumOf(
            ['derrotados', 'huyen', 'se_van', 'se_rinden', 'tregua'] as const,
            (value) => FATE_ALIASES[normalize(value).replace(/\s+/g, '_')] ?? FATE_ALIASES[normalize(value)] ?? '',
          ),
        });
        const args = parseTool(schema, input, name);
        const result = endCombat(g, args.como);
        outcome = { result: result.guide };
        break;
      }
      case 'danar': {
        const schema = z.object({
          objetivo: reqStr,
          formula: reqStr,
          tipo: damageTypeSchema,
          directo: optBool,
          causa: reqStr,
        });
        const args = parseTool(schema, input, name);
        const result = harm(g, args.objetivo, args.formula, args.tipo, Boolean(args.directo), args.causa, call.id);
        outcome = { result: result.guide };
        break;
      }
      case 'ajustar': {
        const schema = z.object({
          objetivo: reqStr,
          recurso: enumOf(
            ['pv', 'estres', 'armadura', 'esperanza'] as const,
            (value) => RESOURCE_ALIASES[normalize(value)] ?? '',
          ),
          cantidad: zNumber(),
          causa: reqStr,
        });
        const args = parseTool(schema, input, name);
        const amount = Math.trunc(args.cantidad);
        const phrase = previewAdjustPhrase(g, args.objetivo, args.recurso, amount, args.causa);
        if (phrase && context) {
          const key = normalize(phrase).replace(/\s+/g, ' ');
          const already = (context.results ?? []).some((result) =>
            normalize(result).replace(/\s+/g, ' ').includes(key),
          );
          context.rejected = context.rejected ?? [];
          if (already && !context.rejected.includes(key)) {
            context.rejected.push(key);
            outcome = {
              result: `La mesa ya lo aplicó: ${phrase}. Si es otra cosa distinta, repite la llamada.`,
              failed: true,
            };
            break;
          }
        }
        const result = adjust(g, args.objetivo, args.recurso, amount, args.causa);
        outcome = { result: result.guide };
        break;
      }
      case 'condicion': {
        const schema = z.object({
          objetivo: reqStr,
          condicion: reqStr,
          poner: zBool(),
          hasta: optStr,
        });
        const args = parseTool(schema, input, name);
        const result = setCondition(g, args.objetivo, args.condicion, args.poner, args.hasta);
        outcome = { result: result.guide };
        break;
      }
      case 'gastar_miedo': {
        const schema = z.object({
          cantidad: zNumber(),
          para: reqStr,
        });
        const args = parseTool(schema, input, name);
        const amount = Math.max(0, Math.trunc(args.cantidad));
        const result = spendFear(g, amount);
        let extra = '';
        if (amount > 0 && /combate|actuar|atacar|activar|foco|adversari|accion|movimiento/i.test(args.para)) {
          g.c.turn.freeMoves += amount;
          extra = ` Focos gratis: ${g.c.turn.freeMoves}.`;
        }
        outcome = { result: `${result.guide}${extra}` };
        break;
      }
      case 'cuenta_regresiva': {
        const schema = z.object({
          hacer: enumOf(['crear', 'avanzar', 'quitar'] as const, (value) => COUNTDOWN_ALIASES[normalize(value)] ?? ''),
          nombre: reqStr,
          pasos: optNumber,
          tipo: enumOf(
            ['each', 'progress', 'consequence', 'manual', 'longRest'] as const,
            (value) =>
              COUNTDOWN_KIND_ALIASES[normalize(value).replace(/\s+/g, '_')] ??
              COUNTDOWN_KIND_ALIASES[normalize(value)] ??
              '',
          ).optional(),
          al_llegar: optStr,
          secreta: optBool,
          repite: optBool,
        });
        const args = parseTool(schema, input, name);
        const op: CountdownOp = {
          action: args.hacer,
          name: args.nombre,
          pasos: args.pasos === undefined ? undefined : Math.max(0, Math.trunc(args.pasos)),
          kind: args.tipo,
          al_llegar: args.al_llegar,
          secreta: args.secreta,
          repite: args.repite,
        };
        const result = countdown(g, op);
        outcome = { result: result.guide };
        break;
      }
      case 'escena': {
        const schema = z.object({
          titulo: reqStr,
          lugar: reqStr,
          descripcion: reqStr,
          tipo: enumOf(
            ['exploration', 'social', 'combat', 'travel', 'rest'] as const,
            (value) => SCENE_ALIASES[normalize(value)] ?? '',
          ),
          imagen: optStr,
          entorno: optStr,
          dentro_de: optStr,
          rumbo: optStr,
          distancia: optStr,
        });
        const args = parseTool(schema, input, name);
        const scene: NewSceneInput = {
          title: args.titulo,
          place: args.lugar,
          text: args.descripcion,
          kind: args.tipo,
          image: args.imagen ?? null,
          environment: args.entorno ?? null,
          inside: args.dentro_de ?? null,
          direction: args.rumbo ?? null,
          distance: args.distancia ?? null,
        };
        const result = newScene(g, scene);
        outcome = { result: result.guide };
        break;
      }
      case 'dar': {
        const schema = z.object({
          personaje: reqStr,
          objeto: optStr,
          cantidad: optNumber,
          oro: optNumber,
          quitar: optBool,
        });
        const args = parseTool(schema, input, name);
        const qty = args.cantidad === undefined ? 1 : Math.max(1, Math.trunc(args.cantidad));
        if (args.quitar) {
          const results = [];
          if (args.objeto) results.push(take(g, args.personaje, args.objeto, qty));
          if (args.oro !== undefined) {
            results.push(give(g, args.personaje, { gold: -Math.abs(Math.trunc(args.oro)) }));
          }
          if (results.length === 0) throw new RuleError('Indica qué objeto u oro quitar.');
          outcome = { result: results.map((result) => result.guide).join(' ') };
          break;
        }
        let result;
        if (args.oro !== undefined) {
          result = give(g, args.personaje, {
            item: args.objeto,
            quantity: args.cantidad,
            gold: Math.trunc(args.oro),
          });
        } else {
          if (!args.objeto) throw new RuleError('Indica qué objeto u oro dar.');
          result = give(g, args.personaje, args.objeto, qty);
        }
        outcome = { result: result.guide };
        break;
      }
      case 'equipar': {
        const schema = z.object({
          personaje: reqStr,
          objeto: reqStr,
          guardar: optBool,
        });
        const args = parseTool(schema, input, name);
        const who = resolveWho(g, args.personaje);
        if (!isCharacter(who)) throw new RuleError('Solo los personajes cambian equipo.');
        const row = findCarried(who, g.ix, args.objeto, (entry) => entry.on === Boolean(args.guardar));
        const result = moveGear(g, who.id, row.key, args.guardar ? 'off' : 'on');
        outcome = { result: result.guide };
        break;
      }
      case 'anotar': {
        if (typeof input.trato === 'string') {
          throw new RuleError(
            'Argumentos inválidos en anotar: usa trato: { nivel, motivo, con? }. ' +
              'Ejemplo: trato: { nivel: "amistad", motivo: "Le salvó la forja.", con: ["Kael"] }.',
          );
        }
        const schema = z.object({
          tipo: enumOf(
            ['npc', 'place', 'quest', 'fact'] as const,
            (value) => NOTE_KIND_ALIASES[normalize(value)] ?? '',
          ),
          titulo: reqStr,
          texto: reqStr,
          estado: optStr,
          saben: optStr,
          oculto: optStr,
          secreto: optBool,
          retrato: optStr,
          metas: optList(reqStr, 'lines'),
          metas_cumplidas: optList(reqStr, 'lines'),
          papel: optStr,
          trato: z
            .object({
              nivel: enumOf(BOND_TIERS, (value) => tratoDe(value) ?? ''),
              motivo: reqStr,
              con: optList(reqStr),
            })
            .strict()
            .optional(),
          dentro_de: optStr,
          rumbo: optStr,
          distancia: optStr,
        });
        const args = parseTool(schema, input, name);
        const entry: NoteInput = {
          kind: args.tipo,
          title: args.titulo,
          text: args.texto,
          hidden: args.oculto,
          state: args.estado,
          knownBy: args.saben,
          secret: args.secreto,
          portrait: args.retrato ?? null,
          role: args.papel,
          goals: args.metas,
          doneGoals: args.metas_cumplidas,
          ...(args.trato
            ? {
                bond: {
                  tier: args.trato.nivel,
                  with: args.trato.con,
                  why: args.trato.motivo,
                },
              }
            : {}),
          inside: args.dentro_de ?? null,
          direction: args.rumbo ?? null,
          distance: args.distancia ?? null,
        };
        const result = note(g, entry);
        outcome = { result: result.guide };
        break;
      }
      case 'ofrecer_descanso': {
        const schema = z.object({
          tipo: enumOf(['short', 'long'] as const, (value) => {
            const key = normalize(value);
            if (key === 'short' || key === 'corto' || key === 'corta') return 'short';
            if (key === 'long' || key === 'largo' || key === 'larga') return 'long';
            return '';
          }),
        });
        const args = parseTool(schema, input, name);
        const result = startRest(g, args.tipo, call.id);
        outcome = { result: result.guide };
        break;
      }
      case 'subir_nivel': {
        const schema = z.object({ motivo: reqStr });
        const args = parseTool(schema, input, name);
        const result = grantLevel(g);
        outcome = { result: `${result.guide} Motivo: ${args.motivo}.` };
        break;
      }
      case 'cerrar_capitulo': {
        if (
          input.resumen === undefined ||
          input.resumen === null ||
          (typeof input.resumen === 'string' && !input.resumen.trim())
        ) {
          throw new RuleError('Falta el resumen del capítulo (de 2 a 4 frases).');
        }
        const schema = z.object({
          titulo_nuevo: reqStr,
          resumen: reqStr,
          momentos: sentenceList(reqStr).refine(
            (list) => list.length >= 1,
            'Indica los momentos del capítulo.',
          ),
          titulo: optStr,
        });
        const args = parseTool(schema, input, name);
        const result = closeChapter(g, {
          nextTitle: args.titulo_nuevo,
          summary: args.resumen,
          moments: args.momentos,
          title: args.titulo,
        });
        outcome = { result: result.guide };
        break;
      }
      case 'buscar_adversarios': {
        const schema = z.object({
          texto: optStr,
          rango: optNumber,
          tipo: optStr,
        });
        const args = parseTool(schema, input, name);
        const textKey = normalize(args.texto ?? '');
        const typeKey = args.tipo
          ? ADVERSARY_TYPE_ALIASES[normalize(args.tipo)] ?? normalize(args.tipo)
          : '';
        const tier = args.rango === undefined ? undefined : Math.trunc(args.rango);
        const found = (g.ix.pack.adversaries ?? [])
          .filter((entry) => {
            if (tier !== undefined && entry.tier !== tier) return false;
            if (typeKey && entry.type !== typeKey) return false;
            if (textKey) {
              const haystack = normalize(`${entry.id} ${entry.name} ${entry.nameEn} ${entry.text}`);
              if (!haystack.includes(textKey)) return false;
            }
            return true;
          })
          .slice(0, 8);
        outcome = {
          result:
            found.length > 0
              ? found
                  .map(
                    (entry) =>
                      `${entry.name} (${ADVERSARY_TYPE_NAMES[entry.type] ?? 'adversario'}, rango ${entry.tier}): Dificultad ${entry.difficulty}, PV ${entry.hp}, Estrés ${entry.stress}.`,
                  )
                  .join('\n')
              : 'No hay adversarios que coincidan.',
        };
        break;
      }
      case 'sugerir': {
        const schema = z.object({
          opciones: listOf(reqStr, 'lines').refine((list) => list.length >= 1, 'Indica al menos una opción.'),
        });
        const args = parseTool(schema, input, name);
        g.c.turn.suggestions = args.opciones.slice(0, 3);
        outcome = { result: 'Sugerencias listas.', end: true };
        break;
      }
      default:
        return { result: errorResult(`Herramienta desconocida: ${name}.`), failed: true };
    }
    const after = pendingCount(g);
    if (after > before) outcome.waits = true;
    return outcome;
  } catch (error) {
    if (error instanceof RuleError) return { result: errorResult(error.message), failed: true };
    if (error instanceof Error && error.name === 'RuleError') {
      return { result: errorResult(error.message), failed: true };
    }
    console.error(`Herramienta ${name}:`, error instanceof Error ? error.stack ?? error.message : error);
    return { result: errorResult('No se pudo aplicar; sigue sin ella.'), failed: true };
  }
}
