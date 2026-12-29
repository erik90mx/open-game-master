import type {
  Campaign,
  JournalEntry,
  Region,
  RegionPlace,
  Square,
} from '../shared/types.ts';
import {
  DEFAULT_OVERWORLD_PARAMS,
  OVERWORLD_HEIGHT,
  OVERWORLD_WIDTH,
  fnv1a,
  generateOverworldTerrain,
  placeAnchor,
} from '@/lib/overworld/logic';
import type { PlaceDirection, PlaceDistance } from '@/lib/overworld/places';
import {
  normalizeDirection,
  normalizeDistance,
  placeNamedInside,
  spotFrom,
} from '@/lib/overworld/places';
import { textKey } from '@/lib/language/text-logic';

const FRAME_PARAMS: Record<string, Partial<Region['params']>> = {
  witherwild: { forests: 0.8, aridity: 0.3 },
  oscura: { mountains: 0.6, cold: 0.6 },
  intriga: { coastline: 0.6 },
  piratas: { seaLevel: 0.72, coastline: 0.8 },
};

const DIRECTION_WORDS: Record<string, PlaceDirection> = {
  norte: 'north',
  noreste: 'northeast',
  nordeste: 'northeast',
  este: 'east',
  sureste: 'southeast',
  sudeste: 'southeast',
  sur: 'south',
  suroeste: 'southwest',
  sudoeste: 'southwest',
  oeste: 'west',
  noroeste: 'northwest',
  north: 'north',
  northeast: 'northeast',
  east: 'east',
  southeast: 'southeast',
  south: 'south',
  southwest: 'southwest',
  west: 'west',
  northwest: 'northwest',
};

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function toDirection(raw: unknown): PlaceDirection | null {
  const direct = normalizeDirection(raw);
  if (direct) return direct;
  if (typeof raw !== 'string') return null;
  const key = fold(raw).replace(/[^a-z0-9]+/g, ' ').trim();
  if (!key) return null;
  if (DIRECTION_WORDS[key]) return DIRECTION_WORDS[key]!;
  for (const token of key.split(' ')) {
    const found = DIRECTION_WORDS[token];
    if (found) return found;
  }
  return null;
}

// idiomas: no
export function toDistance(raw: unknown): PlaceDistance | null {
  const direct = normalizeDistance(raw);
  if (direct) return direct;
  if (typeof raw !== 'string') return null;
  const key = fold(raw).replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!key) return null;
  if (/\b(al lado|minutos?|cerca|cercano|cercana)\b/.test(key)) return 'nearby';
  if (/\bhoras?\b/.test(key)) {
    return /\bhoras\b/.test(key) ? 'a few hours' : 'nearby';
  }
  if (/\b(medio dia|mediodia|media jornada)\b/.test(key)) return 'half a day';
  if (/\bdias\b/.test(key) || /\bjornadas\b/.test(key)) return 'several days';
  if (/\b(dia|jornada)\b/.test(key)) return 'a day';
  if (/\bsemanas?\b/.test(key)) return 'several days';
  if (/\b(varios|varias)\b/.test(key)) return 'several days';
  if (/\blejos\b/.test(key)) return 'several days';
  return null;
}

function frameParams(frame: string): Region['params'] {
  const extra = FRAME_PARAMS[String(frame ?? '').trim().toLowerCase()] ?? {};
  return { ...DEFAULT_OVERWORLD_PARAMS, ...extra };
}

function placeNoteById(c: Campaign, id: string): JournalEntry | undefined {
  return c.journal.find((entry) => entry.kind === 'place' && entry.id === id);
}

function resolvePlaceNote(c: Campaign, ref: string): JournalEntry | undefined {
  const byId = c.journal.find((entry) => entry.id === ref);
  if (byId && byId.kind === 'place') return byId;
  const wanted = textKey(ref);
  if (!wanted) return undefined;
  return c.journal.find((entry) => entry.kind === 'place' && textKey(entry.title) === wanted);
}

function addLink(region: Region, aId: string, bId: string): void {
  if (aId === bId) return;
  const a = region.places.find((place) => place.id === aId);
  const b = region.places.find((place) => place.id === bId);
  if (!a || !b) return;
  if (isInsidePlace(region, aId, bId) || isInsidePlace(region, bId, aId)) return;
  if (!a.links.includes(bId)) a.links.push(bId);
  if (!b.links.includes(aId)) b.links.push(aId);
}

function newRegion(c: Campaign): Region {
  const region: Region = {
    seed: fnv1a(`region:${c.id}`),
    params: frameParams(c.frame),
    places: [],
    hereId: null,
  };
  c.region = region;
  return region;
}

function ensureRegionWithoutScene(c: Campaign): Region {
  return c.region ?? newRegion(c);
}

export function ensureRegion(c: Campaign): Region {
  const region = c.region ?? newRegion(c);
  for (const entry of c.journal) {
    if (entry.kind !== 'place') continue;
    if (region.places.some((place) => place.id === entry.id)) continue;
    putPlace(c, entry.id);
  }
  if (region.hereId === null && c.scene?.place) {
    const note = findPlace(c, c.scene.place);
    if (note && region.places.some((place) => place.id === note.id)) {
      arrive(c, note.id);
    }
  }
  return c.region ?? region;
}

export function regionTerrain(region: Region): string {
  return generateOverworldTerrain(
    region.seed,
    OVERWORLD_WIDTH,
    OVERWORLD_HEIGHT,
    region.params,
  );
}

export interface PutPlaceOptions {
  inside?: string | null;
  direction?: string | null;
  distance?: string | null;
  linkFrom?: string | null;
}

function resolveContainer(
  c: Campaign,
  note: JournalEntry,
  inside: string | null | undefined,
): JournalEntry | undefined {
  if (inside) {
    const explicit = resolvePlaceNote(c, inside);
    if (explicit && explicit.id !== note.id) return explicit;
  }
  const candidates = c.journal
    .filter((entry) => entry.kind === 'place' && entry.id !== note.id)
    .map((entry) => ({ id: entry.id, name: entry.title }));
  const parent = placeNamedInside(note.title, candidates);
  if (!parent) return undefined;
  return placeNoteById(c, parent.id);
}

function placeForRef(
  c: Campaign,
  region: Region,
  ref: string | null | undefined,
  stack: Set<string>,
): RegionPlace | undefined {
  if (!ref) return undefined;
  const direct = region.places.find((place) => place.id === ref);
  if (direct) return direct;
  const note = resolvePlaceNote(c, ref);
  if (!note) return undefined;
  const existing = region.places.find((place) => place.id === note.id);
  if (existing) return existing;
  return putPlaceInner(c, note.id, {}, stack);
}

function isInsidePlace(region: Region, placeId: string, ancestorId: string): boolean {
  let current = region.places.find((place) => place.id === placeId);
  const seen = new Set<string>();
  while (current?.insideOf) {
    if (current.insideOf === ancestorId) return true;
    if (seen.has(current.insideOf)) return true;
    seen.add(current.insideOf);
    current = region.places.find((place) => place.id === current!.insideOf);
  }
  return false;
}

function subtreeOf(region: Region, rootId: string): RegionPlace[] {
  const ids = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const place of region.places) {
      if (!ids.has(place.id) && place.insideOf && ids.has(place.insideOf)) {
        ids.add(place.id);
        grew = true;
      }
    }
  }
  return region.places.filter((place) => ids.has(place.id));
}

function moveSubtree(region: Region, rootId: string, at: Square): void {
  for (const place of subtreeOf(region, rootId)) place.at = { ...at };
}

function pruneContainmentLinks(region: Region): void {
  for (const place of region.places) {
    place.links = place.links.filter((otherId) => {
      if (otherId === place.id) return false;
      if (!region.places.some((other) => other.id === otherId)) return true;
      return !isInsidePlace(region, place.id, otherId) && !isInsidePlace(region, otherId, place.id);
    });
  }
}

function markVisitedWithContainers(region: Region, placeId: string): void {
  let current = region.places.find((place) => place.id === placeId);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    current.visited = true;
    const parentId = current.insideOf;
    current = parentId ? region.places.find((place) => place.id === parentId) : undefined;
  }
}

function groupAtOrWasIn(region: Region, placeId: string): boolean {
  const place = region.places.find((entry) => entry.id === placeId);
  if (!place) return false;
  if (place.visited) return true;
  const here = region.hereId;
  if (!here) return false;
  return here === placeId || isInsidePlace(region, here, placeId);
}

function attachPlace(
  c: Campaign,
  region: Region,
  existing: RegionPlace,
  containerNote: JournalEntry,
  stack: Set<string>,
): void {
  if (containerNote.id === existing.id || stack.has(containerNote.id)) return;
  let container = region.places.find((place) => place.id === containerNote.id);
  if (!container) {
    container = putPlaceInner(c, containerNote.id, {}, new Set([...stack, existing.id]));
  }
  if (container.id === existing.id) return;
  if (isInsidePlace(region, container.id, existing.id)) return;
  const innerSeen = groupAtOrWasIn(region, existing.id);
  const containerSeen = groupAtOrWasIn(region, container.id);
  existing.insideOf = container.id;
  pruneContainmentLinks(region);
  if (innerSeen && !containerSeen) {
    const target = { ...existing.at };
    moveSubtree(region, container.id, target);
  } else {
    const target = { ...container.at };
    moveSubtree(region, existing.id, target);
  }
  if (innerSeen) markVisitedWithContainers(region, existing.id);
}

function putPlaceInner(
  c: Campaign,
  noteId: string,
  options: PutPlaceOptions,
  stack: Set<string> = new Set(),
): RegionPlace {
  const note = c.journal.find((entry) => entry.id === noteId && entry.kind === 'place')
    ?? c.journal.find((entry) => entry.id === noteId);
  if (!note) throw new Error(`No se encontró la nota de lugar ${noteId}.`);
  const region = ensureRegionWithoutScene(c);
  const existing = region.places.find((place) => place.id === noteId);
  if (existing) {
    if (!existing.insideOf) {
      const container = resolveContainer(c, note, options.inside);
      if (container) attachPlace(c, region, existing, container, stack);
    }
    const from = options.linkFrom && options.linkFrom !== noteId
      ? placeForRef(c, region, options.linkFrom, stack)
      : undefined;
    if (from) addLink(region, existing.id, from.id);
    return existing;
  }

  if (stack.has(noteId)) throw new Error(`Ciclo de lugares en ${note.title}.`);
  const nextStack = new Set(stack);
  nextStack.add(noteId);

  const containerNote = resolveContainer(c, note, options.inside);
  let containerPlace: RegionPlace | undefined;
  if (containerNote && !nextStack.has(containerNote.id)) {
    containerPlace = region.places.find((place) => place.id === containerNote.id);
    if (!containerPlace) {
      containerPlace = putPlaceInner(c, containerNote.id, {}, nextStack);
    }
  }

  const from = options.linkFrom && options.linkFrom !== noteId
    ? placeForRef(c, region, options.linkFrom, nextStack)
    : undefined;

  let place: RegionPlace;
  if (containerPlace) {
    place = {
      id: noteId,
      at: { ...containerPlace.at },
      insideOf: containerPlace.id,
      links: [],
      visited: false,
    };
    region.places.push(place);
  } else {
    const previous = region.hereId
      ? region.places.find((entry) => entry.id === region.hereId)
      : undefined;
    const last = region.places[region.places.length - 1];
    const connected = from?.at ?? previous?.at ?? last?.at ?? null;
    const direction = toDirection(options.direction);
    const distance = toDistance(options.distance);
    const target = connected && (direction || distance)
      ? spotFrom(connected, { direction, distance }, note.title)
      : null;
    const at = placeAnchor({
      terrain: regionTerrain(region),
      width: OVERWORLD_WIDTH,
      height: OVERWORLD_HEIGHT,
      existing: region.places.map((entry) => entry.at),
      connected,
      name: note.title,
      target,
    });
    place = {
      id: noteId,
      at,
      insideOf: null,
      links: [],
      visited: false,
    };
    region.places.push(place);
  }

  if (from) addLink(region, place.id, from.id);
  return place;
}

export function putPlace(
  c: Campaign,
  noteId: string,
  options: PutPlaceOptions = {},
): RegionPlace {
  return putPlaceInner(c, noteId, options);
}

export function arrive(c: Campaign, noteId: string): RegionPlace {
  const region = ensureRegionWithoutScene(c);
  let place = region.places.find((entry) => entry.id === noteId);
  if (!place) {
    place = putPlace(c, noteId);
  }
  const previousId = region.hereId;
  if (previousId && previousId !== place.id) {
    addLink(c.region ?? region, previousId, place.id);
  }
  markVisitedWithContainers(region, place.id);
  region.hereId = place.id;
  return place;
}

export function findPlace(c: Campaign, name: string): JournalEntry | null {
  const wanted = textKey(name);
  if (!wanted) return null;
  return c.journal.find(
    (entry) => entry.kind === 'place' && textKey(entry.title) === wanted,
  ) ?? null;
}
