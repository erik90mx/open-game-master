import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { isWornPlace, type WornPlace } from '@/lib/srd/worn-places';
import { indexContent, mergeTexts } from '../engine/content.ts';
import type { Idioma } from '../idiomas/idioma.ts';
import type { ContentIndex } from '../engine/content.ts';
import type { ContentPack, EnvironmentDef, AdversaryDef } from '../shared/types.ts';

export interface Frame {
  id: string;
  name: string;
  nameEn?: string;
  text: string;
  cover: string;
  official?: boolean;
  guide: string;
}

export interface ArtTable {
  adversarios: Record<string, string>;
  entornos: Record<string, string>;
  retratos: Record<string, string[]>;
  escenas: Record<string, string>;
  pnj: Record<string, string>;
  objetos: Record<string, string[]>;
  lugares: Record<string, string[]>;
}

export interface PlayerContent extends Omit<ContentPack, 'adversaries' | 'environments'> {
  retratos: Record<string, string[]>;
}

export interface LoadedContent {
  idioma: Idioma;
  pack: ContentPack;
  ix: ContentIndex;
  frames: Frame[];
  art: ArtTable;
  retratos: Record<string, string[]>;
  escenas: Record<string, string>;
  pnj: Record<string, string>;
  player: PlayerContent;
  playerJson: Buffer;
  playerGzip: Buffer;
  etag: string;
  framesEtag: string;
}

export interface ContentOptions {
  dir?: string;
  base?: ContentPack;
  /** Traducción explícita; si falta se busca la del idioma. */
  es?: Record<string, { name?: string; text?: string; [campo: string]: unknown }> | null;
  frames?: Frame[] | null;
  art?: Partial<ArtTable> | null;
  idioma?: Idioma;
}

const defaultDir = fileURLToPath(new URL('../../content/', import.meta.url));

function optionalJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

function stringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string') out[key] = entry;
  }
  return out;
}

function portraitMap(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(entry)) {
      const list = entry.filter((item): item is string => typeof item === 'string');
      if (list.length > 0) out[key] = list;
    }
  }
  return out;
}

function normalizeArt(input?: Partial<ArtTable> | null): ArtTable {
  return {
    adversarios: stringMap(input?.adversarios),
    entornos: stringMap(input?.entornos),
    retratos: portraitMap(input?.retratos),
    escenas: stringMap(input?.escenas),
    pnj: stringMap(input?.pnj),
    objetos: portraitMap(input?.objetos),
    lugares: portraitMap(input?.lugares),
  };
}

function applyArt(pack: ContentPack, art: ArtTable): ContentPack {
  for (const adversary of pack.adversaries ?? []) {
    const image = art.adversarios[adversary.id];
    if (image) adversary.art = image;
  }
  for (const environment of pack.environments ?? []) {
    const image = art.entornos[environment.id];
    if (image) environment.art = image;
  }
  const objectArt = new Map<string, string>();
  for (const [image, ids] of Object.entries(art.objetos)) {
    for (const id of ids) objectArt.set(id, image);
  }
  for (const weapon of pack.weapons ?? []) {
    const image = objectArt.get(weapon.id);
    if (image) weapon.art = image;
  }
  for (const armor of pack.armors ?? []) {
    const image = objectArt.get(armor.id);
    if (image) armor.art = image;
  }
  for (const item of pack.items ?? []) {
    const image = objectArt.get(item.id);
    if (image) item.art = image;
  }
  const objectPlace = new Map<string, WornPlace>();
  for (const [place, ids] of Object.entries(art.lugares)) {
    if (!isWornPlace(place)) continue;
    for (const id of ids) objectPlace.set(id, place);
  }
  for (const item of pack.items ?? []) {
    const place = objectPlace.get(item.id);
    if (place) item.place = place;
  }
  return pack;
}

function normalizeFrames(value: unknown): Frame[] {
  if (!Array.isArray(value)) return [];
  const frames: Frame[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    if (typeof entry.id !== 'string' || !entry.id) continue;
    frames.push({
      id: entry.id,
      name: typeof entry.name === 'string' ? entry.name : entry.id,
      ...(typeof entry.nameEn === 'string' ? { nameEn: entry.nameEn } : {}),
      text: typeof entry.text === 'string' ? entry.text : '',
      cover: typeof entry.cover === 'string' ? entry.cover : '',
      official: entry.official === true,
      guide: typeof entry.guide === 'string' ? entry.guide : '',
    });
  }
  return frames;
}

function buildPlayer(pack: ContentPack, retratos: Record<string, string[]>): PlayerContent {
  return {
    version: pack.version,
    classes: pack.classes,
    subclasses: pack.subclasses,
    ancestries: pack.ancestries,
    communities: pack.communities,
    cards: pack.cards,
    weapons: pack.weapons,
    armors: pack.armors,
    items: pack.items,
    beastforms: pack.beastforms,
    transformations: pack.transformations,
    retratos,
  };
}

function translateFrames(frames: Frame[], translations: unknown): Frame[] {
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) return frames;
  const byId = translations as Record<string, unknown>;
  return frames.map((frame) => {
    if (!Object.hasOwn(byId, frame.id)) return frame;
    const raw = byId[frame.id];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return frame;
    const entry = raw as Record<string, unknown>;
    return {
      ...frame,
      ...(typeof entry.name === 'string' ? { name: entry.name } : {}),
      ...(typeof entry.text === 'string' ? { text: entry.text } : {}),
    };
  });
}

export function makeContent(packInput: ContentPack, options: ContentOptions = {}): LoadedContent {
  const idioma = options.idioma ?? 'es';
  const texts = options.es === undefined ? null : options.es;
  const baseCopy = mergeTexts(packInput, texts ?? {});
  const art = normalizeArt(options.art);
  const pack = applyArt(baseCopy, art);
  for (const adversary of pack.adversaries as AdversaryDef[]) {
    if (adversary.art === undefined) adversary.art = null;
  }
  for (const environment of pack.environments as EnvironmentDef[]) {
    if (environment.art === undefined) environment.art = null;
  }
  const ix = indexContent(pack);
  const frames = normalizeFrames(options.frames ?? []);
  const player = buildPlayer(pack, art.retratos);
  const playerJson = Buffer.from(JSON.stringify(player), 'utf8');
  const playerGzip = gzipSync(playerJson);
  const etag = `"${createHash('sha256').update(playerJson).digest('hex')}"`;
  const framesEtag = `"${createHash('sha256').update(JSON.stringify(frames)).digest('hex')}"`;
  return {
    idioma,
    pack,
    ix,
    frames,
    art,
    retratos: art.retratos,
    escenas: art.escenas,
    pnj: art.pnj,
    player,
    playerJson,
    playerGzip,
    etag,
    framesEtag,
  };
}

export function loadContent(options: ContentOptions = {}): LoadedContent {
  const dir = (options.dir ?? defaultDir).replace(/\/?$/, '/');
  const idioma = options.idioma ?? 'es';
  const base =
    options.base ??
    optionalJson<ContentPack>(`${dir}base.json`);
  if (!base) throw new Error(`No se pudo leer ${dir}base.json`);
  const texts =
    options.es !== undefined
      ? options.es
      : idioma === 'en'
        ? null
        : optionalJson<Record<string, { name?: string; text?: string; [campo: string]: unknown }>>(
            `${dir}${idioma}.json`,
          );
  const rawFrames =
    options.frames !== undefined
      ? options.frames
      : optionalJson<Frame[]>(`${dir}marcos.json`);
  const frameTranslations =
    idioma === 'es'
      ? optionalJson<unknown>(`${dir}marcos.es.json`)
      : optionalJson<unknown>(`${dir}marcos.${idioma}.json`);
  const frames =
    rawFrames === null || rawFrames === undefined
      ? rawFrames
      : translateFrames(normalizeFrames(rawFrames), frameTranslations);
  const rawArt =
    options.art !== undefined
      ? options.art
      : optionalJson<Partial<ArtTable>>(`${dir}arte.json`);
  return makeContent(base, { es: texts, frames, art: rawArt, idioma });
}
