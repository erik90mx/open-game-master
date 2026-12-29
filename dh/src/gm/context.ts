// idiomas: no en este archivo
import { readFileSync } from 'node:fs';
import type { ChapterRecord, Character, JournalEntry, Message } from '../shared/types.ts';
import { TRAITS } from '../shared/types.ts';
import { NOMBRE_TRATO } from '../shared/trato.ts';
import type { Game } from '../engine/game.ts';
import type { ContentIndex } from '../engine/content.ts';
import { covered, gap, inSight, rangeOfGap } from '../engine/board.ts';
import { adversaryDifficulty, damageTypeNames, joinNames, joinSentences, rangeName, traitName } from '../engine/game.ts';
import { outcomeName } from '../engine/rolls.ts';
import { gearOf } from '../engine/gear.ts';
import { ensureRegion } from '../engine/region.ts';
import { sheetOf, tierOf } from '../engine/sheet.ts';
import type { ChatMessage } from './llm.ts';
import { pickNames } from './names.ts';
import { repeated } from './variety.ts';
import { bloqueIdioma, idiomaDeCampana, nombresPropios, recordatorioIdioma } from './idioma.ts';
import type { Idioma } from '../idiomas/idioma.ts';

const promptCache = new Map<string, string>();

export interface NotaGrupo {
  pinned?: boolean;
  title?: string;
  body: string;
}

export function notasGrupoBlock(notes: readonly NotaGrupo[] | undefined): string {
  if (!notes || notes.length === 0) return '';
  const ordered = notes
    .map((note, index) => ({ note, index }))
    .sort(
      (a, b) =>
        Number(Boolean(b.note.pinned)) - Number(Boolean(a.note.pinned)) ||
        a.index - b.index,
    )
    .map((entry) => entry.note);
  const heading = 'Notas del grupo';
  const lines = [heading];
  let used = heading.length;
  let added = 0;
  for (const note of ordered) {
    if (added >= 12) break;
    const title = (note.title ?? '').replace(/\s+/g, ' ').trim();
    const body = (note.body ?? '').trim();
    if (!body && !title) continue;
    const text = `- ${note.pinned ? '[fijada] ' : ''}${title ? `${title}: ` : ''}${body}`;
    const room = 1200 - used - 1;
    if (room <= 0) break;
    const clipped = text.length > room ? `${text.slice(0, Math.max(0, room - 1)).trimEnd()}…` : text;
    lines.push(clipped);
    used += clipped.length + 1;
    added += 1;
  }
  return added > 0 ? lines.join('\n') : '';
}

export function loadPrompt(name: string): string {
  const cached = promptCache.get(name);
  if (cached !== undefined) return cached;
  const text = readFileSync(new URL(`./prompts/${name}.md`, import.meta.url), 'utf8').trim();
  promptCache.set(name, text);
  return text;
}

interface FrameInfo {
  id: string;
  name: string;
  nameEn?: string;
  guide: string;
}

let framesCache: FrameInfo[] | null = null;

function frames(): FrameInfo[] {
  if (framesCache) return framesCache;
  try {
    const raw = JSON.parse(
      readFileSync(new URL('../../content/marcos.json', import.meta.url), 'utf8'),
    ) as Array<{ id?: string; name?: string; nameEn?: string; guide?: string; text?: string }>;
    framesCache = raw
      .filter((entry) => typeof entry.id === 'string')
      .map((entry) => ({
        id: entry.id!,
        name: entry.name ?? entry.id!,
        ...(typeof entry.nameEn === 'string' && entry.nameEn ? { nameEn: entry.nameEn } : {}),
        guide: entry.guide ?? entry.text ?? '',
      }));
  } catch {
    framesCache = [];
  }
  return framesCache;
}

function localizedFrameNames(idioma: Idioma): Record<string, string> {
  if (idioma === 'es') return {};
  try {
    const raw = JSON.parse(
      readFileSync(new URL(`../../content/marcos.${idioma}.json`, import.meta.url), 'utf8'),
    ) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const name = (value as { name?: unknown }).name;
      if (typeof name === 'string' && name.trim()) out[id] = name;
    }
    return out;
  } catch {
    return {};
  }
}

export function frameDescription(frame: string): string {
  if (!frame) return '';
  const found = frames().find((entry) => entry.id === frame || entry.name === frame);
  if (!found) return '';
  return found.guide ? `${found.name}: ${found.guide}` : found.name;
}

export function frameName(frame: string, idioma: Idioma = 'es'): string {
  if (!frame) return '';
  const all = frames();
  if (idioma !== 'es') {
    const localized = localizedFrameNames(idioma);
    for (const [id, name] of Object.entries(localized)) {
      if (id === frame || name === frame) return name;
    }
  }
  const found = all.find((entry) => entry.id === frame || entry.name === frame);
  if (!found) return '';
  if (idioma !== 'es') {
    const localized = localizedFrameNames(idioma)[found.id];
    if (localized) return localized;
  }
  return found.name;
}

interface ArteInfo {
  escenas: Array<{ key: string; path: string }>;
  pnj: Array<{ key: string; path: string }>;
}

let arteCache: ArteInfo | null = null;

export function arte(): ArteInfo {
  if (arteCache) return arteCache;
  try {
    const raw = JSON.parse(
      readFileSync(new URL('../../content/arte.json', import.meta.url), 'utf8'),
    ) as { escenas?: Record<string, string>; pnj?: Record<string, string> };
    const toList = (obj: Record<string, string> | undefined): Array<{ key: string; path: string }> =>
      Object.entries(obj ?? {}).map(([key, path]) => ({ key, path: String(path) }));
    arteCache = { escenas: toList(raw.escenas), pnj: toList(raw.pnj) };
  } catch {
    arteCache = { escenas: [], pnj: [] };
  }
  return arteCache;
}

export function sceneImages(): string[] {
  return arte().escenas.map((entry) => entry.path).filter((path, index, list) => list.indexOf(path) === index);
}

export function npcImages(): string[] {
  return arte().pnj.map((entry) => entry.path).filter((path, index, list) => list.indexOf(path) === index);
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function pcName(g: Game, characterId: string | null, userId: string | null): string {
  if (characterId) {
    const pc = g.pcs.get(characterId);
    if (pc) return pc.name;
  }
  if (userId) {
    const member = g.c.members.find((entry) => entry.userId === userId);
    if (member) {
      if (member.characterId) {
        const pc = g.pcs.get(member.characterId);
        if (pc) return pc.name;
      }
      return member.name;
    }
  }
  return 'Jugador';
}

function sceneKindName(kind: string): string {
  const names: Record<string, string> = {
    exploration: 'exploración',
    social: 'social',
    combat: 'combate',
    travel: 'viaje',
    rest: 'descanso',
  };
  return names[kind] ?? 'escena';
}

function adversaryTypeName(type: string): string {
  const names: Record<string, string> = {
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
  return names[type] ?? 'adversario';
}

function environmentTypeName(type: string): string {
  const names: Record<string, string> = {
    exploration: 'exploración',
    social: 'social',
    traversal: 'travesía',
    event: 'evento',
  };
  return names[type] ?? 'entorno';
}

function countdownKindName(kind: string): string {
  const names: Record<string, string> = {
    each: 'cada tirada',
    progress: 'progreso',
    consequence: 'consecuencia',
    manual: 'manual',
    longRest: 'descanso largo',
  };
  return names[kind] ?? 'manual';
}

function durationName(duration: string): string {
  const names: Record<string, string> = {
    temporary: 'temporal',
    scene: 'escena',
    shortRest: 'descanso corto',
    longRest: 'descanso largo',
    session: 'sesión',
    act: 'acto',
  };
  return names[duration] ?? 'temporal';
}

function statusName(status: string): string {
  const names: Record<string, string> = {
    alive: 'en pie',
    down: 'caído',
    dead: 'muerto',
    retired: 'retirado',
  };
  return names[status] ?? 'en pie';
}

function boardThemeName(theme: string): string {
  const names: Record<string, string> = {
    cave: 'cueva',
    forest: 'bosque',
    swamp: 'pantano',
    riverside: 'ribera',
    interior: 'interior',
    field: 'campo',
  };
  return names[theme] ?? theme;
}

function clipText(text: string, max = 240): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastPeriod = cut.lastIndexOf('.');
  const lastComma = cut.lastIndexOf(',');
  const lastPunct = Math.max(lastPeriod, lastComma);
  if (lastPunct >= 0) return cut.slice(0, lastPunct + 1).trim();
  return cut.trimEnd();
}

function backgroundText(pc: Character): string {
  const parts: string[] = [];
  for (const entry of pc.story?.background ?? []) {
    if (entry.a?.trim()) parts.push(`${entry.q}: ${entry.a.trim()}`);
  }
  return parts.join(' ');
}

function connectionText(pc: Character, g: Game): string {
  const parts: string[] = [];
  for (const entry of pc.story?.connections ?? []) {
    if (!entry.a?.trim()) continue;
    const other = entry.withId ? g.pcs.get(entry.withId)?.name : '';
    parts.push(`${entry.q}${other ? ` (${other})` : ''}: ${entry.a.trim()}`);
  }
  if (pc.story?.notes?.trim()) parts.push(`Notas: ${pc.story.notes.trim()}`);
  return parts.join(' ');
}

export function gearText(pc: Character, ix: ContentIndex): string {
  const rows = gearOf(pc, ix);
  const parts: string[] = [];
  const hand = rows
    .filter((row) => row.kind === 'weapon' && row.on)
    .map((row) => row.name);
  parts.push(hand.length > 0 ? `En la mano: ${joinNames(hand)}.` : 'Manos vacías.');
  const armor = rows
    .filter((row) => row.kind === 'armor' && row.on)
    .map((row) => row.name);
  if (armor.length > 0) parts.push(`Armadura: ${armor.join(', ')}.`);
  const worn = rows
    .filter((row) => row.kind === 'item' && row.on)
    .map((row) => row.name);
  if (worn.length > 0) parts.push(`Puesto: ${worn.join(', ')}.`);
  const stowed = rows
    .filter((row) => row.kind !== 'item' && !row.on)
    .map((row) => row.name);
  if (stowed.length > 0) parts.push(`Guardado: ${stowed.join(', ')}.`);
  const carried = rows
    .filter((row) => row.kind === 'item' && !row.on)
    .map((row) => (row.qty > 1 ? `${row.name} ×${row.qty}` : row.name));
  if (carried.length > 0) {
    const shown = carried.slice(0, 30);
    const extra = carried.length - shown.length;
    const list = extra > 0 ? `${shown.join(', ')} y ${extra} más` : shown.join(', ');
    parts.push(`Mochila: ${list}.`);
  }
  const gold =
    (pc.gold?.handfuls ?? 0) + (pc.gold?.bags ?? 0) * 10 + (pc.gold?.chests ?? 0) * 100;
  parts.push(gold > 0 ? `Oro: ${gold} puñado${gold === 1 ? '' : 's'}.` : 'Sin oro.');
  return parts.join(' ');
}

export function characterBlock(pc: Character, g: Game): string {
  const sheet = sheetOf(pc, g.ix);
  const cls = g.ix.cls(pc.classId)?.name ?? 'Clase';
  const subclass = g.ix.subclass(pc.subclassId)?.name ?? 'Subclase';
  const ancestry = pc.ancestryName || g.ix.ancestry(pc.ancestryId)?.name || 'Ascendencia';
  const community = g.ix.community(pc.communityId)?.name ?? 'Comunidad';
  const traits = TRAITS.map(
    (trait) => `${traitName(trait)} ${sheet.traits[trait] >= 0 ? '+' : ''}${sheet.traits[trait]}`,
  ).join(', ');
  const experiences = (pc.experiences ?? [])
    .map((entry) => `${entry.name} ${entry.value >= 0 ? '+' : ''}${entry.value}`)
    .join(', ');
  const cards = (pc.cards ?? [])
    .filter((entry) => entry.loadout)
    .map((entry) => g.ix.card(entry.id)?.name ?? 'Carta');
  const background = backgroundText(pc);
  const bonds = connectionText(pc, g);
  const lines = [
    `${pc.name}${pc.pronouns ? ` (${pc.pronouns})` : ''} — ${cls}, ${subclass}, ${ancestry}, ${community}.`,
    `Aspecto: ${pc.look || '—'}.`,
    `Experiencias: ${experiences || 'ninguna'}.`,
    `Historia: ${background || '—'}.`,
    `Vínculos: ${bonds || '—'}.`,
    `Rasgos: ${traits}.`,
    `Atributos: Evasión ${sheet.evasion}, umbrales ${sheet.major}/${sheet.severe}, PV ${sheet.hpMax}, Estrés ${sheet.stressMax}, Esperanza ${sheet.hopeMax}, armadura ${sheet.armorMax}.`,
    `Cartas en mano: ${cards.length > 0 ? cards.join(', ') : 'ninguna'}.`,
  ];
  const included = new Set<string>();
  for (const entry of sheet.features) {
    if (!['class', 'hope', 'subclass', 'ancestry', 'community', 'card'].includes(entry.origin)) continue;
    const key = `${entry.origin}:${entry.sourceId}:${entry.feature.id}`;
    if (included.has(key)) continue;
    included.add(key);
    const name = entry.origin === 'card' ? entry.sourceName || entry.feature.name : entry.feature.name;
    const text = entry.feature.text || entry.feature.name;
    lines.push(`${name}: ${clipText(text)}`);
  }
  return lines.join('\n');
}

function partyTier(g: Game): number {
  let max = 1;
  for (const pc of g.pcs.values()) max = Math.max(max, pc.level || 1);
  return tierOf(max);
}

function choicesBlock(g: Game): string {
  const tier = partyTier(g);
  const adversaries = (g.ix.pack.adversaries ?? [])
    .filter((entry) => entry.tier === tier)
    .map((entry) => `${entry.name} (${adversaryTypeName(entry.type)})`);
  const environments = (g.ix.pack.environments ?? [])
    .filter((entry) => entry.tier === tier)
    .map((entry) => `${entry.name} (${environmentTypeName(entry.type)})`);
  const images = sceneImages();
  const lines: string[] = [];
  if (adversaries.length > 0) lines.push(`Adversarios rango ${tier}: ${adversaries.join('; ')}.`);
  if (environments.length > 0) lines.push(`Entornos rango ${tier}: ${environments.join('; ')}.`);
  if (images.length > 0) lines.push(`Imágenes de escena: ${images.join(', ')}.`);
  return lines.join('\n') || 'Sin opciones adicionales.';
}

export function systemPrompt(g: Game, notas?: readonly NotaGrupo[]): string {
  const blocks: string[] = [loadPrompt('sistema')];
  const campaign = g.c;
  const idioma = idiomaDeCampana(campaign);
  const idiomaBlock = bloqueIdioma(idioma);
  if (idiomaBlock) blocks.push(idiomaBlock);
  const frame = frameDescription(campaign.frame);
  const campaignLines = ['# Esta campaña', `Título: ${campaign.title || '(sin título)'}`];
  if (frame) campaignLines.push(`Marco: ${frame}`);
  if (campaign.premise) campaignLines.push(`Idea del grupo: ${campaign.premise}`);
  if (campaign.avoid) campaignLines.push(`Temas a evitar: ${campaign.avoid}`);
  if (campaign.secret?.plan) campaignLines.push(`Plan secreto:\n${campaign.secret.plan}`);
  blocks.push(campaignLines.join('\n'));

  const pcs = [...g.pcs.values()];
  const characters = pcs.length > 0
    ? pcs.map((pc) => characterBlock(pc, g)).join('\n\n')
    : 'Sin personajes todavía.';
  blocks.push(`# Los personajes\n${characters}`);
  blocks.push(`# Para elegir\n${choicesBlock(g)}`);
  const groupNotes = notasGrupoBlock(notas);
  if (groupNotes) blocks.push(groupNotes);
  blocks.push(`# Lo que ha pasado\n${campaign.secret?.summary || 'Todavía no ha pasado nada.'}`);
  return blocks.join('\n\n');
}

function rollText(message: Message, g: Game): string {
  const data = message.data;
  if (!data) return message.text;
  if (data.type === 'duality') {
    const name = pcName(g, data.characterId, message.userId);
    const difficulty = data.difficulty !== null ? ` contra ${data.difficulty}` : '';
    const main = `[Tirada] ${name}, ${traitName(data.trait)}: ${data.total}${difficulty}, ${outcomeName(data.outcome)}`;
    return joinSentences([main, ...(data.lines ?? [])]);
  }
  if (data.type === 'gm') {
    const targetText = data.targets
      .map((target) => `${target.name}${target.hit ? ' alcanzado' : ' esquiva'}`)
      .join(', ');
    const main = `[Tirada] ${data.attacker}, ${data.action}: ${data.total}${data.crit ? ' (crítico)' : ''}${targetText ? `; ${targetText}` : ''}`;
    return joinSentences([main, ...(data.lines ?? [])]);
  }
  return message.text;
}

function eventText(message: Message): string {
  const lines = message.data && message.data.type === 'event' ? message.data.lines : [];
  const body = lines.length > 0 ? joinSentences(lines) : joinSentences([message.text]);
  return `[Mesa] ${body}`;
}

function sceneText(message: Message): string {
  if (message.data && message.data.type === 'scene') {
    const place = message.data.place ? ` — ${message.data.place}` : '';
    return `[Escena] ${message.data.title}${place}`;
  }
  return `[Escena] ${message.text}`;
}

export function messageLine(message: Message, g: Game): string {
  if (message.kind === 'aside') return '';
  if (message.kind === 'player') {
    return `${pcName(g, message.characterId, message.userId)}: ${message.text}`;
  }
  if (message.kind === 'roll') return rollText(message, g);
  if (message.kind === 'event') return eventText(message);
  if (message.kind === 'scene') return sceneText(message);
  if (message.kind === 'chapter') return `[Capítulo] ${message.text}`;
  return message.text;
}

export function historyMessages(messages: Message[], g: Game): ChatMessage[] {
  const since = g.c.secret?.summaryUpTo ?? 0;
  const out: ChatMessage[] = [];
  for (const message of messages) {
    if (since > 0 && message.seq <= since) continue;
    if ((message as Message & { undone?: boolean }).undone) continue;
    if (message.kind === 'aside') continue;
    if (message.kind === 'gm') {
      const content = message.text?.trim();
      if (!content) continue;
      out.push({ role: 'assistant', content });
      continue;
    }
    const content = messageLine(message, g).trim();
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === 'user') last.content = `${last.content}\n${content}`;
    else out.push({ role: 'user', content });
  }
  return out;
}

function seededRng(seed: string): { die(sides: number): number } {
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

function usedNames(g: Game): string[] {
  const used: string[] = [];
  for (const pc of g.pcs.values()) used.push(pc.name);
  for (const adversary of g.c.scene.adversaries) used.push(adversary.name);
  for (const entry of g.c.journal) used.push(entry.title);
  return used;
}

function activeNames(g: Game): string[] {
  const names: string[] = [];
  for (const id of g.c.turn.activated) {
    const adversary = g.c.scene.adversaries.find((entry) => entry.id === id);
    const pc = g.pcs.get(id);
    if (adversary) names.push(adversary.name);
    else if (pc) names.push(pc.name);
  }
  return names;
}

function sheetNow(g: Game, input: string, recentText: string): string {
  const c = g.c;
  const idioma = idiomaDeCampana(c);
  const scene = c.scene;
  const lines: string[] = ['[MESA AHORA]'];
  const sceneBits = [
    `Escena: ${scene.title}${scene.place ? ` (${scene.place})` : ''} [${sceneKindName(scene.kind)}]`,
    scene.text ? `— ${scene.text}` : '',
  ].filter(Boolean);
  lines.push(sceneBits.join(' '));
  const region = ensureRegion(c);
  if (region.hereId) {
    const here = region.places.find((place) => place.id === region.hereId);
    const hereNote = here ? c.journal.find((entry) => entry.id === here.id) : undefined;
    if (here && hereNote) {
      const parent = here.insideOf
        ? c.journal.find((entry) => entry.id === here.insideOf)
        : undefined;
      lines.push(`Están en: ${hereNote.title}${parent ? ` (dentro de ${parent.title})` : ''}.`);
    }
  }
  if (region.places.length > 0) {
    const here = region.hereId
      ? region.places.find((place) => place.id === region.hereId)
      : undefined;
    const linked = new Set(here?.links ?? []);
    const noteIndex = new Map(c.journal.map((entry, index) => [entry.id, index]));
    const recency = (place: (typeof region.places)[number]): [number, number] => {
      const note = c.journal.find((entry) => entry.id === place.id);
      const at =
        Date.parse(note?.updatedAt || '') ||
        Date.parse(note?.createdAt || '') ||
        0;
      return [at, noteIndex.get(place.id) ?? -1];
    };
    const ordered = region.places
      .filter((place) => place.id !== region.hereId)
      .sort((a, b) => {
        const aLinked = linked.has(a.id) ? 0 : 1;
        const bLinked = linked.has(b.id) ? 0 : 1;
        if (aLinked !== bLinked) return aLinked - bLinked;
        const [aAt, aIndex] = recency(a);
        const [bAt, bIndex] = recency(b);
        if (aAt !== bAt) return bAt - aAt;
        return bIndex - aIndex;
      })
      .slice(0, 12);
    const known = ordered
      .map((place) => {
        const note = c.journal.find((entry) => entry.id === place.id);
        if (!note) return '';
        return `${note.title} (${place.visited ? 'visitado' : 'sin visitar'})`;
      })
      .filter(Boolean);
    if (known.length > 0) lines.push(`Lugares conocidos: ${known.join(', ')}.`);
  }
  const quests = c.journal.filter((entry) => entry.kind === 'quest' && isOpenQuest(entry));
  if (quests.length > 0) {
    const open = quests.map((entry) => {
      const goals = entry.goals ?? [];
      const done = goals.filter((goal) => goal.done).length;
      const metas = goals.length > 0 ? ` (${done} de ${goals.length} metas)` : '';
      return `${entry.secret ? '[secreta] ' : ''}${entry.title}${metas}`;
    });
    lines.push(`Misiones abiertas: ${open.join(', ')}.`);
  } else {
    lines.push(
      'Misiones abiertas: ninguna. Si el grupo ya se propuso algo, anótala con sus metas.',
    );
  }
  const board = scene.board ?? null;
  if (board) {
    lines.push(`Tablero: ${board.width}×${board.height} casillas, ${boardThemeName(board.theme)}.`);
  }
  const active = activeNames(g);
  const plays = c.chapter.plays ?? 0;
  const longChapter = plays >= 12
    ? ' · ya es largo: ciérralo con cerrar_capitulo en cuanto se resuelva algo'
    : '';
  const chapterBits = [
    `Capítulo ${c.chapter.number}: ${c.chapter.title || '—'}`,
    `Jugadas: ${plays}`,
    `Sesión ${c.session.number}`,
    `Miedo ${c.fear}`,
    `Foco ${c.turn.spotlight === 'gm' ? 'DJ' : 'jugadores'}`,
    `Activaciones gratis ${c.turn.freeMoves}`,
    active.length > 0 ? `Ya activados: ${active.join(', ')}` : '',
  ].filter(Boolean);
  lines.push(`${chapterBits.join(' · ')}${longChapter}`);

  for (const pc of g.pcs.values()) {
    const sheet = sheetOf(pc, g.ix);
    const conditions = pc.conditions.map((condition) => condition.name).join(', ');
    const effects = pc.effects
      .map((effect) => `${effect.name} (${durationName(effect.duration)})`)
      .join(', ');
    const pcToken = board?.tokens.find((token) => token.id === pc.id);
    const squareNote = pcToken ? ` Está en la casilla (${pcToken.x},${pcToken.y}).` : '';
    lines.push(
      `${pc.name}: le quedan ${Math.max(0, sheet.hpMax - pc.marks.hp)} de ${sheet.hpMax} PV y ${Math.max(0, sheet.stressMax - pc.marks.stress)} de ${sheet.stressMax} de Estrés, ${Math.max(0, sheet.armorMax - pc.marks.armor)} de ${sheet.armorMax} de armadura; tiene ${pc.hope} de ${sheet.hopeMax} de Esperanza. Evasión ${sheet.evasion}, umbrales ${sheet.major}/${sheet.severe}, estado ${statusName(pc.status)}, condiciones: ${conditions || 'ninguna'}, efectos: ${effects || 'ninguno'}.${squareNote} ${gearText(pc, g.ix)}`,
    );
  }

  const detailByType = new Set<string>();
  const live = scene.adversaries.filter((adversary) => !adversary.defeated && adversary.hp > 0);
  for (const adversary of live) {
    const def = g.ix.adversary(adversary.defId);
    const engaged = adversary.engaged
      .map((id) => g.pcs.get(id)?.name ?? adversary.name)
      .join(', ');
    const conditions = adversary.conditions.map((condition) => condition.name).join(', ');
    const difficulty = adversaryDifficulty(g, adversary);
    const thresholds = def ? `${def.major ?? '—'}/${def.severe ?? '—'}` : '—/—';
    let distanceText = `distancia ${rangeName(adversary.range)}`;
    if (board) {
      const advToken = board.tokens.find((token) => token.id === adversary.id);
      const parts: string[] = [];
      for (const pc of g.pcs.values()) {
        const pcToken = board.tokens.find((token) => token.id === pc.id);
        if (!pcToken) continue;
        if (!advToken || !inSight(board, adversary.id, pc.id)) {
          parts.push(`${pc.name} sin línea de visión`);
          continue;
        }
        const distance = gap(advToken, pcToken);
        const range = rangeName(rangeOfGap(distance));
        if (covered(board, adversary.id, pc.id)) {
          parts.push(`${pc.name} ${range} (${distance}, con cobertura)`);
        } else {
          parts.push(`${pc.name} ${range} (${distance} casilla${distance === 1 ? '' : 's'})`);
        }
      }
      distanceText = `distancias: ${parts.length > 0 ? parts.join(', ') : 'sin personajes'}`;
    }
    lines.push(
      `Adversario ${adversary.id} — ${adversary.name}: le quedan ${adversary.hp} de ${adversary.hpMax} PV y ${adversary.stress} de ${adversary.stressMax} de Estrés. Dificultad ${difficulty}, umbrales ${thresholds}, ${distanceText}, pelea con ${engaged || 'nadie'}, condiciones: ${conditions || 'ninguna'}.`,
    );
    if (def && !detailByType.has(adversary.defId)) {
      detailByType.add(adversary.defId);
      const attack = def.attack;
      const bonus = attack.bonus ?? 0;
      const attackText = `${attack.name} (${bonus < 0 ? '' : '+'}${bonus}, ${rangeName(attack.range)}, ${attack.damage.formula}, ${damageTypeNames(attack.damage.types)})`;
      const experiences = (def.experiences ?? [])
        .map((entry) => `${entry.name} +${entry.value}`)
        .join(', ');
      const features = (def.features ?? [])
        .map((feature) => `${feature.name}${feature.text ? `: ${feature.text}` : ''}`)
        .join(' | ');
      lines.push(
        `  Ficha de ${def.name} (${adversaryTypeName(def.type)}): ataque ${attackText}; Experiencias: ${experiences || 'ninguna'}; motivos: ${def.motives || '—'}; rasgos: ${features || 'ninguno'}.`,
      );
    }
  }

  const env = scene.environmentId ? g.ix.environment(scene.environmentId) : undefined;
  if (env) {
    const features = (env.features ?? [])
      .map((feature) => `${feature.name}${feature.text ? `: ${feature.text}` : ''}`)
      .join(' | ');
    lines.push(
      `Entorno (${environmentTypeName(env.type)}): ${env.name}. Impulsos: ${env.impulses}. Rasgos: ${features || 'ninguno'}.`,
    );
  }

  if (c.countdowns.length > 0) {
    lines.push('Cuentas regresivas:');
    for (const cd of c.countdowns) {
      lines.push(
        `- ${cd.name}: ${cd.now}/${cd.start} (${countdownKindName(cd.kind)}${cd.loop ? ', repite' : ''}${cd.secret ? ', secreta' : ''}). Al llegar a 0: ${cd.effect || '—'}.`,
      );
    }
  }

  const propios = nombresPropios(idioma);
  if (propios) {
    lines.push(`Nombres libres para PNJ nuevos: ${propios}`);
  } else {
    const used = usedNames(g);
    let free: string[];
    try {
      free = pickNames(g.rng, 4, used);
    } catch {
      const seed = `${c.id}|${c.chapter.number}|${c.session.number}|${c.journal.length}|${input.length}|${recentText.length}`;
      free = pickNames(seededRng(seed), 4, used);
    }
    lines.push(`Nombres libres para PNJ nuevos: ${free.join(', ')}.`);
  }
  return lines.join('\n');
}

function kindLabel(kind: JournalEntry['kind']): string {
  if (kind === 'npc') return 'PNJ';
  if (kind === 'place') return 'Lugar';
  if (kind === 'quest') return 'Misión';
  return 'Hecho';
}

function isOpenQuest(entry: JournalEntry): boolean {
  if (entry.kind !== 'quest') return true;
  const state = normalize(entry.state);
  return ![
    'done',
    'failed',
    'hecha',
    'hecho',
    'completada',
    'completado',
    'completed',
    'cerrada',
    'cerrado',
    'resuelta',
    'resuelto',
    'fallida',
    'fallido',
    'fracasada',
    'fracasado',
    'cumplida',
    'cumplido',
  ].includes(state);
}

function noteWords(text: string): string[] {
  return normalize(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4);
}

function noteScore(entry: JournalEntry, targetWords: Set<string>): number {
  if (targetWords.size === 0) return 0;
  let score = 0;
  for (const word of new Set(noteWords(entry.title))) {
    if (targetWords.has(word)) score += 3;
  }
  let bodyHits = 0;
  const bodyWords = new Set([...noteWords(entry.text), ...noteWords(entry.hidden ?? '')]);
  for (const word of bodyWords) {
    if (!targetWords.has(word)) continue;
    bodyHits += 1;
    if (bodyHits >= 3) break;
  }
  return score + bodyHits;
}

function bondText(entry: JournalEntry, g: Game): string {
  if (!entry.bonds || entry.bonds.length === 0) return '';
  const parts = entry.bonds
    .map((bond) => {
      const name = g.pcs.get(bond.characterId)?.name;
      if (!name) return '';
      const tier = NOMBRE_TRATO[bond.tier] ?? bond.tier;
      return `${name}: ${tier}${bond.why ? ` (${bond.why})` : ''}`;
    })
    .filter(Boolean);
  return parts.length > 0 ? `Trato: ${parts.join('; ')}.` : '';
}

function goalsText(entry: JournalEntry): string {
  if (!entry.goals || entry.goals.length === 0) return '';
  return `Metas: ${entry.goals
    .map((goal) => `${goal.done ? '[x]' : '[ ]'} ${goal.text}`)
    .join('; ')}.`;
}

function chapterLines(chapters: ChapterRecord[], maxTokens: number): string[] {
  if (chapters.length === 0) return [];
  const raw: string[] = ['Capítulos cerrados:'];
  const withSummaryFrom = Math.max(0, chapters.length - 3);
  chapters.forEach((chapter, index) => {
    const title = chapter.title?.trim() || 'Sin título';
    if (index >= withSummaryFrom) {
      const summary = chapter.summary?.trim() ?? '';
      raw.push(`- ${chapter.number}. ${title}${summary ? `: ${summary}` : ''}`);
    } else {
      raw.push(`- ${chapter.number}. ${title}`);
    }
  });
  const out: string[] = [];
  let tokens = 0;
  for (const line of raw) {
    let kept = line;
    let cost = estimate(`${kept}\n`);
    if (tokens + cost > maxTokens) {
      const room = Math.max(20, Math.floor((maxTokens - tokens) * 3.5) - 1);
      if (room < 20 || tokens >= maxTokens) break;
      kept = `${kept.slice(0, room).trimEnd()}…`;
      cost = estimate(`${kept}\n`);
      if (tokens + cost > maxTokens) break;
    }
    out.push(kept);
    tokens += cost;
  }
  return out;
}

function notesBlock(g: Game, input: string, recentText: string): string {
  const inputWords = new Set(noteWords(input));
  const recentWords = new Set(noteWords(recentText));
  const entries = g.c.journal.filter(isOpenQuest).map((entry, index) => {
    const turnScore = noteScore(entry, inputWords);
    const recentScore = noteScore(entry, recentWords);
    const at = Date.parse(entry.updatedAt || '') || 0;
    return { entry, index, turnScore, recentScore, at };
  });
  entries.sort((a, b) => {
    if (a.turnScore !== b.turnScore) return b.turnScore - a.turnScore;
    if (a.recentScore !== b.recentScore) return b.recentScore - a.recentScore;
    if (a.at !== b.at) return b.at - a.at;
    return b.index - a.index;
  });

  const chapters = chapterLines(g.c.chapters ?? [], 1200);
  const chapterTokens = chapters.reduce((sum, line) => sum + estimate(`${line}\n`), 0);
  const maxNoteTokens = Math.max(400, 2500 - chapterTokens);
  const lines: string[] = ['[NOTAS]'];
  let tokens = estimate('[NOTAS]\n');
  let added = 0;
  for (const { entry } of entries) {
    const parts = [
      `[${kindLabel(entry.kind)}] ${entry.title}`,
      entry.role ? `Papel: ${entry.role}.` : '',
      entry.state ? `(${entry.state})` : '',
      entry.knownBy ? `Lo saben: ${entry.knownBy}.` : '',
      entry.secret ? '[secreta]' : '',
      entry.text,
      entry.hidden ? `Solo tú: ${entry.hidden}` : '',
      goalsText(entry),
      bondText(entry, g),
    ].filter(Boolean);
    let line = `- ${parts.join(' ')}`;
    let cost = estimate(`${line}\n`);
    if (tokens + cost > maxNoteTokens) {
      if (added > 0) break;
      const room = Math.max(80, Math.floor((maxNoteTokens - tokens) * 3.5) - 1);
      line = `${line.slice(0, room).trimEnd()}…`;
      cost = estimate(`${line}\n`);
    }
    lines.push(line);
    tokens += cost;
    added += 1;
    if (tokens >= maxNoteTokens) break;
  }
  if (added === 0) lines.push('Sin notas.');
  if (chapters.length > 0) lines.push(...chapters);
  return lines.join('\n');
}

export function estimate(text: string): number {
  return Math.ceil((text ?? '').length / 3.5);
}

function messageTokens(message: ChatMessage): number {
  let total = estimate(message.content ?? '');
  if (message.toolCalls && message.toolCalls.length > 0) {
    total += estimate(JSON.stringify(message.toolCalls));
  }
  return total;
}

function trimHistory(history: ChatMessage[], fixedTokens: number, budget: number): ChatMessage[] {
  const kept = [...history];
  let used = fixedTokens + kept.reduce((sum, message) => sum + messageTokens(message), 0);
  while (kept.length > 0 && used > budget) {
    const removed = kept.shift()!;
    used -= messageTokens(removed);
  }
  while (kept.length > 0 && kept[0]!.role !== 'user') kept.shift();
  return kept;
}

export function fit(input: {
  system: string;
  history: ChatMessage[];
  turn: ChatMessage[];
  budget?: number;
}): ChatMessage[] {
  const budget = input.budget ?? 60_000;
  const systemMsg: ChatMessage = { role: 'system', content: input.system };
  const fixed = estimate(input.system) + input.turn.reduce((sum, message) => sum + messageTokens(message), 0);
  const history = trimHistory(input.history, fixed, budget);
  return [systemMsg, ...history, ...input.turn];
}

function voiceBlock(g: Game): string | null {
  const players: Array<{ character: string; player: string }> = [];
  for (const member of g.c.members) {
    if (!member.characterId) continue;
    const pc = g.pcs.get(member.characterId);
    if (!pc) continue;
    if (pc.status !== 'alive' && pc.status !== 'down') continue;
    players.push({ character: pc.name, player: member.name || pc.name });
  }
  if (players.length === 0) return null;
  if (players.length === 1) {
    const name = players[0]!.character;
    return `[VOZ] Juega una sola persona, con ${name}. Nárrale de tú: "ves", "oyes", "tus botas". Nunca "${name} ve".`;
  }
  const names = players.map((entry) => `${entry.character} (${entry.player})`);
  return `[VOZ] Juegan ${joinNames(names)}. Nombra a cada quien al hablarle; al que acaba de actuar, primero.`;
}

export function turnMessage(
  g: Game,
  input: string,
  recentText = '',
  narratives: string[] = [],
): ChatMessage {
  const idioma = idiomaDeCampana(g.c);
  const blocks = [sheetNow(g, input, recentText), notesBlock(g, input, recentText), `[JUGADA]\n${input}`];
  const ignore = usedNames(g);
  const texts = narratives.length > 0 ? narratives : recentText.split('\n').filter((line) => line.trim());
  const phrases = idioma === 'es' ? repeated(texts, ignore) : [];
  if (phrases.length > 0) {
    blocks.push(
      `[ESTILO] Ya van varias veces: ${phrases.map((phrase) => `«${phrase}»`).join(', ')}. Esta vez dilo de otra manera.`,
    );
  }
  const voice = voiceBlock(g);
  if (voice) blocks.push(voice);
  const reminder = recordatorioIdioma(idioma);
  if (reminder) blocks.push(reminder);
  return { role: 'user', content: blocks.join('\n\n') };
}
